import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../../i18n";
import type { StreamRecord } from "../../../data/streamRecords";
import RecipientMonthlySummary from "../RecipientMonthlySummary";

function makeStream(overrides: Partial<StreamRecord> = {}): StreamRecord {
  return {
    id: "STR-001",
    name: "Test stream",
    recipientName: "Test recipient",
    recipientAddress: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    treasuryName: "Test treasury",
    treasuryAddress: "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT",
    asset: "USDC",
    status: "Active",
    monthlyRate: 1200,
    depositAmount: 14400,
    streamedAmount: 1200,
    withdrawableAmount: 350,
    remainingAmount: 13200,
    progress: 10,
    startDate: "2025-12-01",
    endDate: "2026-12-31",
    summary: "Test stream",
    health: "Healthy",
    healthNote: "",
    auditNote: "",
    tags: [],
    timeline: [
      {
        date: "2026-01-10",
        title: "Recipient withdrew 250 USDC",
        detail: "",
      },
    ],
    ...overrides,
  };
}

function renderSummary(streams: StreamRecord[] = [], locale: "en" | "es" = "en") {
  return render(
    <I18nProvider defaultLocale={locale}>
      <RecipientMonthlySummary streams={streams} />
    </I18nProvider>,
  );
}

describe("RecipientMonthlySummary", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 15, 12));
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it("disables next-month navigation on the current month", () => {
    renderSummary();

    expect(screen.getByText("January 2026")).toBeInTheDocument();
    const nextButton = screen.getByRole("button", { name: "Next month" });
    expect(nextButton).toBeDisabled();
    expect(nextButton).toHaveAttribute("aria-disabled", "true");
  });

  it("navigates from January to December of the previous year", () => {
    renderSummary();

    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByText("December 2025")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("January 2026")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
  });

  it("formats the month label using the active app locale", () => {
    renderSummary([], "es");

    expect(screen.getByText(/enero.*2026/i)).toBeInTheDocument();
  });

  it("shows the empty state and disables printing when there is no activity", () => {
    renderSummary();

    expect(screen.getByRole("status")).toHaveTextContent(
      "No streaming activity in January 2026.",
    );
    expect(
      screen.getByRole("button", { name: "Print monthly summary" }),
    ).toBeDisabled();
  });

  it("renders populated totals and allows printing", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    renderSummary([makeStream()]);

    const totalsRow = screen.getByRole("row", { name: /Totals/ });
    expect(within(totalsRow).getByText("Totals")).toBeInTheDocument();
    expect(totalsRow).toHaveTextContent("1,200 USDC");
    expect(totalsRow).toHaveTextContent("250 USDC");
    expect(totalsRow).toHaveTextContent("350 USDC");

    const printButton = screen.getByRole("button", {
      name: "Print monthly summary",
    });
    expect(printButton).toBeEnabled();
    fireEvent.click(printButton);
    expect(print).toHaveBeenCalledOnce();
  });

  it("hides decorative navigation icons from assistive technology", () => {
    renderSummary();

    for (const name of ["Previous month", "Next month"]) {
      expect(
        screen.getByRole("button", { name }).querySelector("svg"),
      ).toHaveAttribute("aria-hidden", "true");
    }
  });
});
