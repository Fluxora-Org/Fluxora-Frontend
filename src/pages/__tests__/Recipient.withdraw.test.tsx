import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Recipient, {
  getWithdrawAmount,
  selectWithdrawStream,
} from "../Recipient";
import { normalizeStreamRecord } from "../../data/streamRecords";

const state = vi.hoisted(() => ({
  streams: [] as any[],
  demoMode: false,
  withdraw: vi.fn(),
  getStatus: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock("../../lib/config", async (original) => ({
  ...(await original<any>()),
  config: {
    get demoMode() {
      return state.demoMode;
    },
    networkLabel: "Testnet",
  },
}));
vi.mock("../../components/wallet-connect/Walletcontext", () => ({
  useWallet: () => ({
    connected: true,
    address: "GRECIPIENT",
    isNetworkMismatch: false,
  }),
}));
vi.mock("../useRecipientPageData", () => ({
  useRecipientPageData: () => ({
    streams: state.streams,
    hasLiveStreams: state.streams.length > 0,
    hasStreams: true,
    walletConnected: true,
    balance: 22600,
    activeStreams: 2,
    totalAccrued: 25000,
    totalWithdrawn: 2400,
    pageLoading: false,
    effectiveEmptyStateLoading: false,
    isRetryingDisabled: false,
    error: null,
    retryCount: 0,
    isRetryExhausted: false,
    retryButtonRef: { current: null },
    refetch: state.refetch,
  }),
}));
vi.mock("../../lib/stellar/tx", () => ({
  withdraw: (...args: unknown[]) => state.withdraw(...args),
  getTransactionStatus: (...args: unknown[]) => state.getStatus(...args),
}));
vi.mock("../../components/MetaTags", () => ({ MetaTags: () => null }));
vi.mock("../../components/recipient/RecipientStreams", () => ({
  RecipientStreams: () => null,
}));
vi.mock("../../components/recipient/RecipientMonthlySummary", () => ({
  default: () => null,
}));
vi.mock("../../components/receipt/TransactionReceiptPreview", () => ({
  TransactionReceiptPreview: ({ data: receipt }: any) => (
    <pre data-testid="receipt">{JSON.stringify(receipt)}</pre>
  ),
}));
vi.mock("../../utils/faviconBadge", () => ({
  useFaviconBadge: () => undefined,
}));

const stream = (overrides = {}) => ({
  id: "STR-001",
  onChainStreamId: "42",
  status: "Active",
  withdrawableAmount: 1.0000001,
  withdrawableAmountRaw: "1.0000001",
  ...overrides,
});
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  state.demoMode = false;
  state.streams = [stream()];
  state.withdraw.mockResolvedValue({ txHash: "real-transaction-hash" });
  state.getStatus.mockResolvedValue("confirmed");
});

describe("recipient stream withdrawal", () => {
  it("never submits demo fallback data in live mode", () => {
    state.streams = [];
    render(<Recipient />);
    const button = screen.getByRole("button", {
      name: "No stream available for withdrawal",
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(state.withdraw).not.toHaveBeenCalled();
  });

  it("withdraws the pinned stream's exact amount and on-chain ID, not the total", async () => {
    state.streams = [
      stream(),
      stream({
        id: "STR-002",
        onChainStreamId: "73",
        isPinned: true,
        withdrawableAmount: 900719925.4740993,
        withdrawableAmountRaw: "900719925.4740993",
      }),
    ];
    render(<Recipient />);
    fireEvent.click(screen.getByRole("button", { name: /^Withdraw / }));
    await waitFor(() =>
      expect(state.withdraw).toHaveBeenCalledWith(
        "GRECIPIENT",
        "73",
        "9007199254740993",
      ),
    );
  });

  it("builds a confirmed receipt with the real response hash after resolution", async () => {
    render(<Recipient />);
    fireEvent.click(screen.getByRole("button", { name: /^Withdraw / }));
    const receipt = await screen.findByTestId("receipt");
    expect(JSON.parse(receipt.textContent!)).toMatchObject({
      streamId: "42",
      txHash: "real-transaction-hash",
      status: "confirmed",
    });
    expect(state.getStatus).toHaveBeenCalledWith("real-transaction-hash");
  });

  it("submits once for a double click while signing", async () => {
    let resolve!: (value: { txHash: string }) => void;
    state.withdraw.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    render(<Recipient />);
    const button = screen.getByRole("button", { name: /^Withdraw / });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(state.withdraw).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ txHash: "real-transaction-hash" }));
    expect(state.withdraw).toHaveBeenCalledTimes(1);
  });

  it("simulates demo withdrawals without signing or polling", async () => {
    state.demoMode = true;
    state.streams = [];
    render(<Recipient />);
    fireEvent.click(screen.getByRole("button", { name: /^Withdraw / }));
    expect(
      JSON.parse((await screen.findByTestId("receipt")).textContent!),
    ).toMatchObject({ network: "Demo", txHash: null });
    expect(state.withdraw).not.toHaveBeenCalled();
    expect(state.getStatus).not.toHaveBeenCalled();
  });

  it.each([
    { onChainStreamId: undefined },
    { withdrawableAmountRaw: undefined },
  ])("disables records missing contract-safe data: %j", (overrides) => {
    state.streams = [stream(overrides)];
    render(<Recipient />);
    expect(
      screen.getByRole("button", {
        name: "No stream available for withdrawal",
      }),
    ).toBeDisabled();
    expect(
      screen.getByText(/withdrawals require an on-chain stream ID/),
    ).toBeInTheDocument();
    expect(state.withdraw).not.toHaveBeenCalled();
  });

  it("shows submission failures without a fabricated receipt", async () => {
    state.withdraw.mockRejectedValue(new Error("Wallet rejected"));
    render(<Recipient />);
    fireEvent.click(screen.getByRole("button", { name: /^Withdraw / }));
    await screen.findByRole("button", { name: "Withdrawal Failed - Retry" });
    expect(screen.queryByTestId("receipt")).not.toBeInTheDocument();
  });

  it("does not label failed chain outcomes as confirmed", async () => {
    state.getStatus.mockResolvedValue("failed");
    render(<Recipient />);
    fireEvent.click(screen.getByRole("button", { name: /^Withdraw / }));
    expect(
      JSON.parse((await screen.findByTestId("receipt")).textContent!),
    ).toMatchObject({ status: "failed", txHash: "real-transaction-hash" });
  });
});

describe("exact withdrawal data", () => {
  it("preserves decimal API strings before numeric display conversion", () => {
    expect(
      normalizeStreamRecord({ withdrawableAmount: "900719925.4740993" })
        .withdrawableAmountRaw,
    ).toBe("900719925.4740993");
    expect(
      normalizeStreamRecord({ withdrawableAmount: 1.2345678 })
        .withdrawableAmountRaw,
    ).toBeUndefined();
    expect(
      normalizeStreamRecord({ withdrawableAmount: 12 }).withdrawableAmountRaw,
    ).toBe("12");
  });
  it("scales exact units and refuses invalid, overprecise or out-of-range amounts", () => {
    expect(getWithdrawAmount("0.0000001")).toBe("1");
    expect(getWithdrawAmount("900719925.4740993")).toBe("9007199254740993");
    for (const value of [
      undefined,
      "0",
      "NaN",
      "-1",
      "0.00000001",
      "1844674407370.9551616",
    ]) {
      expect(getWithdrawAmount(value)).toBeNull();
    }
  });
  it("never infers an on-chain ID from a numeric API ID", () => {
    expect(
      selectWithdrawStream([stream({ id: "42", onChainStreamId: undefined })]),
    ).toBeNull();
  });
});
