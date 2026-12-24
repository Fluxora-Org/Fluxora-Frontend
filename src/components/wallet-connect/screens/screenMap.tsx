import type { ReactNode } from "react";
import {
  AwaitingDeviceConfirmationScreen,
  DeviceFoundScreen,
  DeviceLockedErrorScreen,
  DeviceSearchingScreen,
  MobileUnsupportedScreen,
  NetworkMismatchScreen,
  NetworkTimeoutScreen,
  NotInstalledScreen,
  PopupBlockedScreen,
  RejectedScreen,
  UnpluggedErrorScreen,
  WrongAppErrorScreen,
  type ScreenActions,
  type WalletConnectDisplayState,
} from "./index";

export const walletConnectScreenMap: Record<
  WalletConnectDisplayState,
  (props: ScreenActions) => ReactNode
> = {
  not_installed: (props) => <NotInstalledScreen {...props} />,
  rejected: (props) => <RejectedScreen {...props} />,
  popup_blocked: (props) => <PopupBlockedScreen {...props} />,
  network_mismatch: (props) => <NetworkMismatchScreen {...props} />,
  network_timeout: (props) => <NetworkTimeoutScreen {...props} />,
  "device-searching": (props) => <DeviceSearchingScreen {...props} />,
  "device-found-selecting": (props) => <DeviceFoundScreen {...props} />,
  "awaiting-device-confirmation": (props) => (
    <AwaitingDeviceConfirmationScreen {...props} />
  ),
  "device-locked-error": (props) => <DeviceLockedErrorScreen {...props} />,
  "wrong-app-error": (props) => <WrongAppErrorScreen {...props} />,
  "unplugged-error": (props) => <UnpluggedErrorScreen {...props} />,
  "mobile-unsupported": (props) => <MobileUnsupportedScreen {...props} />,
};
