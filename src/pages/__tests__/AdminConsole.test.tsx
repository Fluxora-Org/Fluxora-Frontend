import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { AdminSessionProvider } from "../../context/AdminSessionContext";
import { I18nProvider } from "../../i18n";
import AdminConsole from "../AdminConsole";
import {
  AdminServiceError,
  getAdminDeprecations,
  getAdminDiagnostics,
  getAdminStatus,
  updateAdminPause,
} from "../../lib/api/adminService";

const mockWalletState = {
  connected: true,
  address: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  network: "TESTNET",
  error: null,
  loading: false,
  providerId: "freighter" as const,
  accountContextVersion: 0,
  connectionStatus: "connected" as const,
  reconnect: vi.fn(),
  expectedNetwork: "TESTNET" as const,
  expectedNetworkLabel: "Testnet",
  isNetworkMismatch: false,
  connect: vi.fn(),
  disconnect: vi.fn(),
};

vi.mock("../../components/wallet-connect/Walletcontext", () => ({
  useWallet: () => mockWalletState,
}));

vi.mock("../../lib/api/adminService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/api/adminService")>();
  return {
    ...actual,
    getAdminStatus: vi.fn(),
    getAdminDiagnostics: vi.fn(),
    getAdminDeprecations: vi.fn(),
    updateAdminPause: vi.fn(),
  };
});

function renderAdminConsole() {
  return render(
    <I18nProvider>
      <AdminSessionProvider>
        <AdminConsole />
      </AdminSessionProvider>
    </I18nProvider>,
  );
}

describe("AdminConsole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWalletState.connected = true;
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders locked state initially and passes axe accessibility check", async () => {
    const { container } = renderAdminConsole();

    expect(
      screen.getByRole("heading", { name: /operator console/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/admin api key/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /unlock console/i }),
    ).toBeDisabled();

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  it("never writes the admin key to localStorage or sessionStorage", async () => {
    const localSetSpy = vi.spyOn(Storage.prototype, "setItem");

    vi.mocked(getAdminStatus).mockResolvedValue({
      pauseFlags: { streamCreation: false, ingestion: false },
    });
    vi.mocked(getAdminDiagnostics).mockResolvedValue({
      db: "healthy",
    });
    vi.mocked(getAdminDeprecations).mockResolvedValue([]);

    renderAdminConsole();

    const input = screen.getByLabelText(/admin api key/i);
    fireEvent.change(input, { target: { value: "super-secret-admin-key-999" } });
    fireEvent.click(screen.getByRole("button", { name: /unlock console/i }));

    await waitFor(() => {
      expect(screen.getByText(/pause flags/i)).toBeInTheDocument();
    });

    // Lock the console
    fireEvent.click(screen.getByRole("button", { name: /^lock$/i }));
    expect(screen.getByLabelText(/admin api key/i)).toBeInTheDocument();

    expect(localSetSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    localSetSpy.mockRestore();
  });

  it("shows loading state, then renders status, diagnostics definition list, and deprecations, and passes axe", async () => {
    let resolveStatus!: (value: {
      pauseFlags: { streamCreation: boolean; ingestion: boolean };
    }) => void;
    vi.mocked(getAdminStatus).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStatus = resolve;
        }),
    );
    vi.mocked(getAdminDiagnostics).mockResolvedValue({
      version: "1.2.3",
      untrustedHtml: "<img src=x onerror=alert(1)>",
    });
    vi.mocked(getAdminDeprecations).mockResolvedValue([
      {
        endpoint: "/api/v1/old",
        sunset: "2027-06-01",
        replacement: "/api/v2/new",
        message: "Migrate before sunset",
      },
    ]);

    const { container } = renderAdminConsole();

    fireEvent.change(screen.getByLabelText(/admin api key/i), {
      target: { value: "valid-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /unlock console/i }));

    expect(screen.getByRole("status")).toHaveTextContent(/loading/i);

    resolveStatus({
      pauseFlags: { streamCreation: false, ingestion: true },
    });

    await waitFor(() => {
      expect(screen.getByText(/backend diagnostics/i)).toBeInTheDocument();
    });

    // Diagnostics rendered as definition list with untrusted text escaped
    const dl = container.querySelector("dl");
    expect(dl).not.toBeNull();
    expect(screen.getByText("version")).toBeInTheDocument();
    expect(screen.getByText("1.2.3")).toBeInTheDocument();
    expect(
      screen.getByText("<img src=x onerror=alert(1)>"),
    ).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();

    // Deprecations rendered
    expect(screen.getByText("/api/v1/old")).toBeInTheDocument();
    expect(screen.getByText("Migrate before sunset")).toBeInTheDocument();

    const results = await axe(container);
    expect(results.violations).toEqual([]);
  });

  it("renders error banner on non-auth backend failure", async () => {
    vi.mocked(getAdminStatus).mockRejectedValue(
      new AdminServiceError("Backend unavailable", "http", 503),
    );
    vi.mocked(getAdminDiagnostics).mockResolvedValue({});
    vi.mocked(getAdminDeprecations).mockResolvedValue([]);

    renderAdminConsole();

    fireEvent.change(screen.getByLabelText(/admin api key/i), {
      target: { value: "valid-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /unlock console/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Backend unavailable",
      );
    });
  });

  it("locks console and displays reason on 401 response", async () => {
    vi.mocked(getAdminStatus).mockRejectedValue(
      new AdminServiceError("Invalid admin token", "http", 401),
    );
    vi.mocked(getAdminDiagnostics).mockResolvedValue({});
    vi.mocked(getAdminDeprecations).mockResolvedValue([]);

    renderAdminConsole();

    fireEvent.change(screen.getByLabelText(/admin api key/i), {
      target: { value: "wrong-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /unlock console/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/admin api key/i)).toBeInTheDocument();
    });

    expect(screen.getByRole("alert")).toHaveTextContent(/invalid admin token/i);
  });

  it("toggles pause flag after confirmation modal and reflects response", async () => {
    vi.mocked(getAdminStatus).mockResolvedValue({
      pauseFlags: { streamCreation: false, ingestion: false },
    });
    vi.mocked(getAdminDiagnostics).mockResolvedValue({ db: "ok" });
    vi.mocked(getAdminDeprecations).mockResolvedValue([]);
    vi.mocked(updateAdminPause).mockResolvedValue({
      streamCreation: true,
      ingestion: false,
    });

    renderAdminConsole();

    fireEvent.change(screen.getByLabelText(/admin api key/i), {
      target: { value: "valid-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /unlock console/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /pause stream creation/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /pause stream creation/i }),
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/pause stream creation\?/i);
    expect(dialog).toHaveTextContent(/reject all new stream creation/i);

    const confirmBtn = screen.getAllByRole("button", {
      name: /pause stream creation/i,
    })[1];
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(updateAdminPause).toHaveBeenCalledWith("valid-key", {
        streamCreation: true,
      });
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /resume stream creation/i }),
      ).toBeInTheDocument();
    });
  });

  it("clears the admin key when the wallet disconnects", async () => {
    vi.mocked(getAdminStatus).mockResolvedValue({
      pauseFlags: { streamCreation: false, ingestion: false },
    });
    vi.mocked(getAdminDiagnostics).mockResolvedValue({ db: "ok" });
    vi.mocked(getAdminDeprecations).mockResolvedValue([]);

    const { rerender } = renderAdminConsole();

    fireEvent.change(screen.getByLabelText(/admin api key/i), {
      target: { value: "valid-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /unlock console/i }));

    await waitFor(() => {
      expect(screen.getByText(/pause flags/i)).toBeInTheDocument();
    });

    mockWalletState.connected = false;
    rerender(
      <I18nProvider>
        <AdminSessionProvider>
          <AdminConsole />
        </AdminSessionProvider>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/admin api key/i)).toBeInTheDocument();
    });
  });
});
