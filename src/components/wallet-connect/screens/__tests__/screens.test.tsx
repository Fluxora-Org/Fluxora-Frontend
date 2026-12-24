import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  DeviceFoundScreen,
  WalletListScreen,
  type ScreenActions,
  type WalletConnectDisplayState,
} from "..";
import { walletConnectScreenMap } from "../screenMap";

const t: ScreenActions["t"] = (key) => String(key);

const actions: ScreenActions = {
  t,
  send: vi.fn(),
  onBack: vi.fn(),
  onRetry: vi.fn(),
  onDownloadFreighter: vi.fn(),
  showStateSwitcher: true,
  expectedNetworkLabel: "Testnet",
  actualNetworkLabel: "Mainnet",
  onSimulateConnection: vi.fn(),
  onMobileConnect: vi.fn(),
};

const screenCases: Array<[WalletConnectDisplayState, string]> = [
  ["not_installed", "error-state-not-installed"],
  ["rejected", "error-state-rejected"],
  ["popup_blocked", "error-state-popup-blocked"],
  ["network_mismatch", "error-state-network-mismatch"],
  ["network_timeout", "error-state-network-timeout"],
  ["device-searching", "error-state-device-searching"],
  ["device-found-selecting", "error-state-device-found-selecting"],
  ["awaiting-device-confirmation", "error-state-awaiting-device-confirmation"],
  ["device-locked-error", "error-state-device-locked-error"],
  ["wrong-app-error", "error-state-wrong-app-error"],
  ["unplugged-error", "error-state-unplugged-error"],
  ["mobile-unsupported", "error-state-mobile-unsupported"],
];

describe("wallet connection screens", () => {
  it("renders the default wallet-selection screen", () => {
    render(
      <WalletListScreen
        t={t}
        walletOptions={[]}
        hoveredOptionId={null}
        focusedOptionId={null}
        connectingId={null}
        isConnecting={false}
        onHover={vi.fn()}
        onFocus={vi.fn()}
      />,
    );

    expect(screen.getByText("connectWallet.title")).toBeInTheDocument();
  });

  it.each(screenCases)("renders %s as its own screen", (state, testId) => {
    render(<>{walletConnectScreenMap[state](actions)}</>);
    expect(screen.getByTestId(testId)).toBeInTheDocument();
  });

  it("validates custom Stellar derivation paths within the device screen", () => {
    render(<DeviceFoundScreen {...actions} />);

    fireEvent.change(
      screen.getByLabelText("connectWallet.deviceFound.derivationLabel"),
      {
        target: { value: "custom" },
      },
    );

    const pathInput = screen.getByLabelText(
      "connectWallet.deviceFound.ariaCustomPath",
    );
    const confirmButton = screen.getByRole("button", {
      name: "connectWallet.deviceFound.ariaConfirm",
    });

    fireEvent.change(pathInput, { target: { value: "not-a-path" } });
    expect(pathInput).toHaveAttribute("aria-invalid", "true");
    expect(confirmButton).toBeDisabled();

    fireEvent.change(pathInput, { target: { value: "m/44'/148'/12'" } });
    expect(pathInput).toHaveAttribute("aria-invalid", "false");
    expect(confirmButton).toBeEnabled();
  });
});
