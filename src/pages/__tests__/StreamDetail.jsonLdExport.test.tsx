import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import StreamDetail from "../StreamDetail";
import * as streamsService from "../../lib/api/streamsService";
import type { StreamJsonLd } from "../../lib/api/streamsService";
import type { StreamRecord } from "../../data/streamRecords";

const baseStream: StreamRecord = {
  id: "STR/123",
  name: "Engineering Grant",
  summary: "Monthly allocation for core developers",
  recipientName: "Alice",
  recipientAddress: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  treasuryName: "Treasury",
  treasuryAddress: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBWHF",
  depositAmount: 10000,
  streamedAmount: 4000,
  withdrawableAmount: 2000,
  remainingAmount: 6000,
  monthlyRate: 1000,
  startDate: "2026-01-01",
  endDate: "2026-10-01",
  status: "Active",
  health: "Healthy",
  healthNote: "Stream is running normally",
  asset: "USDC",
  progress: 40,
  auditNote: "",
  tags: [],
  timeline: [],
};

const jsonLd: StreamJsonLd = {
  "@context": "https://fluxora.dev/ns/v1",
  "@type": "PaymentStream",
  "@id": "https://fluxora.dev/streams/STR%2F123",
  identifier: "STR/123",
  sender: baseStream.treasuryAddress,
  recipient: baseStream.recipientAddress,
  depositAmount: "10000",
  streamedAmount: "4000",
  remainingAmount: "6000",
  ratePerSecond: "0.00038",
  startTime: 1767225600,
  endTime: 1790812800,
  status: "Active",
  contractId: "",
  transactionHash: "",
};

function renderStreamDetail() {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/app/streams/STR%2F123"]}>
        <Routes>
          <Route path="/app/streams/:streamId" element={<StreamDetail />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
}

describe("StreamDetail JSON-LD export", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(streamsService, "getStreamById").mockResolvedValue(baseStream);
  });

  it("downloads JSON-LD and revokes the object URL", async () => {
    const user = userEvent.setup();
    const getJsonLd = vi
      .spyOn(streamsService, "getStreamJsonLd")
      .mockResolvedValue(jsonLd);
    const createObjectURL = vi.fn(() => "blob:jsonld");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    renderStreamDetail();
    await user.click(await screen.findByTestId("download-jsonld-btn"));

    await waitFor(() => {
      expect(getJsonLd).toHaveBeenCalledWith("STR/123");
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:jsonld");
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const toast = await screen.findByTestId("jsonld-export-toast");
    expect(toast).toHaveTextContent("JSON-LD file downloaded.");
    vi.unstubAllGlobals();
  });

  it("shows a not-found toast when the export returns 404", async () => {
    const user = userEvent.setup();
    vi.spyOn(streamsService, "getStreamJsonLd").mockResolvedValue(null);

    renderStreamDetail();
    await user.click(await screen.findByTestId("download-jsonld-btn"));

    const toast = await screen.findByTestId("jsonld-export-toast");
    expect(toast).toHaveAttribute("role", "alert");
    expect(toast).toHaveTextContent(
      "Stream not found. The JSON-LD export is unavailable.",
    );
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("shows a retryable toast for network failures and retries", async () => {
    const user = userEvent.setup();
    const getJsonLd = vi
      .spyOn(streamsService, "getStreamJsonLd")
      .mockRejectedValueOnce(
        new streamsService.StreamsServiceError("offline", "network"),
      )
      .mockResolvedValueOnce(jsonLd);
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:jsonld"),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderStreamDetail();
    await user.click(await screen.findByTestId("download-jsonld-btn"));

    const toast = await screen.findByTestId("jsonld-export-toast");
    expect(toast).toHaveTextContent(
      "Unable to download JSON-LD. Check your connection and try again.",
    );

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(getJsonLd).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId("jsonld-export-toast")).toHaveTextContent(
        "JSON-LD file downloaded.",
      );
    });
    vi.unstubAllGlobals();
  });

  it("disables the button and marks it busy while the export is in flight", async () => {
    const user = userEvent.setup();
    let resolveExport: (value: StreamJsonLd | null) => void = () => {};
    vi.spyOn(streamsService, "getStreamJsonLd").mockImplementation(
      () => new Promise((resolve) => {
        resolveExport = resolve;
      }),
    );

    renderStreamDetail();
    const button = await screen.findByTestId("download-jsonld-btn");
    await user.click(button);

    await waitFor(() => {
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute("aria-busy", "true");
    });

    resolveExport(null);
    await waitFor(() => {
      expect(button).not.toBeDisabled();
      expect(button).toHaveAttribute("aria-busy", "false");
    });
  });
});
