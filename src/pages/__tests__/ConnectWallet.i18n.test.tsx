import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import ConnectWallet from "../ConnectWallet";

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
    connected: false,
    loading: false,
    address: null,
    network: null,
    expectedNetwork: "TESTNET",
    expectedNetworkLabel: "Testnet",
    error: null,
    isNetworkMismatch: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
}));

describe("ConnectWallet failure localization (es)", () => {
  it("renders the localized rejected-connection copy", () => {
    render(
      <MemoryRouter>
        <ConnectWallet initialError="rejected" />
      </MemoryRouter>,
    );

    expect(
      screen.getByText("Solicitud de conexión rechazada"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /La solicitud de conexión fue rechazada\. Abra la extensión de su cartera/i,
      ),
    ).toBeInTheDocument();
  });

  it("interpolates the expected network in the wrong-network message", () => {
    render(
      <MemoryRouter>
        <ConnectWallet initialError="wrong_network" />
      </MemoryRouter>,
    );

    expect(screen.getByText("Red Stellar incorrecta")).toBeInTheDocument();
    expect(
      screen.getByText(/Cambie la red de la extensión de su cartera a Testnet/i),
    ).toBeInTheDocument();
  });
});
