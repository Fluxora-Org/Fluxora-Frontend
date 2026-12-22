import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AdminKeyProvider } from "../../components/admin/AdminKeyContext";
import { I18nProvider } from "../../i18n";
import AdminJobsPage from "../AdminJobsPage";
import * as adminService from "../../lib/api/adminService";

const VALID_CONTRACT_ID = `C${"A".repeat(55)}`;

function renderPage(initialKey = "test-admin-key") {
  return render(
    <I18nProvider defaultLocale="en">
      <AdminKeyProvider initialKey={initialKey}>
        <AdminJobsPage />
      </AdminKeyProvider>
    </I18nProvider>,
  );
}

describe("AdminJobsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  it("renders admin key gate when no key is set and unlocks on submit", async () => {
    vi.spyOn(adminService, "getReindexStatus").mockResolvedValue({
      status: "idle",
    });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);

    renderPage("");

    expect(screen.getByLabelText(/admin api key/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/admin api key/i), {
      target: { value: "my-operator-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /unlock console/i }));

    await waitFor(() => {
      expect(screen.getByText(/contract event reindex/i)).toBeInTheDocument();
    });
  });

  it("polls running reindex job until completed and stops polling on terminal state", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const getStatusSpy = vi
      .spyOn(adminService, "getReindexStatus")
      .mockResolvedValueOnce({
        status: "running",
        contract_id: VALID_CONTRACT_ID,
        ledger: 100,
        progress: 40,
      })
      .mockResolvedValueOnce({
        status: "completed",
        contract_id: VALID_CONTRACT_ID,
        ledger: 100,
        progress: 100,
      });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);

    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId("reindex-status-badge")).toHaveTextContent(
        /running/i,
      );
    });
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "40",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_100);
    });

    await waitFor(() => {
      expect(screen.getByTestId("reindex-status-badge")).toHaveTextContent(
        /completed/i,
      );
    });

    const callCountAfterComplete = getStatusSpy.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(getStatusSpy.mock.calls.length).toBe(callCountAfterComplete);
  });

  it("renders failed reindex state with error details", async () => {
    vi.spyOn(adminService, "getReindexStatus").mockResolvedValue({
      status: "failed",
      contract_id: VALID_CONTRACT_ID,
      error: "RPC rate limit exceeded",
    });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);

    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId("reindex-status-badge")).toHaveTextContent(
        /failed/i,
      );
    });
    expect(screen.getByText(/RPC rate limit exceeded/i)).toBeInTheDocument();
  });

  it("cancels a running reindex via ConfirmModal and shows cancelled state", async () => {
    vi.spyOn(adminService, "getReindexStatus").mockResolvedValue({
      status: "running",
      contract_id: VALID_CONTRACT_ID,
      progress: 25,
    });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);
    const cancelSpy = vi
      .spyOn(adminService, "cancelReindex")
      .mockResolvedValue({
        status: "cancelled",
        contract_id: VALID_CONTRACT_ID,
        progress: 25,
      });

    renderPage();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /cancel reindex/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /cancel reindex/i }));

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(/next batch boundary/i),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: /cancel reindex/i }),
    );

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("reindex-status-badge")).toHaveTextContent(
        /cancelled/i,
      );
    });
  });

  it("handles 409 conflict on startReindex by showing the running job", async () => {
    vi.spyOn(adminService, "getReindexStatus").mockResolvedValue({
      status: "idle",
    });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);
    vi.spyOn(adminService, "startReindex").mockResolvedValue({
      conflict: true,
      message: "Reindex already in progress",
      job: {
        status: "running",
        contract_id: VALID_CONTRACT_ID,
        ledger: 500,
        progress: 60,
      },
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByLabelText(/contract id/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/contract id/i), {
      target: { value: VALID_CONTRACT_ID },
    });
    fireEvent.change(screen.getByLabelText(/^ledger$/i), {
      target: { value: "500" },
    });
    fireEvent.click(screen.getByRole("button", { name: /start reindex/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/reindex already in progress/i),
      ).toBeInTheDocument();
      expect(screen.getByTestId("reindex-status-badge")).toHaveTextContent(
        /running/i,
      );
    });
  });

  it("stops polling when tab is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const getStatusSpy = vi
      .spyOn(adminService, "getReindexStatus")
      .mockResolvedValue({
        status: "running",
        progress: 10,
      });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);

    renderPage();

    await waitFor(() => {
      expect(screen.getByTestId("reindex-status-badge")).toHaveTextContent(
        /running/i,
      );
    });

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    fireEvent(document, new Event("visibilitychange"));

    const callsWhenHidden = getStatusSpy.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(getStatusSpy.mock.calls.length).toBe(callsWhenHidden);
  });

  it("requires typed confirmation and ConfirmModal for production restore", async () => {
    vi.spyOn(adminService, "getReindexStatus").mockResolvedValue({
      status: "idle",
    });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);
    const startRestoreSpy = vi
      .spyOn(adminService, "startRestoreJob")
      .mockResolvedValue({
        jobId: "rst-prod-9",
        backupId: "bkp-2026-04-01",
        targetEnvironment: "production",
        status: "running",
      });

    renderPage();

    await waitFor(() => {
      expect(screen.getByLabelText(/backup id/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/backup id/i), {
      target: { value: "bkp-2026-04-01" },
    });
    fireEvent.change(screen.getByLabelText(/target environment/i), {
      target: { value: "production" },
    });

    // Submit without typed confirmation -> validation error, no API call
    fireEvent.click(screen.getByRole("button", { name: /start restore/i }));
    expect(
      screen.getByText(/type "RESTORE PRODUCTION" to confirm/i),
    ).toBeInTheDocument();
    expect(startRestoreSpy).not.toHaveBeenCalled();

    // Type exact confirmation phrase and submit -> opens ConfirmModal
    fireEvent.change(
      screen.getByPlaceholderText(adminService.PRODUCTION_CONFIRM_PHRASE),
      { target: { value: adminService.PRODUCTION_CONFIRM_PHRASE } },
    );
    fireEvent.click(screen.getByRole("button", { name: /start restore/i }));

    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /restore production/i }),
    );

    await waitFor(() => {
      expect(startRestoreSpy).toHaveBeenCalledWith("test-admin-key", {
        backupId: "bkp-2026-04-01",
        targetEnvironment: "production",
        confirmProduction: true,
      });
      expect(screen.getByTestId("restore-job-rst-prod-9")).toBeInTheDocument();
    });
  });

  it("clears indexer stall after ConfirmModal confirmation", async () => {
    vi.spyOn(adminService, "getReindexStatus").mockResolvedValue({
      status: "idle",
    });
    vi.spyOn(adminService, "listRestoreJobs").mockResolvedValue([]);
    const clearSpy = vi
      .spyOn(adminService, "clearIndexerStall")
      .mockResolvedValue({
        cleared: true,
        message: "Stall cleared successfully",
      });

    renderPage();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /clear indexer stall/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /clear indexer stall/i }),
    );

    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: /clear stall/i }),
    );

    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalledWith("test-admin-key");
      expect(
        screen.getAllByText(/stall cleared successfully/i).length,
      ).toBeGreaterThanOrEqual(1);
    });
  });
});
