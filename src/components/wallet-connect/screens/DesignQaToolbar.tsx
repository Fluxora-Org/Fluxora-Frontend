import styles from "../../ConnectWalletModal.module.css";
import type { WalletConnectDisplayState } from "./index";

interface DesignQaToolbarProps {
  activeState: WalletConnectDisplayState | null;
  onSelectState: (state: WalletConnectDisplayState | null) => void;
}

const previewStates: Array<{
  label: string;
  state: WalletConnectDisplayState | null;
}> = [
  { label: "Default View", state: null },
  { label: "Not Installed", state: "not_installed" },
  { label: "Rejected", state: "rejected" },
  { label: "Popup Blocked", state: "popup_blocked" },
  { label: "Wrong Network", state: "network_mismatch" },
  { label: "Timed Out", state: "network_timeout" },
  { label: "HW: Search", state: "device-searching" },
  { label: "HW: Select", state: "device-found-selecting" },
  { label: "HW: Confirm", state: "awaiting-device-confirmation" },
  { label: "HW: Locked", state: "device-locked-error" },
  { label: "HW: Wrong App", state: "wrong-app-error" },
  { label: "HW: Unplugged", state: "unplugged-error" },
  { label: "HW: Mobile Unsupported", state: "mobile-unsupported" },
];

export default function DesignQaToolbar({
  activeState,
  onSelectState,
}: DesignQaToolbarProps) {
  return (
    <div className={styles.previewToolbar} data-testid="design-qa-toolbar">
      <span className={styles.previewTitle}>Design QA Preview:</span>
      <div
        className={styles.previewBtnGroup}
        role="group"
        aria-label="Select design preview state"
      >
        {previewStates.map(({ label, state }) => (
          <button
            type="button"
            className={`${styles.previewButton} ${activeState === state ? styles.previewButtonActive : ""}`}
            onClick={() => onSelectState(state)}
            aria-pressed={activeState === state}
            key={label}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
