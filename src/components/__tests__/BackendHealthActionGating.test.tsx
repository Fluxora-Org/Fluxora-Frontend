import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import RequireWalletAction from "../RequireWalletAction";

const mockUseWallet = vi.fn();
const mockUseBackendHealth = vi.fn();

vi.mock("../wallet-connect/Walletcontext", () => ({
  useWallet: () => mockUseWallet(),
}));
vi.mock("../../hooks/useBackendHealth", () => ({
  useBackendHealth: () => mockUseBackendHealth(),
}));
vi.mock("../../lib/config", () => ({
  isE2EEnabled: () => false,
}));

describe("RequireWalletAction backend gating", () => {
  it("disables action when backend unavailable", () => {
    mockUseWallet.mockReturnValue({ loading: false, connected: true, isNetworkMismatch: false, error: null });
    mockUseBackendHealth.mockReturnValue({ isUnavailable: true, health: { status: "unavailable", phase: "starting" } });
    render(
      <RequireWalletAction>
        <button type="button">Do thing</button>
      </RequireWalletAction>,
    );
    expect(screen.queryByRole("button", { name: "Do thing" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/Backend unavailable/i);
  });

  it("renders children when backend ok", () => {
    mockUseWallet.mockReturnValue({ loading: false, connected: true, isNetworkMismatch: false, error: null });
    mockUseBackendHealth.mockReturnValue({ isUnavailable: false, health: { status: "ok" } });
    render(
      <RequireWalletAction>
        <button type="button">Do thing</button>
      </RequireWalletAction>,
    );
    expect(screen.getByRole("button", { name: "Do thing" })).toBeInTheDocument();
  });
});
