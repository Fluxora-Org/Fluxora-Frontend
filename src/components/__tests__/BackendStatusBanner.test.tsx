import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import BackendStatusBanner from "../BackendStatusBanner";

const mockUseBackendHealth = vi.fn();
vi.mock("../../hooks/useBackendHealth", () => ({
  useBackendHealth: () => mockUseBackendHealth(),
}));

vi.mock("../../i18n", () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

describe("BackendStatusBanner", () => {
  it("renders nothing when backend is ok", () => {
    mockUseBackendHealth.mockReturnValue({ health: { status: "ok" }, isUnavailable: false, deployment: null, refresh: () => {} });
    const { container } = render(<BackendStatusBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows degraded banner", () => {
    mockUseBackendHealth.mockReturnValue({ health: { status: "degraded" }, isUnavailable: false, deployment: null, refresh: () => {} });
    render(<BackendStatusBanner />);
    const banner = screen.getByTestId("backend-status-banner");
    expect(banner).toHaveAttribute("role", "status");
    expect(banner).toHaveAttribute("data-status", "degraded");
    expect(screen.getByText("backendStatus.degraded")).toBeInTheDocument();
  });

  it("shows starting banner", () => {
    mockUseBackendHealth.mockReturnValue({ health: { status: "unavailable", phase: "starting" }, isUnavailable: true, deployment: null, refresh: () => {} });
    render(<BackendStatusBanner />);
    expect(screen.getByTestId("backend-status-banner")).toHaveAttribute("data-phase", "starting");
    expect(screen.getByText("backendStatus.starting")).toBeInTheDocument();
  });

  it("shows shutting-down banner", () => {
    mockUseBackendHealth.mockReturnValue({ health: { status: "unavailable", phase: "shutting_down" }, isUnavailable: true, deployment: null, refresh: () => {} });
    render(<BackendStatusBanner />);
    expect(screen.getByTestId("backend-status-banner")).toHaveAttribute("data-phase", "shutting_down");
    expect(screen.getByText("backendStatus.shuttingDown")).toBeInTheDocument();
  });

  it("shows generic unavailable banner", () => {
    mockUseBackendHealth.mockReturnValue({ health: { status: "unavailable", phase: "unknown" }, isUnavailable: true, deployment: null, refresh: () => {} });
    render(<BackendStatusBanner />);
    expect(screen.getByText("backendStatus.unavailable")).toBeInTheDocument();
  });
});
