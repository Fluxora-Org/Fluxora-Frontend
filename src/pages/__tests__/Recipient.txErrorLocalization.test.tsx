import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Recipient from "../Recipient";
import { TransactionError } from "../../lib/stellar/tx";
import type { StreamRecord } from "../../data/streamRecords";

const withdrawMock = vi.hoisted(() => vi.fn());
const addToastMock = vi.hoisted(() => vi.fn());

vi.mock("../../i18n", async () => {
  const actual = await vi.importActual<typeof import("../../i18n")>("../../i18n");
  const { en } = await import("../../i18n/en");
  const { es } = await import("../../i18n/es");
  const catalog = { ...en, ...es } as typeof en;
  return {
    ...actual,
    useI18n: () => ({
      locale: "es",
      t: (key: keyof typeof en, params?: Record<string, string | number>) =>
        actual.translate(catalog, en, key, params),
      changeLocale: () => {},
    }),
    I18nProvider: ({ children }: { children: React.ReactNode }) => children,
  };
});

vi.mock("../../i18n/index", async () => {
  const actual = await vi.importActual<typeof import("../../i18n")>("../../i18n");
  const { en } = await import("../../i18n/en");
  const { es } = await import("../../i18n/es");
  const catalog = { ...en, ...es } as typeof en;
  return {
    ...actual,
    useI18n: () => ({
      locale: "es",
      t: (key: keyof typeof en, params?: Record<string, string | number>) =>
        actual.translate(catalog, en, key, params),
      changeLocale: () => {},
    }),
    I18nProvider: ({ children }: { children: React.ReactNode }) => children,
  };
});

vi.mock("../../components/wallet-connect/Walletcontext", () => ({
  useWallet: () => ({
    connected: true,
    address: "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN",
    network: "TESTNET",
    loading: false,
    error: null,
    expectedNetwork: "TESTNET",
    expectedNetworkLabel: "Testnet",
    isNetworkMismatch: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

const stream = vi.hoisted((): StreamRecord => ({
  id: "2",
  name: "Recipient Stream",
  recipientName: "Recipient",
  recipientAddress: "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN",
  treasuryName: "Treasury",
  treasuryAddress: "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT",
  asset: "USDC",
  status: "Active",
  monthlyRate: 5000,
  depositAmount: 60000,
  streamedAmount: 5000,
  withdrawableAmount: 4200,
  remainingAmount: 35000,
  progress: 42,
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  summary: "Recipient stream for testing",
  health: "Healthy",
  healthNote: "",
  auditNote: "",
  tags: [],
  timeline: [],
}));

vi.mock("../../components/treasuryOverviewPage/useTreasury", () => ({
  useRecipientStreams: () => ({
    streams: [stream],
    loading: false,
    error: null,
    refetch: vi.fn(),
    retryCount: 0,
  }),
}));

vi.mock("../../lib/stellar/tx", async () => {
  const actual = await vi.importActual<typeof import("../../lib/stellar/tx")>("../../lib/stellar/tx");
  return { ...actual, withdraw: withdrawMock };
});

vi.mock("../../components/toast/ToastProvider", () => ({
  useToast: () => ({ addToast: addToastMock, removeToast: vi.fn(), dismiss: vi.fn() }),
  useOptionalToast: () => ({ addToast: addToastMock, removeToast: vi.fn(), dismiss: vi.fn() }),
  ToastProvider: ({ children }: { children: React.ReactNode }) => children,
}));

describe("Recipient transaction error localization (es)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    withdrawMock.mockReset();
    addToastMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a localized withdrawal toast and keeps technical detail out of the UI", async () => {
    withdrawMock.mockRejectedValue(
      new TransactionError(
        "network_mismatch",
        "Wrong Stellar network.",
        {},
        "network_mismatch.wrong_network",
        { expected: "TESTNET", actual: "PUBLIC" },
        "RAW_XDR_DETAIL_SHOULD_NOT_RENDER",
      ),
    );

    render(<Recipient />);
    act(() => {
      vi.advanceTimersByTime(400);
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Withdraw 4,200 USDC/i }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    const expectedMessage =
      "Red Stellar incorrecta. Se esperaba TESTNET, pero la cartera está conectada a PUBLIC.";
    const expectedToast = `La retirada falló: ${expectedMessage}`;

    expect(addToastMock).toHaveBeenCalledWith(
      expectedToast,
      "error",
      expect.objectContaining({ persist: { kind: "transaction-failed" } }),
    );
    expect(screen.getByText(expectedMessage)).toBeInTheDocument();
    expect(screen.queryByText(/RAW_XDR_DETAIL_SHOULD_NOT_RENDER/)).toBeNull();
  });
});
