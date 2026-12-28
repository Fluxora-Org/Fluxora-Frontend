import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Layout from "../Layout";
import AppNavbar from "../navigation/AppNavbar";
import { ThemeProvider } from "../../theme/ThemeProvider";
import { AdminSessionProvider } from "../../context/AdminSessionContext";

// Stub unrelated heavy children while keeping AppNavbar, Layout, and the real
// KeyboardShortcutsModal / CommandPaletteModal mounted.
vi.mock("../ConnectWalletModal", () => ({
  default: () => null,
}));

vi.mock("../InstallPWABanner", () => ({
  InstallPWABanner: () => null,
}));

vi.mock("../BackendStatusBanner", () => ({
  default: () => null,
}));

vi.mock("../Footer", () => ({
  default: () => <footer data-testid="mock-footer" />,
}));

vi.mock("../colorBlindSimulation", () => ({
  ColorBlindSimulationProvider: ({
    children,
  }: {
    children: React.ReactNode;
  }) => <>{children}</>,
  ColorBlindToggle: () => null,
}));

vi.mock("../../hooks/useRouteFocus", () => ({
  useRouteFocus: () => undefined,
}));

vi.mock("../voice/VoiceMicButton", () => ({
  VoiceMicButton: () => <div data-testid="mock-voice-mic" />,
}));

vi.mock("../../hooks/useTickingNow", () => ({
  useTickingNow: () => "2026-07-27T12:00:00.000Z",
}));

vi.mock("../navigation/WalletStatus", () => ({
  default: () => <div data-testid="mock-wallet-status" />,
}));

vi.mock("../navigation/NotificationCenter", () => ({
  default: () => null,
  NotificationCenter: () => null,
}));

vi.mock("../navigation/TimezoneIndicator", () => ({
  default: () => null,
}));

vi.mock("../navigation/LanguagePicker", () => ({
  default: () => null,
}));

vi.mock("../navigation/ThemeSegmentedControl", () => ({
  default: () => null,
}));

vi.mock("../../i18n", () => ({
  useI18n: () => ({
    locale: "en",
    setLocale: vi.fn(),
    t: (key: string) => key,
  }),
}));

vi.mock("../wallet-connect/Walletcontext", () => ({
  useWallet: () => ({
    connected: false,
    loading: false,
    address: undefined,
    network: undefined,
    expectedNetwork: "TESTNET",
    expectedNetworkLabel: "Testnet",
    isNetworkMismatch: false,
    disconnect: vi.fn(),
  }),
}));

describe("Layout + AppNavbar command palette mount", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function renderAppRoute(initialPath = "/app") {
    const result = render(
      <ThemeProvider>
        <AdminSessionProvider>
          <MemoryRouter initialEntries={[initialPath]}>
            <AppNavbar />
            <Routes>
              <Route path="/app" element={<Layout />}>
                <Route index element={<div>Dashboard content</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AdminSessionProvider>
      </ThemeProvider>,
    );
    act(() => {
      vi.runAllTimers();
    });
    return result;
  }

  it("opens exactly one dialog when Ctrl+K is pressed on an /app route", () => {
    renderAppRoute("/app");

    expect(screen.queryAllByRole("dialog")).toHaveLength(0);

    act(() => {
      fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    });

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("opens exactly one dialog when Ctrl+Shift+K / uppercase K is pressed on an /app route", () => {
    renderAppRoute("/app");

    act(() => {
      fireEvent.keyDown(document, { key: "K", ctrlKey: true, shiftKey: true });
    });

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
});
