import { MouseEvent, useEffect, useRef, useState } from "react";
import styles from "./ConnectWalletModal.module.css";
import { isConnected, requestAccess, getNetwork } from "@stellar/freighter-api";
import { useWallet } from "./wallet-connect/Walletcontext";
import { getExpectedStellarNetwork } from "../lib/stellarNetwork";
import { getNetworkLabel } from "../lib/config";
import { isMobileViewport, VIEWPORT_RESIZE_DEBOUNCE_MS } from "../lib/breakpoints";
import { useWalletStateMachine } from "./wallet-connect/useWalletStateMachine";
import { albedoProvider } from "./wallet-connect/walletProviders";
import { toWalletProviderError } from "./wallet-connect/walletProvider";
import { useI18n } from "../i18n";
import freighterIcon from "../assets/images/freighter.svg";
import albedoIcon from "../assets/images/albedo.svg";
import walletconnectIcon from "../assets/images/walletconnect.svg";
import hardwareIcon from "../assets/images/hardware.svg";
import {
  WalletListScreen,
  type ScreenActions,
  type WalletConnectDisplayState,
} from "./wallet-connect/screens";
import { walletConnectScreenMap } from "./wallet-connect/screens/screenMap";
import DesignQaToolbar from "./wallet-connect/screens/DesignQaToolbar";

/** Duration (ms) before the Freighter network check is considered hung. */
const NETWORK_TIMEOUT_MS = 5000;

/**
 * Wraps a promise with a timeout that rejects after `ms` milliseconds.
 * The underlying timer is cleared when the promise settles, preventing
 * unnecessary work after resolution or rejection.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("NETWORK_CHECK_TIMEOUT")), ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

/**
 * Maps an Albedo connect failure to the machine's error states. A blocked popup
 * and a stalled popup keep their own screens; anything else is a rejection.
 */
function mapAlbedoErrorToState(
  error: unknown,
): "not_installed" | "rejected" | "popup_blocked" | "network_timeout" {
  switch (toWalletProviderError(error, "rejected").type) {
    case "popup_blocked":
      return "popup_blocked";
    case "timeout":
      return "network_timeout";
    case "not_installed":
      return "not_installed";
    default:
      return "rejected";
  }
}

export interface ConnectWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnectFreighter?: () => void;
  onConnectAlbedo?: () => void;
  onConnectWalletConnect?: () => void;
  /**
   * Optional controlled error state to drive the modal view from a parent
   * component (e.g. Design QA preview tool). When provided this overrides
   * the machine's derived view state.
   */
  errorState?:
    | "not_installed"
    | "rejected"
    | "popup_blocked"
    | "network_mismatch"
    | "network_timeout"
    | "device-searching"
    | "device-found-selecting"
    | "awaiting-device-confirmation"
    | "device-locked-error"
    | "wrong-app-error"
    | "unplugged-error"
    | "mobile-unsupported"
    | null;
  /** Handler for retrying connection */
  onRetryConnection?: () => void;
  /** Handler for downloading extension */
  onDownloadFreighter?: () => void;
  /** Handler invoked when a wallet connection attempt fails with an error category */
  onError?: (
    error: "not_installed" | "rejected" | "network_mismatch" | "network_timeout"
  ) => void;
  /**
   * Optional flag to explicitly show or hide the Design QA Preview switcher
   * (default: `import.meta.env.DEV`, hidden in production builds).
   */
  showStateSwitcher?: boolean;
  expectedNetworkLabel?: string;
  actualNetworkLabel?: string | null;
}

interface WalletOption {
  id: string;
  name: string;
  description: string;
  icon: string;
  iconSrc?: string;
  action: () => void;
  disabled?: boolean;
}

// Deterministic network label — memoized so it is identical across
// rerenders even if getNetworkLabel or getExpectedStellarNetwork have
// side effects or are replaced between renders.
const stableExpectedNetworkLabel = getNetworkLabel(getExpectedStellarNetwork());

/**
 * Maps the state machine's canonical state name to the legacy
 * `errorState` string shape used by the prop API and the Design QA toolbar.
 */
type LegacyErrorState =
  | WalletConnectDisplayState
  | null;

export default function ConnectWalletModal({
  isOpen,
  onClose,
  onConnectFreighter,
  onConnectAlbedo,
  onConnectWalletConnect,
  errorState,
  onRetryConnection,
  onDownloadFreighter,
  onError,
  showStateSwitcher = import.meta.env.DEV,
  expectedNetworkLabel = stableExpectedNetworkLabel,
  actualNetworkLabel = null,
}: ConnectWalletModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  // ── State machine ──────────────────────────────────────────────────────────
  const { machineState, send, setRequestInFlight } = useWalletStateMachine();

  // Track hovered/focused options in default view
  const [hoveredOptionId, setHoveredOptionId] = useState<string | null>(null);
  const [focusedOptionId, setFocusedOptionId] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);

  // Keep a ref-based in-flight guard that the async handler can read
  // synchronously (avoids stale closure issues with the ref inside the hook).
  const isRequestInFlight = useRef(false);

  // Which wallet the last connect attempt targeted, so RETRY re-attempts the
  // same wallet instead of always falling back to Freighter.
  const lastAttemptProviderRef = useRef<"freighter" | "albedo">("freighter");

  const { t } = useI18n();
  const { connect } = useWallet();

  const [isMobile, setIsMobile] = useState(() => isMobileViewport());
  const [isSimulatingHardwareFlow, setIsSimulatingHardwareFlow] = useState(false);

  // ── Derive the effective display state ────────────────────────────────────
  // The `errorState` prop (Design-QA / controlled mode) takes priority over
  // the machine state so that parent components can still drive the view for
  // review purposes without interfering with production flows.
  const effectiveDisplayState: LegacyErrorState = (() => {
    if (errorState !== undefined) return errorState ?? null;
    switch (machineState) {
      case "not_installed":        return "not_installed";
      case "rejected":             return "rejected";
      case "popup_blocked":        return "popup_blocked";
      case "network_mismatch":     return "network_mismatch";
      case "network_timeout":      return "network_timeout";
      case "device_searching":     return "device-searching";
      case "device_found_selecting": return "device-found-selecting";
      case "awaiting_device_confirmation": return "awaiting-device-confirmation";
      case "device_locked_error":  return "device-locked-error";
      case "wrong_app_error":      return "wrong-app-error";
      case "unplugged_error":      return "unplugged-error";
      case "mobile_unsupported":   return "mobile-unsupported";
      default:                     return null; // idle, connecting, connected
    }
  })();

  // Whether the modal is currently in the default wallet-list view.
  const isDefaultView = effectiveDisplayState === null && machineState !== "connecting";
  // Show connecting spinner on the Freighter option while machine is connecting.
  const isConnecting = machineState === "connecting";

  // ── Viewport resize tracking ───────────────────────────────────────────────
  useEffect(() => {
    let debounceId: ReturnType<typeof setTimeout> | undefined;

    const syncMobileState = () => {
      const mobile = isMobileViewport();
      setIsMobile((prev) => (prev === mobile ? prev : mobile));
    };

    const handleResize = () => {
      clearTimeout(debounceId);
      debounceId = setTimeout(syncMobileState, VIEWPORT_RESIZE_DEBOUNCE_MS);
    };

    window.addEventListener("resize", handleResize);

    return () => {
      clearTimeout(debounceId);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // Simulate desktop scanning transition (only in Design QA simulation mode)
  useEffect(() => {
    if (effectiveDisplayState === "device-searching" && isSimulatingHardwareFlow) {
      const timer = setTimeout(() => {
        send({ type: "DEVICE_FOUND" });
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [effectiveDisplayState, isSimulatingHardwareFlow, send]);

  // Simulate on-device approval confirmation transition (Design QA only)
  useEffect(() => {
    if (effectiveDisplayState === "awaiting-device-confirmation" && isSimulatingHardwareFlow) {
      const timer = setTimeout(() => {
        connect("GDU4D7EXAMPLEADDRESS0L50DR222222222222222222222222222222", "TESTNET");
        send({ type: "CONNECTION_SUCCESS" });
        setIsSimulatingHardwareFlow(false);
        if (onConnectFreighter) {
          onConnectFreighter();
        }
        onClose();
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [effectiveDisplayState, isSimulatingHardwareFlow, connect, onClose, onConnectFreighter, send]);

  /** Handle hardware wallet selection (drives the machine). */
  const handleHardwareClick = () => {
    setIsSimulatingHardwareFlow(true);
    if (isMobile) {
      send({ type: "SELECT_HARDWARE_MOBILE" });
    } else {
      send({ type: "SELECT_HARDWARE" });
    }
  };

  /**
   * Handle Freighter selection: drives the machine to `connecting`, performs
   * the actual Freighter API calls, then sends the appropriate result event.
   */
  const handleFreighterClick = async () => {
    // Machine-level guard: SELECT_FREIGHTER is ignored while in-flight.
    if (isRequestInFlight.current) return;
    lastAttemptProviderRef.current = "freighter";

    // Drive the machine into the connecting state BEFORE marking in-flight,
    // so the machine's send() guard (which checks the hook's inFlightRef) does
    // not swallow the SELECT_FREIGHTER event.
    send({ type: "SELECT_FREIGHTER" });

    isRequestInFlight.current = true;
    setRequestInFlight(true);
    setConnectingId("freighter");

    try {
      const ready = await isConnected();
      if (!ready.isConnected) {
        send({ type: "ERROR", error: "not_installed" });
        onError?.("not_installed");
        if (onDownloadFreighter) {
          onDownloadFreighter();
        }
        return;
      }

      const access = await requestAccess();
      if (access.error || !access.address) {
        send({ type: "ERROR", error: "rejected" });
        onError?.("rejected");
        return;
      }

      const net = await withTimeout(getNetwork(), NETWORK_TIMEOUT_MS);
      if (net.error || !net.network) {
        send({ type: "ERROR", error: "rejected" });
        onError?.("rejected");
        return;
      }

      const expectedNet = getExpectedStellarNetwork();
      const actualUpper = net.network.toUpperCase();
      const expectedUpper = expectedNet.toUpperCase();
      if (actualUpper !== expectedUpper) {
        send({ type: "ERROR", error: "network_mismatch" });
        onError?.("network_mismatch");
        return;
      }

      // Successful connection!
      connect(access.address, net.network);
      send({ type: "CONNECTION_SUCCESS" });
      if (onConnectFreighter) {
        onConnectFreighter();
      }
      onClose();
    } catch (err) {
      if (err instanceof Error && err.message === "NETWORK_CHECK_TIMEOUT") {
        send({ type: "ERROR", error: "network_timeout" });
        onError?.("network_timeout");
      } else {
        send({ type: "ERROR", error: "rejected" });
        onError?.("rejected");
      }
    } finally {
      isRequestInFlight.current = false;
      setRequestInFlight(false);
      setConnectingId(null);
    }
  };

  /**
   * Handle Albedo selection. Albedo resolves via a popup, and the adapter maps
   * blocked/closed/stalled popups to distinct error categories.
   */
  const handleAlbedoClick = async () => {
    if (isRequestInFlight.current) return;
    lastAttemptProviderRef.current = "albedo";

    send({ type: "SELECT_ALBEDO" });

    isRequestInFlight.current = true;
    setRequestInFlight(true);
    setConnectingId("albedo");

    try {
      const account = await albedoProvider.connect();

      const expectedNet = getExpectedStellarNetwork();
      if (account.network.toUpperCase() !== expectedNet.toUpperCase()) {
        send({ type: "ERROR", error: "network_mismatch" });
        return;
      }

      connect(account.address, account.network, "albedo");
      send({ type: "CONNECTION_SUCCESS" });
      if (onConnectAlbedo) {
        onConnectAlbedo();
      }
      onClose();
    } catch (err) {
      send({ type: "ERROR", error: mapAlbedoErrorToState(err) });
    } finally {
      isRequestInFlight.current = false;
      setRequestInFlight(false);
      setConnectingId(null);
    }
  };

  /** Retry the connection from an error state, targeting the same wallet. */
  const handleRetryConnection = () => {
    const provider = lastAttemptProviderRef.current;
    send({ type: "RETRY" });
    if (onRetryConnection) {
      onRetryConnection();
    }
    // Re-attempt the connection after driving the machine to `connecting`.
    void (provider === "albedo" ? handleAlbedoClick() : handleFreighterClick());
  };

  /** Return to the wallet selection list (idle). */
  const handleBackToWalletSelection = () => {
    send({ type: "BACK" });
    if (onRetryConnection) {
      onRetryConnection();
    }
  };

  // ── Keyboard navigation & Focus Trapping ───────────────────────────────────
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isRequestInFlight.current) {
          return;
        }
        onClose();
        return;
      }

      if (e.key !== "Tab") {
        return;
      }

      const focusableElements = modalRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );

      if (!focusableElements || focusableElements.length === 0) {
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (e.shiftKey && document.activeElement === firstElement) {
        e.preventDefault();
        lastElement.focus();
      } else if (!e.shiftKey && document.activeElement === lastElement) {
        e.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    // Auto-focus the close button or primary action when the modal opens
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    };
  }, [isOpen, onClose]);

  // Focus Management: Automatically shift focus to the primary recovery action when the screen changes
  useEffect(() => {
    if (!isOpen) return;

    const timer = setTimeout(() => {
      if (effectiveDisplayState) {
        const autofocusElement = modalRef.current?.querySelector<HTMLElement>(
          '[data-autofocus="true"]'
        );
        if (autofocusElement) {
          autofocusElement.focus();
        } else {
          closeButtonRef.current?.focus();
        }
      } else {
        closeButtonRef.current?.focus();
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [isOpen, effectiveDisplayState]);

  if (!isOpen) {
    return null;
  }

  const handleBackdropClick = (e: MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  const walletOptions: WalletOption[] = [
    {
      id: "freighter",
      name: "Freighter",
      description: t("connectWallet.walletDescription.freighter"),
      icon: "🚀",
      iconSrc: freighterIcon,
      action: handleFreighterClick,
    },
    {
      id: "albedo",
      name: "Albedo",
      description: t("connectWallet.walletDescription.albedo"),
      icon: "⭐",
      iconSrc: albedoIcon,
      action: handleAlbedoClick,
    },
    {
      id: "walletconnect",
      name: "WalletConnect",
      description: t("connectWallet.walletDescription.walletConnect"),
      icon: "🔗",
      iconSrc: walletconnectIcon,
      action: onConnectWalletConnect ?? (() => {}),
      disabled: !onConnectWalletConnect,
    },
    {
      id: "hardware",
      name: "Hardware Wallet",
      description: t("connectWallet.walletDescription.hardware"),
      icon: "🛠️",
      iconSrc: hardwareIcon,
      action: handleHardwareClick,
    },
  ];

  const screenActions: ScreenActions = {
    t,
    send,
    onBack: handleBackToWalletSelection,
    onRetry: handleRetryConnection,
    onDownloadFreighter,
    showStateSwitcher,
    expectedNetworkLabel,
    actualNetworkLabel,
    onSimulateConnection: () => {
      connect("GDU4D7EXAMPLEADDRESS0L50DR222222222222222222222222222222", "TESTNET");
      send({ type: "CONNECTION_SUCCESS" });
      if (onConnectFreighter) onConnectFreighter();
      onClose();
    },
    onMobileConnect: () => {
      send({ type: "RESET" });
      if (onConnectWalletConnect) onConnectWalletConnect();
    },
  };

  const screenFor = (state: LegacyErrorState) => {
    if (state === null) {
      return (
        <WalletListScreen
          t={t}
          walletOptions={walletOptions}
          hoveredOptionId={hoveredOptionId}
          focusedOptionId={focusedOptionId}
          connectingId={connectingId}
          isConnecting={isConnecting}
          onHover={setHoveredOptionId}
          onFocus={setFocusedOptionId}
        />
      );
    }
    return walletConnectScreenMap[state](screenActions);
  };

  const handlePreviewState = (state: WalletConnectDisplayState | null) => {
    setIsSimulatingHardwareFlow(false);
    if (state === null) {
      send({ type: "RESET" });
      return;
    }

    switch (state) {
      case "not_installed":
      case "rejected":
      case "network_mismatch":
      case "network_timeout":
        send({ type: "SELECT_FREIGHTER" });
        send({ type: "ERROR", error: state });
        break;
      case "popup_blocked":
        send({ type: "SELECT_ALBEDO" });
        send({ type: "ERROR", error: state });
        break;
      case "device-searching":
        send({ type: "RESET" });
        send({ type: "SELECT_HARDWARE" });
        break;
      case "device-found-selecting":
        send({ type: "RESET" });
        send({ type: "SELECT_HARDWARE" });
        send({ type: "DEVICE_FOUND" });
        break;
      case "awaiting-device-confirmation":
        send({ type: "RESET" });
        send({ type: "SELECT_HARDWARE" });
        send({ type: "DEVICE_FOUND" });
        send({ type: "DEVICE_CONFIRMED" });
        break;
      case "mobile-unsupported":
        send({ type: "RESET" });
        send({ type: "SELECT_HARDWARE_MOBILE" });
        break;
      case "device-locked-error":
      case "wrong-app-error":
      case "unplugged-error": {
        send({ type: "RESET" });
        send({ type: "SELECT_HARDWARE" });
        const error = state === "device-locked-error"
          ? "device_locked_error"
          : state === "wrong-app-error"
            ? "wrong_app_error"
            : "unplugged_error";
        send({ type: "ERROR", error });
        break;
      }
    }
  };

  const screen = isDefaultView
    ? screenFor(null)
    : effectiveDisplayState
      ? screenFor(effectiveDisplayState)
      : null;

  return (
    <div
      className={styles.backdrop}
      onClick={handleBackdropClick}
      data-testid="connect-wallet-backdrop"
    >
      <div
        id="connect-wallet-modal"
        className={styles.modal}
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-wallet-modal-title"
        aria-describedby="connect-wallet-modal-description"
      >
        <button
          type="button"
          ref={closeButtonRef}
          className={styles.closeButton}
          onClick={onClose}
          aria-label={t("connectWallet.ariaCloseDialog")}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>

        {screen}
        {showStateSwitcher && (
          <DesignQaToolbar activeState={effectiveDisplayState} onSelectState={handlePreviewState} />
        )}
      </div>
    </div>
  );
}
