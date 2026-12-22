import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import StreamDetail from "../StreamDetail";
import * as streamsService from "../../lib/api/streamsService";
import { clearAll } from "../../lib/optimisticTransactions";
import type { StreamRecord } from "../../data/streamRecords";
import { TransactionError } from "../../lib/stellar/tx";

const { SENDER_ADDRESS, RECIPIENT_ADDRESS } = vi.hoisted(() => ({
  SENDER_ADDRESS:
    "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT",
  RECIPIENT_ADDRESS:
    "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
}));

const pauseStreamMock = vi.hoisted(() => vi.fn());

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
    address: SENDER_ADDRESS,
    network: "TESTNET",
    expectedNetwork: "TESTNET",
    expectedNetworkLabel: "Testnet",
    isNetworkMismatch: false,
    loading: false,
    error: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    clearError: vi.fn(),
    retryConnect: vi.fn(),
    switchNetwork: vi.fn(),
  }),
}));

vi.mock("../../lib/stellar/tx", async () => {
  const actual = await vi.importActual<typeof import("../../lib/stellar/tx")>("../../lib/stellar/tx");
  return { ...actual, pauseStream: pauseStreamMock };
});

const mockStream: StreamRecord = {
  id: "STR-001",
  name: "Dev Grant - Alice",
  summary: "Core grant stream for protocol engineering.",
  recipientName: "Alice M.",
  recipientAddress: RECIPIENT_ADDRESS,
  treasuryName: "Protocol Growth Treasury",
  treasuryAddress: SENDER_ADDRESS,
  depositAmount: 48000,
  streamedAmount: 19250,
  withdrawableAmount: 4200,
  remainingAmount: 28750,
  monthlyRate: 5000,
  startDate: "2026-01-15",
  endDate: "2026-10-15",
  status: "Active",
  health: "Healthy",
  healthNote: "Runway covers the remaining schedule.",
  asset: "USDC",
  progress: 40,
  auditNote: "",
  tags: [],
  timeline: [],
};

describe("StreamDetail transaction error localization (es)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearAll();
    pauseStreamMock.mockReset();
  });

  it("renders the localized contract error message in the action modal", async () => {
    pauseStreamMock.mockRejectedValue(
      new TransactionError(
        "contract",
        "The smart contract rejected this transaction.",
        { category: "state", code: "StreamAlreadyPaused", retryable: false },
        "contract.state",
        {},
        "RAW_XDR_DETAIL_SHOULD_NOT_RENDER",
      ),
    );
    vi.spyOn(streamsService, "getStreamById").mockResolvedValue(mockStream);

    render(
      <HelmetProvider>
        <MemoryRouter initialEntries={[`/app/streams/${mockStream.id}`]}>
          <Routes>
            <Route path="/app/streams/:streamId" element={<StreamDetail />} />
          </Routes>
        </MemoryRouter>
      </HelmetProvider>,
    );

    fireEvent.click(await screen.findByTestId("pause-stream-btn"));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Pause stream",
      }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          "Este flujo ya está pausado. Actualice la página para ver el estado más reciente.",
        ),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/RAW_XDR_DETAIL_SHOULD_NOT_RENDER/)).toBeNull();
  });
});
