// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createStream,
  withdraw,
  topUpStream,
  pauseStream,
  cancelStream,
  getTransactionStatus,
  TransactionError,
  decodeContractError,
  toErrorMessage,
  withTimeout,
  FREIGHTER_NETWORK_TIMEOUT_MS,
  getNetworkPassphrase,
} from "../tx";
import * as freighter from "@stellar/freighter-api";
import { rpc as SorobanRpc, Account, Contract } from "@stellar/stellar-sdk";
import { transactionConfig } from "../../transactionConfig";

// Mock freighter api
vi.mock("@stellar/freighter-api", () => {
  return {
    isConnected: vi.fn(),
    requestAccess: vi.fn(),
    getNetwork: vi.fn(),
    signTransaction: vi.fn(),
    getAddress: vi.fn(),
  };
});

// Mock stellar sdk server and assembleTransaction
vi.mock("@stellar/stellar-sdk", async () => {
  const actual = await vi.importActual<typeof import("@stellar/stellar-sdk")>("@stellar/stellar-sdk");

  const mockServerInstance = {
    getAccount: vi.fn(),
    simulateTransaction: vi.fn(),
    sendTransaction: vi.fn(),
    getTransaction: vi.fn(),
  };

  class MockServer {
    getAccount = mockServerInstance.getAccount;
    simulateTransaction = mockServerInstance.simulateTransaction;
    sendTransaction = mockServerInstance.sendTransaction;
    getTransaction = mockServerInstance.getTransaction;
  }

  return {
    ...actual,
    rpc: {
      ...actual.rpc,
      Server: MockServer,
      // SDK 16's assembleTransaction returns a TransactionBuilder; the tx
      // layer calls .build() on it, so the mock must expose the same shape.
      assembleTransaction: vi.fn((tx) => ({ build: () => tx })),
    },
  };
});

describe("Soroban transaction layer (tx.ts)", () => {
  let serverInstance: any;
  const mockAddress = "GDBWW22BDP5HN3ZTG7LLID665PA72DGOLOONLUM5TKQFRAQA3EYGKIRC";

  beforeEach(() => {
    vi.clearAllMocks();

    // Stub Environment variables
    vi.stubEnv("VITE_NETWORK", "TESTNET");
    vi.stubEnv("VITE_RPC_URL", "https://soroban-testnet.stellar.org");
    vi.stubEnv("VITE_STREAM_CONTRACT_ID", "CBQQXQSQB4GBB5XDPBFWEXTURY5HDG37TIE7YZ3WHP3DXVZQ2E4UHY4Z");

    // Default Freighter mocks (happy path: installed, connected, testnet)
    vi.mocked(freighter.isConnected).mockResolvedValue({ isConnected: true });
    vi.mocked(freighter.requestAccess).mockResolvedValue({ address: mockAddress });
    vi.mocked(freighter.getAddress).mockResolvedValue({ address: mockAddress });
    vi.mocked(freighter.getNetwork).mockResolvedValue({
      network: "TESTNET",
      networkPassphrase: "Test Stellar Public Network ; September 2015",
    });
    vi.mocked(freighter.signTransaction).mockImplementation(async (xdrString) => {
      return {
        signedTxXdr: xdrString,
        signerAddress: mockAddress,
      };
    });

    // Instantiation helpers for Server mock
    const serverMockClass = new SorobanRpc.Server("https://soroban-testnet.stellar.org") as any;
    serverInstance = serverMockClass;
    
    serverInstance.getAccount.mockResolvedValue(new Account(mockAddress, "1"));
    serverInstance.simulateTransaction.mockResolvedValue({
      error: null,
      minResourceFee: "100",
      transactionData: "mock_tx_data",
    });
    serverInstance.sendTransaction.mockResolvedValue({
      status: "PENDING",
      hash: "mock_tx_hash",
    });
    serverInstance.getTransaction.mockResolvedValue({
      status: "SUCCESS",
      txHash: "mock_tx_hash",
      resultXdr: {
        toXDR: () => "mocked_result_xdr",
      },
    });
  });

  // ── 1. Happy Paths ─────────────────────────────────────────────────────────

  it("should create a stream successfully", async () => {
    const callSpy = vi.spyOn(Contract.prototype, "call");
    const res = await createStream(
      mockAddress,
      mockAddress,
      "1000",
      100,
      1000
    );

    expect(res.status).toBe("SUCCESS");
    expect(res.txHash).toBe("mock_tx_hash");
    expect(serverInstance.getAccount).toHaveBeenCalledWith(mockAddress);
    expect(serverInstance.simulateTransaction).toHaveBeenCalled();
    expect(freighter.signTransaction).toHaveBeenCalled();
    expect(serverInstance.sendTransaction).toHaveBeenCalled();
    expect(serverInstance.getTransaction).toHaveBeenCalledWith("mock_tx_hash");

    // Default cliffTime defaults to startTime (100)
    expect(callSpy).toHaveBeenCalledTimes(1);
    const callArgs = callSpy.mock.calls[0];
    expect(callArgs[0]).toBe("create_stream");
    expect(callArgs[6].u64().toString()).toBe("100");
  });

  it("fails fast with a retryable error when RPC returns TRY_AGAIN_LATER", async () => {
    serverInstance.sendTransaction.mockResolvedValue({
      status: "TRY_AGAIN_LATER",
      hash: "busy_tx_hash",
    });

    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000),
    ).rejects.toMatchObject({
      name: "TransactionError",
      type: "rpc",
      message: "The network is busy and did not accept the transaction. Try again in a moment.",
      details: { retryable: true },
    });
    expect(serverInstance.getTransaction).not.toHaveBeenCalled();
  });

  it("polls for confirmation when RPC returns DUPLICATE", async () => {
    serverInstance.sendTransaction.mockResolvedValue({
      status: "DUPLICATE",
      hash: "duplicate_tx_hash",
    });
    serverInstance.getTransaction.mockResolvedValue({
      status: "SUCCESS",
      txHash: "duplicate_tx_hash",
    });

    const result = await createStream(mockAddress, mockAddress, "1000", 100, 1000);

    expect(result.status).toBe("SUCCESS");
    expect(serverInstance.getTransaction).toHaveBeenCalledWith("duplicate_tx_hash");
  });

  it("preserves the RPC rejection error when submission returns ERROR", async () => {
    serverInstance.sendTransaction.mockResolvedValue({
      status: "ERROR",
      hash: "rejected_tx_hash",
      errorResult: { toXDR: () => "submission_error_xdr" },
    });

    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000),
    ).rejects.toMatchObject({
      type: "rpc",
      code: "rpc.submission_rejected",
      message: "Soroban RPC rejected the transaction.",
      detail: "submission_error_xdr",
    });
    expect(serverInstance.getTransaction).not.toHaveBeenCalled();
  });

  it("rejects unknown submission statuses without polling", async () => {
    serverInstance.sendTransaction.mockResolvedValue({
      status: "FUTURE_STATUS",
      hash: "unknown_status_hash",
    });

    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000),
    ).rejects.toMatchObject({
      type: "rpc",
      message: "Unexpected transaction submission status: FUTURE_STATUS.",
    });
    expect(serverInstance.getTransaction).not.toHaveBeenCalled();
  });

  it("should pass the cliff time argument correctly when provided within the window", async () => {
    const callSpy = vi.spyOn(Contract.prototype, "call");
    const res = await createStream(
      mockAddress,
      mockAddress,
      "1000",
      100,
      1000,
      500
    );

    expect(res.status).toBe("SUCCESS");
    expect(callSpy).toHaveBeenCalledTimes(1);
    const callArgs = callSpy.mock.calls[0];
    expect(callArgs[6].u64().toString()).toBe("500");
  });

  it("should handle cliff equal to start time", async () => {
    const callSpy = vi.spyOn(Contract.prototype, "call");
    const res = await createStream(
      mockAddress,
      mockAddress,
      "1000",
      100,
      1000,
      100
    );

    expect(res.status).toBe("SUCCESS");
    expect(callSpy).toHaveBeenCalledTimes(1);
    const callArgs = callSpy.mock.calls[0];
    expect(callArgs[6].u64().toString()).toBe("100");
  });

  it("should handle cliff equal to end time", async () => {
    const callSpy = vi.spyOn(Contract.prototype, "call");
    const res = await createStream(
      mockAddress,
      mockAddress,
      "1000",
      100,
      1000,
      1000
    );

    expect(res.status).toBe("SUCCESS");
    expect(callSpy).toHaveBeenCalledTimes(1);
    const callArgs = callSpy.mock.calls[0];
    expect(callArgs[6].u64().toString()).toBe("1000");
  });

  it("should clamp cliff time to start time if it is less than start time", async () => {
    const callSpy = vi.spyOn(Contract.prototype, "call");
    const res = await createStream(
      mockAddress,
      mockAddress,
      "1000",
      100,
      1000,
      50
    );

    expect(res.status).toBe("SUCCESS");
    expect(callSpy).toHaveBeenCalledTimes(1);
    const callArgs = callSpy.mock.calls[0];
    expect(callArgs[6].u64().toString()).toBe("100");
  });

  it("should clamp cliff time to end time if it is greater than end time", async () => {
    const callSpy = vi.spyOn(Contract.prototype, "call");
    const res = await createStream(
      mockAddress,
      mockAddress,
      "1000",
      100,
      1000,
      1200
    );

    expect(res.status).toBe("SUCCESS");
    expect(callSpy).toHaveBeenCalledTimes(1);
    const callArgs = callSpy.mock.calls[0];
    expect(callArgs[6].u64().toString()).toBe("1000");
  });

  it("maps getTransaction responses into polling statuses", async () => {
    serverInstance.getTransaction
      .mockResolvedValueOnce({ status: "NOT_FOUND", txHash: "mock_tx_hash" })
      .mockResolvedValueOnce({ status: "SUCCESS", txHash: "mock_tx_hash" })
      .mockResolvedValueOnce({ status: "FAILED", txHash: "mock_tx_hash" });

    await expect(getTransactionStatus("mock_tx_hash")).resolves.toBe("pending");
    await expect(getTransactionStatus("mock_tx_hash")).resolves.toBe("confirmed");
    await expect(getTransactionStatus("mock_tx_hash")).resolves.toBe("failed");
  });

  it("should withdraw successfully", async () => {
    const res = await withdraw(
      mockAddress,
      "1",
      "500"
    );

    expect(res.status).toBe("SUCCESS");
    expect(serverInstance.sendTransaction).toHaveBeenCalled();
  });

  it("should pause a stream successfully", async () => {
    const res = await pauseStream(
      mockAddress,
      "1"
    );

    expect(res.status).toBe("SUCCESS");
    expect(serverInstance.sendTransaction).toHaveBeenCalled();
  });

  it("should cancel a stream successfully", async () => {
    const res = await cancelStream(
      mockAddress,
      "1"
    );

    expect(res.status).toBe("SUCCESS");
    expect(serverInstance.sendTransaction).toHaveBeenCalled();
  });

  // ── 2. getNetworkPassphrase ─────────────────────────────────────────────────

  describe("getNetworkPassphrase", () => {
    it("returns TESTNET passphrase for TESTNET", () => {
      const passphrase = getNetworkPassphrase("TESTNET");
      expect(passphrase).toBe("Test SDF Network ; September 2015");
    });

    it("returns TESTNET passphrase for lowercase testnet", () => {
      const passphrase = getNetworkPassphrase("testnet");
      expect(passphrase).toBe("Test SDF Network ; September 2015");
    });

    it("returns PUBLIC passphrase for PUBLIC", () => {
      const passphrase = getNetworkPassphrase("PUBLIC");
      expect(passphrase).toBe("Public Global Stellar Network ; September 2015");
    });

    it("returns PUBLIC passphrase for MAINNET", () => {
      const passphrase = getNetworkPassphrase("MAINNET");
      expect(passphrase).toBe("Public Global Stellar Network ; September 2015");
    });

    it("returns PUBLIC passphrase for lowercase mainnet", () => {
      const passphrase = getNetworkPassphrase("mainnet");
      expect(passphrase).toBe("Public Global Stellar Network ; September 2015");
    });

    it("returns FUTURENET passphrase for FUTURENET and lowercase futurenet", () => {
      expect(getNetworkPassphrase("FUTURENET")).toBe(
        "Test SDF Future Network ; October 2022",
      );
      expect(getNetworkPassphrase("futurenet")).toBe(
        "Test SDF Future Network ; October 2022",
      );
    });

    it("returns STANDALONE passphrase and honors VITE_NETWORK_PASSPHRASE", () => {
      vi.stubEnv("VITE_NETWORK_PASSPHRASE", "");
      expect(getNetworkPassphrase("STANDALONE")).toBe(
        "Standalone Network ; February 2017",
      );
      expect(getNetworkPassphrase("standalone")).toBe(
        "Standalone Network ; February 2017",
      );

      vi.stubEnv("VITE_NETWORK_PASSPHRASE", "Custom Local Network ; 2026");
      expect(getNetworkPassphrase("STANDALONE")).toBe(
        "Custom Local Network ; 2026",
      );
      vi.unstubAllEnvs();
    });

    it("throws TransactionError for unsupported network", () => {
      expect(() => getNetworkPassphrase("CUSTOM")).toThrowError(
        new TransactionError("network_mismatch", "Unsupported network configuration: CUSTOM"),
      );
    });
  });

  // ── 3. Error Mappings & Validations ────────────────────────────────────────

  it("should throw network_mismatch error if wallet network does not match VITE_NETWORK", async () => {
    vi.mocked(freighter.getNetwork).mockResolvedValue({
      network: "PUBLIC",
      networkPassphrase: "Public Global Stellar Network ; September 2015",
    });

    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000)
    ).rejects.toThrowError(
      new TransactionError("network_mismatch", "Wrong Stellar network. Expected TESTNET, but wallet is connected to PUBLIC.")
    );
  });

  it("should throw rejected error if Freighter signing request is declined by the user", async () => {
    vi.mocked(freighter.signTransaction).mockRejectedValue(new Error("User reject this request"));

    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000)
    ).rejects.toThrowError(
      new TransactionError("rejected", "Transaction signature request was declined by the user.", { retryable: true })
    );
  });

  // Additional tests for each rejection keyword and a non‑matching error
  const rejectionKeywords = [
    "reject",
    "decline",
    "cancel",
    "dismiss",
  ];

  rejectionKeywords.forEach((kw) => {
    it(`should map Freighter signing error containing keyword '${kw}' to rejected`, async () => {
      vi.mocked(freighter.signTransaction).mockRejectedValue(new Error(`User ${kw} the request`));
      await expect(
        createStream(mockAddress, mockAddress, "1000", 100, 1000)
      ).rejects.toThrowError(
        new TransactionError(
          "rejected",
          "Transaction signature request was declined by the user.",
          { retryable: true },
        )
      );
    });
  });

  it("should treat unknown signing error as unknown type", async () => {
    vi.mocked(freighter.signTransaction).mockRejectedValue(new Error("Some other error"));
    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000)
    ).rejects.toMatchObject({
      type: "unknown",
      message: expect.stringContaining("Freighter signing failed"),
    });
  });

  it("should NOT classify a network-timeout error as rejected even if message contains 'cancel'", async () => {
    vi.mocked(freighter.signTransaction).mockRejectedValue(
      new Error("Request cancelled: network timeout")
    );
    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000)
    ).rejects.toMatchObject({
      type: "unknown",
      message: expect.stringContaining("Freighter signing failed"),
    });
  });

  it("should throw simulation error if transaction simulation fails", async () => {
    serverInstance.simulateTransaction.mockResolvedValue({
      error: "Simulation failed: insufficient auth",
      minResourceFee: "0",
    });

    await expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000)
    ).rejects.toMatchObject({
      type: "simulation",
      code: "simulation.failed",
      message: "Transaction simulation failed.",
      detail: "Simulation failed: insufficient auth",
    });
  });

  describe("contract error decoding", () => {
    it("maps known authorization contract codes without exposing raw details", () => {
      const error = decodeContractError("HostError: Error(Contract, #Unauthorized) wallet=GABC secret=xdr-data");

      expect(error).toMatchObject({
        type: "contract",
        details: { category: "authorization", code: "Unauthorized", retryable: false },
      });
      expect(error?.message).toContain("authorized");
      expect(error?.message).not.toContain("GABC");
      expect(error?.message).not.toContain("xdr-data");
    });

    it("maps NotAdmin to authorization category", () => {
      const error = decodeContractError("Error(Contract, #NotAdmin)");
      expect(error).toMatchObject({
        type: "contract",
        details: { category: "authorization", code: "NotAdmin", retryable: false },
      });
    });

    it("maps known balance contract codes with retry guidance", () => {
      const error = decodeContractError("Error(Contract, #InsufficientBalance)");

      expect(error).toMatchObject({
        type: "contract",
        details: { category: "balance", code: "InsufficientBalance", retryable: true },
      });
      expect(error?.message).toContain("available balance");
    });

    it("maps InsufficientFunds to balance category", () => {
      const error = decodeContractError("Error(Contract, #InsufficientFunds)");
      expect(error).toMatchObject({
        type: "contract",
        details: { category: "balance", code: "InsufficientFunds", retryable: true },
      });
    });

    it("maps validation contract codes", () => {
      const amountError = decodeContractError("Error(Contract, #InvalidAmount)");
      expect(amountError).toMatchObject({
        type: "contract",
        details: { category: "validation", code: "InvalidAmount", retryable: true },
      });

      const timeError = decodeContractError("Error(Contract, #InvalidTime)");
      expect(timeError).toMatchObject({
        type: "contract",
        details: { category: "validation", code: "InvalidTime", retryable: true },
      });
    });

    it("maps state contract codes", () => {
      const notFoundError = decodeContractError("Error(Contract, #StreamNotFound)");
      expect(notFoundError).toMatchObject({
        type: "contract",
        details: { category: "state", code: "StreamNotFound", retryable: false },
      });

      const pausedError = decodeContractError("Error(Contract, #StreamAlreadyPaused)");
      expect(pausedError).toMatchObject({
        type: "contract",
        details: { category: "state", code: "StreamAlreadyPaused", retryable: false },
      });

      const notPausedError = decodeContractError("Error(Contract, #StreamNotPaused)");
      expect(notPausedError).toMatchObject({
        type: "contract",
        details: { category: "state", code: "StreamNotPaused", retryable: false },
      });

      const terminatedError = decodeContractError("Error(Contract, #StreamTerminated)");
      expect(terminatedError).toMatchObject({
        type: "contract",
        details: { category: "state", code: "StreamTerminated", retryable: false },
      });
    });

    it("uses a safe unknown-code fallback", () => {
      const error = decodeContractError("Error(Contract, #42) raw-xdr=AAAA wallet=GABC");

      expect(error).toMatchObject({
        type: "contract",
        details: { category: "unknown", code: "42", retryable: true },
      });
      expect(error?.message).toBe("The smart contract rejected this transaction. Check the transaction details and try again if the problem persists.");
      expect(error?.message).not.toContain("AAAA");
      expect(error?.message).not.toContain("GABC");
    });

    it("returns null for non-matching error patterns", () => {
      const error = decodeContractError("Some random error message");
      expect(error).toBeNull();
    });

    it("handles alternative contract error patterns", () => {
      const error1 = decodeContractError("contract error: #Unauthorized");
      expect(error1?.details.code).toBe("Unauthorized");

      const error2 = decodeContractError("contract code=InsufficientBalance");
      expect(error2?.details.code).toBe("InsufficientBalance");
    });

    it("leaves transport and user rejection errors in their existing categories with retry guidance", async () => {
      serverInstance.simulateTransaction.mockRejectedValue(new Error("RPC unavailable"));
      await expect(createStream(mockAddress, mockAddress, "1000", 100, 1000)).rejects.toMatchObject({
        type: "rpc",
        details: { retryable: true },
      });

      serverInstance.simulateTransaction.mockResolvedValue({
        error: null,
        minResourceFee: "100",
        transactionData: "mock_tx_data",
      });
      vi.mocked(freighter.signTransaction).mockRejectedValue(new Error("User rejected request"));
      await expect(createStream(mockAddress, mockAddress, "1000", 100, 1000)).rejects.toMatchObject({
        type: "rejected",
        details: { retryable: true },
      });
    });
  });

  it("should poll multiple times and throw timeout error if transaction fails to confirm", async () => {
    vi.useFakeTimers();
    serverInstance.getTransaction.mockResolvedValue({
      status: "NOT_FOUND",
    });

    const expectation = expect(
      createStream(mockAddress, mockAddress, "1000", 100, 1000)
    ).rejects.toThrowError(
      new TransactionError("timeout", "Transaction confirmation timed out. Please check your explorer.")
    );

    // Advance fake timers 15 times to trigger all retries
    for (let i = 0; i < 15; i++) {
      await vi.advanceTimersByTimeAsync(1500);
    }

    await expectation;

    // Default maxRetries is 15
    expect(serverInstance.getTransaction).toHaveBeenCalledTimes(15);
    vi.useRealTimers();
  });

  // ── 3. Base Fee Configuration ──────────────────────────────────────────────

  it("defaults to 100 stroops base fee if not overridden", async () => {
    await createStream(mockAddress, mockAddress, "1000", 100, 1000);
    const simulatedTx = serverInstance.simulateTransaction.mock.calls[0][0];
    expect(simulatedTx.fee).toBe("100");
  });

  it("uses the configured base fee from transactionConfig", async () => {
    const originalFee = transactionConfig.baseFee;
    try {
      transactionConfig.baseFee = 250;
      await createStream(mockAddress, mockAddress, "1000", 100, 1000);
      const simulatedTx = serverInstance.simulateTransaction.mock.calls[0][0];
      expect(simulatedTx.fee).toBe("250");
    } finally {
      transactionConfig.baseFee = originalFee;
    }
  });

  // ── 4. Configurable confirmation budget ────────────────────────────────────

  describe("waitForTransaction — configurable confirmation budget", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("respects a custom confirmationMaxRetries from transactionConfig", async () => {
      vi.useFakeTimers();

      const originalRetries = transactionConfig.confirmationMaxRetries;
      transactionConfig.confirmationMaxRetries = 3;

      serverInstance.getTransaction.mockResolvedValue({ status: "NOT_FOUND" });

      const promise = createStream(mockAddress, mockAddress, "1000", 100, 1000);
      promise.catch(() => {});

      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(transactionConfig.confirmationDelayMs);
      }

      await expect(promise).rejects.toThrowError(
        new TransactionError("timeout", "Transaction confirmation timed out. Please check your explorer."),
      );

      expect(serverInstance.getTransaction).toHaveBeenCalledTimes(3);

      transactionConfig.confirmationMaxRetries = originalRetries;
    });

    it("respects a custom confirmationDelayMs from transactionConfig", async () => {
      vi.useFakeTimers();

      const originalRetries = transactionConfig.confirmationMaxRetries;
      const originalDelay = transactionConfig.confirmationDelayMs;
      transactionConfig.confirmationMaxRetries = 2;
      transactionConfig.confirmationDelayMs = 500;

      serverInstance.getTransaction.mockResolvedValue({ status: "NOT_FOUND" });

      const promise = createStream(mockAddress, mockAddress, "1000", 100, 1000);
      promise.catch(() => {});

      // Should NOT time out after fewer than confirmationMaxRetries × delay ms
      await vi.advanceTimersByTimeAsync(499);
      expect(serverInstance.getTransaction).toHaveBeenCalledTimes(1);

      // Advance through the remaining retries
      await vi.advanceTimersByTimeAsync(501);
      await vi.advanceTimersByTimeAsync(500);

      await expect(promise).rejects.toThrowError(
        new TransactionError("timeout", "Transaction confirmation timed out. Please check your explorer."),
      );

      expect(serverInstance.getTransaction).toHaveBeenCalledTimes(2);

      transactionConfig.confirmationMaxRetries = originalRetries;
      transactionConfig.confirmationDelayMs = originalDelay;
    });

    it("succeeds when the transaction confirms within the configured budget", async () => {
      vi.useFakeTimers();

      const originalRetries = transactionConfig.confirmationMaxRetries;
      const originalDelay = transactionConfig.confirmationDelayMs;
      transactionConfig.confirmationMaxRetries = 5;
      transactionConfig.confirmationDelayMs = 1000;

      serverInstance.getTransaction
        .mockResolvedValueOnce({ status: "NOT_FOUND" })
        .mockResolvedValueOnce({ status: "NOT_FOUND" })
        .mockResolvedValueOnce({ status: "SUCCESS", txHash: "mock_tx_hash" });

      const promise = createStream(mockAddress, mockAddress, "1000", 100, 1000);

      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(1000);

      const res = await promise;
      expect(res.status).toBe("SUCCESS");
      expect(serverInstance.getTransaction).toHaveBeenCalledTimes(3);

      transactionConfig.confirmationMaxRetries = originalRetries;
      transactionConfig.confirmationDelayMs = originalDelay;
    });

    it("uses default retries (15) when transactionConfig.confirmationMaxRetries is its default", async () => {
      vi.useFakeTimers();

      serverInstance.getTransaction.mockResolvedValue({ status: "NOT_FOUND" });

      const promise = createStream(mockAddress, mockAddress, "1000", 100, 1000);
      promise.catch(() => {});

      // Advance 15 times at the default delay (1500ms)
      for (let i = 0; i < 15; i++) {
        await vi.advanceTimersByTimeAsync(1500);
      }

      await expect(promise).rejects.toThrowError(
        new TransactionError("timeout", "Transaction confirmation timed out. Please check your explorer."),
      );

      expect(serverInstance.getTransaction).toHaveBeenCalledTimes(15);
    });
  });

  // ── 4. withTimeout helper ──────────────────────────────────────────────────

  describe("withTimeout helper", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("should resolve with the value when the promise settles before the timeout", async () => {
      const result = await withTimeout(Promise.resolve("ok"), 1000, "test");
      expect(result).toBe("ok");
    });

    it("should reject with the original error when the promise rejects before the timeout", async () => {
      await expect(
        withTimeout(Promise.reject(new Error("nope")), 1000, "test"),
      ).rejects.toThrowError("nope");
    });

    it("should reject with TransactionError('timeout', ...) when the promise never settles", async () => {
      vi.useFakeTimers();

      const neverSettles = new Promise<void>(() => {});
      const promise = withTimeout(neverSettles, 500, "Freighter network check");

      // Attach a catch handler before advancing time to prevent Node.js from
      // detecting the promise rejection as unhandled when vitest fires the
      // setTimeout callback synchronously during advanceTimersByTimeAsync.
      promise.catch(() => {});

      await vi.advanceTimersByTimeAsync(500);

      await expect(promise).rejects.toThrowError(
        new TransactionError("timeout", "Freighter network check timed out after 500ms."),
      );
    });

    it("should clear the timer when the promise resolves before the timeout", async () => {
      vi.useFakeTimers();

      await withTimeout(Promise.resolve("ok"), 1000, "test");

      // After resolution no pending timers should remain
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  // ── 4. Freighter network timeout via validateNetwork (integration) ────────

  describe("validateNetwork timeout", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("should throw a timeout error when getNetwork never resolves", async () => {
      vi.useFakeTimers();

      vi.mocked(freighter.getNetwork).mockReturnValue(new Promise(() => {}));

      const promise = createStream(mockAddress, mockAddress, "1000", 100, 1000);
      promise.catch(() => {});

      await vi.advanceTimersByTimeAsync(FREIGHTER_NETWORK_TIMEOUT_MS);

      await expect(promise).rejects.toThrowError(
        new TransactionError("timeout", `Freighter network check timed out after ${FREIGHTER_NETWORK_TIMEOUT_MS}ms.`),
      );
    });

    it("should produce a timeout error that is distinct from a network_mismatch error", async () => {
      vi.useFakeTimers();

      vi.mocked(freighter.getNetwork).mockReturnValue(new Promise(() => {}));

      const timeoutPromise = createStream(mockAddress, mockAddress, "1000", 100, 1000);
      timeoutPromise.catch(() => {});

      await vi.advanceTimersByTimeAsync(FREIGHTER_NETWORK_TIMEOUT_MS);

      let timeoutError: any;
      try {
        await timeoutPromise;
      } catch (err) {
        timeoutError = err;
      }

      expect(timeoutError).toBeInstanceOf(TransactionError);
      expect(timeoutError.type).toBe("timeout");
      expect(timeoutError.type).not.toBe("network_mismatch");
      expect(timeoutError.type).not.toBe("rpc");

      vi.useRealTimers();
    });

    it("should still detect a network mismatch after the timeout wrapper when getNetwork resolves", async () => {
      vi.mocked(freighter.getNetwork).mockResolvedValue({
        network: "PUBLIC",
        networkPassphrase: "Public Global Stellar Network ; September 2015",
      });

      await expect(
        createStream(mockAddress, mockAddress, "1000", 100, 1000),
      ).rejects.toThrowError(
        new TransactionError("network_mismatch", "Wrong Stellar network. Expected TESTNET, but wallet is connected to PUBLIC."),
      );
    });

    it("should not hang when getNetwork rejects with a Freighter error", async () => {
      vi.mocked(freighter.getNetwork).mockRejectedValue(new Error("Freighter not installed"));

      let error: any;
      try {
        await createStream(mockAddress, mockAddress, "1000", 100, 1000);
      } catch (err) {
        error = err;
      }

      expect(error).toBeInstanceOf(TransactionError);
      expect(error.type).toBe("rpc");
      expect(error.message).toContain("Freighter not connected or unavailable.");
    });
  });

  // ── 5. Non-Error throws & toErrorMessage ───────────────────────────────────

  describe("non-Error throws and toErrorMessage", () => {
    it("extracts messages from Error, string, object, and undefined values", () => {
      expect(toErrorMessage(new Error("boom"))).toBe("boom");
      expect(toErrorMessage("plain string error")).toBe("plain string error");
      expect(toErrorMessage({ message: "object message" })).toBe("object message");
      expect(toErrorMessage({ error: "object error field" })).toBe("object error field");
      expect(toErrorMessage({ code: 500 })).toBe('{"code":500}');
      expect(toErrorMessage(undefined)).toBe("undefined");
      expect(toErrorMessage(null)).toBe("null");
    });

    it("handles string throws from simulateTransaction", async () => {
      serverInstance.simulateTransaction.mockRejectedValue("rpc string failure");

      await expect(
        createStream(mockAddress, mockAddress, "1000", 100, 1000),
      ).rejects.toMatchObject({
        type: "rpc",
        code: "rpc.simulation_failed",
        message: "Soroban RPC simulation failed to execute.",
        detail: "rpc string failure",
        details: { retryable: true },
      });
    });

    it("handles plain object throws from wallet signing", async () => {
      vi.mocked(freighter.signTransaction).mockRejectedValue({ code: "user_rejected" });

      await expect(
        createStream(mockAddress, mockAddress, "1000", 100, 1000),
      ).rejects.toMatchObject({
        type: "rejected",
        message: "Transaction signature request was declined by the user.",
        details: { retryable: true },
      });
    });

    it("cancels before opening the wallet when the signal is already aborted", async () => {
      const invocations = [
        (signal: AbortSignal) =>
          createStream(mockAddress, mockAddress, "1000", 100, 1000, undefined, {
            signal,
          }),
        (signal: AbortSignal) =>
          withdraw(mockAddress, "1", "500", { signal }),
        (signal: AbortSignal) =>
          topUpStream(mockAddress, "1", "500", { signal }),
        (signal: AbortSignal) =>
          pauseStream(mockAddress, "1", { signal }),
        (signal: AbortSignal) =>
          cancelStream(mockAddress, "1", { signal }),
      ];

      for (const invoke of invocations) {
        const controller = new AbortController();
        controller.abort();
        await expect(invoke(controller.signal)).rejects.toMatchObject({
          name: "AbortError",
        });
      }

      expect(freighter.getNetwork).not.toHaveBeenCalled();
      expect(freighter.signTransaction).not.toHaveBeenCalled();
      expect(serverInstance.sendTransaction).not.toHaveBeenCalled();
    });

    it("stops before signing if aborted during network validation", async () => {
      const controller = new AbortController();
      vi.mocked(freighter.getNetwork).mockImplementation(async () => {
        controller.abort();
        return {
          network: "TESTNET",
          networkPassphrase: "Test Stellar Public Network ; September 2015",
        };
      });

      await expect(
        createStream(mockAddress, mockAddress, "1000", 100, 1000, undefined, {
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });

      expect(freighter.signTransaction).not.toHaveBeenCalled();
      expect(serverInstance.sendTransaction).not.toHaveBeenCalled();
    });

    it("stops polling and reports the hash as indeterminate when aborted mid-poll", async () => {
      vi.useFakeTimers();
      try {
        serverInstance.getTransaction.mockResolvedValue({ status: "NOT_FOUND" });
        const controller = new AbortController();
        const promise = createStream(
          mockAddress,
          mockAddress,
          "1000",
          100,
          1000,
          undefined,
          { signal: controller.signal },
        );
        promise.catch(() => {});

        await vi.advanceTimersByTimeAsync(0);
        expect(serverInstance.getTransaction).toHaveBeenCalledTimes(1);

        controller.abort();
        await vi.advanceTimersByTimeAsync(5000);

        await expect(promise).rejects.toMatchObject({
          type: "timeout",
          details: { retryable: false, txHash: "mock_tx_hash" },
          txHash: "mock_tx_hash",
        });
        expect(serverInstance.getTransaction).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("reports the hash as indeterminate when aborted during submission", async () => {
      const controller = new AbortController();
      serverInstance.sendTransaction.mockImplementation(async () => {
        controller.abort();
        return { status: "PENDING", hash: "aborted_submit_hash" };
      });

      await expect(
        withdraw(mockAddress, "1", "500", { signal: controller.signal }),
      ).rejects.toMatchObject({
        type: "timeout",
        details: {
          retryable: false,
          txHash: "aborted_submit_hash",
        },
        txHash: "aborted_submit_hash",
      });
      expect(serverInstance.getTransaction).not.toHaveBeenCalled();
    });

    it("handles undefined throws from wallet signing and RPC calls", async () => {
      vi.mocked(freighter.signTransaction).mockRejectedValue(undefined);

      await expect(
        createStream(mockAddress, mockAddress, "1000", 100, 1000),
      ).rejects.toMatchObject({
        type: "unknown",
        code: "unknown.wallet_signing_failed",
        message: "Freighter signing failed.",
        detail: "undefined",
      });

      serverInstance.sendTransaction.mockRejectedValue(undefined);
      vi.mocked(freighter.signTransaction).mockImplementation(async (xdrString) => ({
        signedTxXdr: xdrString,
        signerAddress: mockAddress,
      }));

      await expect(
        createStream(mockAddress, mockAddress, "1000", 100, 1000),
      ).rejects.toMatchObject({
        type: "rpc",
        code: "rpc.submit_failed",
        message: "Failed to submit signed transaction to RPC.",
        detail: "undefined",
      });
    });
  });
});
