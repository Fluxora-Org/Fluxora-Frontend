import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamRecord } from "../../data/streamRecords";

const mockGetAccount = vi.fn();
const mockSimulateTransaction = vi.fn();
const mockIsSimulationSuccess = vi.fn();
const mockScValToNative = vi.fn();
const mockContractCall = vi.fn(() => ({ type: "invokeHostFunction" }));

const mockConfig: {
  rpcUrl: string | null;
  streamContractId: string | null;
  network: "TESTNET" | "PUBLIC" | "FUTURENET" | "STANDALONE";
} = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  streamContractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
  network: "TESTNET",
};

vi.mock("../config", () => ({
  get config() {
    return mockConfig;
  },
}));

vi.mock("@stellar/stellar-sdk", () => {
  class MockServer {
    rpcUrl: string;
    constructor(rpcUrl: string) {
      this.rpcUrl = rpcUrl;
    }
    getAccount = mockGetAccount;
    simulateTransaction = mockSimulateTransaction;
  }

  class MockContract {
    contractId: string;
    constructor(contractId: string) {
      this.contractId = contractId;
    }
    call = mockContractCall;
  }

  class MockTransactionBuilder {
    addOperation() {
      return this;
    }
    setTimeout() {
      return this;
    }
    build() {
      return { built: true };
    }
  }

  return {
    Contract: MockContract,
    Networks: {
      PUBLIC: "Public Global Stellar Network ; September 2015",
      TESTNET: "Test SDF Network ; September 2015",
      FUTURENET: "Test SDF Future Network ; October 2022",
      STANDALONE: "Standalone Network ; February 2017",
    },
    TransactionBuilder: MockTransactionBuilder,
    rpc: {
      Server: MockServer,
      Api: {
        isSimulationSuccess: (...args: unknown[]) => mockIsSimulationSuccess(...args),
      },
    },
    scValToNative: (...args: unknown[]) => mockScValToNative(...args),
    xdr: {
      ScVal: {
        scvU64: (val: unknown) => ({ u64: val }),
      },
      Uint64: {
        fromString: (val: string) => val,
      },
    },
  };
});

import {
  clearOnChainStreamCache,
  compareStreamWithContract,
  getOnChainStream,
  ON_CHAIN_STREAM_CACHE_TTL_MS,
  verifyStreamOnChain,
} from "./read";

const api = {
  id: "event-abc",
  onChainStreamId: "7",
  name: "Test",
  recipientName: "Recipient",
  recipientAddress: "GRECIPIENT",
  treasuryName: "Treasury",
  treasuryAddress: "GSENDER",
  asset: "USDC",
  status: "Active",
  monthlyRate: 1,
  depositAmount: 90_071_992_547.40991,
  depositAmountRaw: "90071992547.4099100",
  streamedAmount: 0,
  withdrawableAmount: 0,
  remainingAmount: 9_007_199_254.740991,
  progress: 0,
  startDate: "2026-01-01T00:00:00Z",
  endDate: "2026-02-01T00:00:00Z",
  summary: "",
  health: "Healthy",
  healthNote: "",
  auditNote: "",
  tags: [],
  timeline: [],
} as StreamRecord;

const matchingChainStream = {
  sender: "GSENDER",
  recipient: "GRECIPIENT",
  deposited: "900719925474099100",
  start_time: "1767225600",
  end_time: "1769904000",
  status: 0,
};

describe("compareStreamWithContract", () => {
  it("compares large token amounts without converting contract integers to Number", () => {
    const result = compareStreamWithContract(api, matchingChainStream);
    expect(result).toEqual([]);
  });

  it("reports mismatched fields", () => {
    const result = compareStreamWithContract(api, {
      sender: "GOTHER",
      recipient: "GRECIPIENT",
      deposited: "10000000",
      start_time: "1767225600",
      end_time: "1769904000",
      status: 1,
    });
    expect(result.map((item) => item.field)).toEqual(["sender", "deposit", "status"]);
  });
});

describe("getOnChainStream", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearOnChainStreamCache();
    mockConfig.rpcUrl = "https://soroban-testnet.stellar.org";
    mockConfig.streamContractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
    mockConfig.network = "TESTNET";

    mockGetAccount.mockResolvedValue({ accountId: "GSENDER" });
    mockSimulateTransaction.mockResolvedValue({
      result: { retval: { raw: "scval" } },
    });
    mockIsSimulationSuccess.mockReturnValue(true);
    mockScValToNative.mockReturnValue(matchingChainStream);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("simulates get_stream and returns the decoded native value", async () => {
    const result = await getOnChainStream("7", "GSENDER");
    expect(result).toEqual(matchingChainStream);
    expect(mockGetAccount).toHaveBeenCalledWith("GSENDER");
    expect(mockSimulateTransaction).toHaveBeenCalledTimes(1);
    expect(mockScValToNative).toHaveBeenCalledWith({ raw: "scval" });
  });

  it("rejects invalid non-numeric stream IDs without calling RPC", async () => {
    await expect(getOnChainStream("abc", "GSENDER")).rejects.toThrow(
      "A numeric on-chain stream ID is required.",
    );
    expect(mockGetAccount).not.toHaveBeenCalled();
  });

  it("rejects when rpcUrl or streamContractId is missing", async () => {
    mockConfig.rpcUrl = null;
    await expect(getOnChainStream("7", "GSENDER")).rejects.toThrow(
      "Soroban RPC or stream contract is not configured.",
    );

    mockConfig.rpcUrl = "https://soroban-testnet.stellar.org";
    mockConfig.streamContractId = null;
    await expect(getOnChainStream("7", "GSENDER")).rejects.toThrow(
      "Soroban RPC or stream contract is not configured.",
    );
    expect(mockGetAccount).not.toHaveBeenCalled();
  });

  it("rejects when simulation fails or retval is missing", async () => {
    mockIsSimulationSuccess.mockReturnValue(false);
    await expect(getOnChainStream("7", "GSENDER")).rejects.toThrow(
      "Soroban get_stream simulation failed.",
    );

    mockIsSimulationSuccess.mockReturnValue(true);
    mockSimulateTransaction.mockResolvedValue({ result: {} });
    await expect(getOnChainStream("7", "GSENDER")).rejects.toThrow(
      "Soroban get_stream simulation failed.",
    );
  });

  it("times out when RPC calls hang past timeoutMs", async () => {
    vi.useFakeTimers();
    mockGetAccount.mockImplementation(() => new Promise(() => {}));

    const promise = getOnChainStream("7", "GSENDER", { timeoutMs: 250 });
    const assertion = expect(promise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(250);
    await assertion;
  });

  it("aborts when AbortSignal is triggered", async () => {
    mockGetAccount.mockImplementation(() => new Promise(() => {}));
    const controller = new AbortController();

    const promise = getOnChainStream("7", "GSENDER", { signal: controller.signal });
    controller.abort();
    await expect(promise).rejects.toThrow(/aborted/i);
  });

  it("caches successful results within TTL and re-fetches after expiry", async () => {
    vi.useFakeTimers();

    const first = await getOnChainStream("7", "GSENDER");
    const second = await getOnChainStream("7", "GSENDER");
    expect(first).toEqual(matchingChainStream);
    expect(second).toEqual(matchingChainStream);
    expect(mockGetAccount).toHaveBeenCalledTimes(1);
    expect(mockSimulateTransaction).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(ON_CHAIN_STREAM_CACHE_TTL_MS + 1);

    const third = await getOnChainStream("7", "GSENDER");
    expect(third).toEqual(matchingChainStream);
    expect(mockGetAccount).toHaveBeenCalledTimes(2);
    expect(mockSimulateTransaction).toHaveBeenCalledTimes(2);
  });

  it("keys cache entries by contract ID + stream ID", async () => {
    await getOnChainStream("7", "GSENDER");
    mockConfig.streamContractId = "CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBSC4";
    await getOnChainStream("7", "GSENDER");

    expect(mockGetAccount).toHaveBeenCalledTimes(2);
  });
});

describe("verifyStreamOnChain", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearOnChainStreamCache();
    mockConfig.rpcUrl = "https://soroban-testnet.stellar.org";
    mockConfig.streamContractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
    mockConfig.network = "TESTNET";

    mockGetAccount.mockResolvedValue({ accountId: "GSENDER" });
    mockSimulateTransaction.mockResolvedValue({
      result: { retval: { raw: "scval" } },
    });
    mockIsSimulationSuccess.mockReturnValue(true);
    mockScValToNative.mockReturnValue(matchingChainStream);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns verified when on-chain stream matches API record", async () => {
    const result = await verifyStreamOnChain(api);
    expect(result).toEqual({ status: "verified" });
  });

  it("returns mismatch when on-chain stream differs from API record", async () => {
    mockScValToNative.mockReturnValue({
      ...matchingChainStream,
      sender: "GDIFFERENT",
    });

    const result = await verifyStreamOnChain(api);
    expect(result).toEqual({
      status: "mismatch",
      mismatches: [
        { field: "sender", apiValue: "GSENDER", chainValue: "GDIFFERENT" },
      ],
    });
  });

  it("returns unavailable when onChainStreamId is missing or invalid", async () => {
    const missingIdResult = await verifyStreamOnChain({
      ...api,
      onChainStreamId: undefined,
    });
    expect(missingIdResult.status).toBe("unavailable");

    const invalidIdResult = await verifyStreamOnChain({
      ...api,
      onChainStreamId: "not-a-number",
    });
    expect(invalidIdResult.status).toBe("unavailable");
    expect(mockGetAccount).not.toHaveBeenCalled();
  });

  it("returns unavailable when config is missing", async () => {
    mockConfig.rpcUrl = null;
    const result = await verifyStreamOnChain(api);
    expect(result.status).toBe("unavailable");
  });

  it("returns unavailable on simulation failure without throwing", async () => {
    mockIsSimulationSuccess.mockReturnValue(false);
    const result = await verifyStreamOnChain(api);
    expect(result.status).toBe("unavailable");
  });

  it("returns unavailable with timeout reason on timeout and never throws", async () => {
    vi.useFakeTimers();
    mockSimulateTransaction.mockImplementation(() => new Promise(() => {}));

    const promise = verifyStreamOnChain(api, { timeoutMs: 250 });
    await vi.advanceTimersByTimeAsync(250);
    const result = await promise;

    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") {
      expect(result.reason).toMatch(/timed out/i);
    }
  });
});
