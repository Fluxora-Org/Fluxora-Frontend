import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import RecipientEmptyState from "../components/RecipientEmptyState";
import { MetaTags } from "../components/MetaTags";
import ConnectWalletModal from "../components/ConnectWalletModal";
import {
  RecipientStreams,
  type Stream,
} from "../components/recipient/RecipientStreams";
import RecipientLoading from "../components/RecipientLoading";
import ZeroAccrualBanner from "../components/ZeroAccrualBanner";
import { useWallet } from "../components/wallet-connect/Walletcontext";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { useToast } from "../components/toast/ToastProvider";
import { amountToSmallestUnits, formatAssetAmount } from "../lib/formatters";
import { useTransactionSubmission } from "../hooks/useTransactionSubmission";
import type { StreamRecord } from "../data/streamRecords";
import { withdraw, TransactionError } from "../lib/stellar/tx";
import { getTransactionErrorKey } from "../lib/stellar/errorMessages";
import { logger } from "../lib/logger";
import { getPrivacyConsent } from "../lib/api/privacyService";
import { getStreamStatusNotificationContent } from "../components/ToastNotification";
import { TransactionReceiptPreview } from "../components/receipt/TransactionReceiptPreview";
import {
  formatReceiptAmount,
  type ReceiptData,
} from "../utils/receiptGenerator";
import { config, readDemoModeFlag } from "../lib/config";
import { toRecipientStream } from "../lib/recipientStreamMapper";
import {
  Shield,
  Fingerprint,
  Lock,
  Key,
  CheckCircle2,
  XCircle,
  AlertCircle,
  X,
} from "lucide-react";
import RecipientMonthlySummary from "../components/recipient/RecipientMonthlySummary";
import "./Streams.css";
import "./Recipient.css";
import { useFaviconBadge } from "../utils/faviconBadge";
import { useModalAccessibility } from "../components/useModalAccessibility";
import { useRecipientPageData } from "./useRecipientPageData";
import { useI18n, type TranslationKey } from "../i18n";
import { useSecurityGate } from "../hooks/useSecurityGate";
import {
  ALERTS_STORAGE_KEY,
  getBrowserStorage,
  readBrowserStorage,
  writeBrowserStorage,
} from "../lib/browserStorage";

// (Removed top-level timeoutRef and useEffect; will be added inside component)

// Demo balances must never be submitted to the contract.
const USDC_DECIMALS = 7;
const DEMO_BALANCE = 22600.0;
const DEMO_INCOMING_STREAMS: Stream[] = [
  { id: "1", sender: "Treasury", amount: "12000", status: "active" },
  { id: "2", sender: "Payroll", amount: "8600", status: "active" },
];

const MAX_U64 = 18_446_744_073_709_551_615n;
const RECIPIENT_PAGE_TITLE = "Fluxora — Recipient portal";

export type NotificationPermissionState =
  "default" | "granted" | "denied" | "unsupported";

function getBrowserNotificationPermission(): NotificationPermissionState {
  if (typeof window === "undefined" || !("Notification" in window))
    return "unsupported";
  return window.Notification.permission;
}

type WithdrawStreamCandidate = Pick<
  StreamRecord,
  "id" | "onChainStreamId" | "status" | "withdrawableAmount" | "withdrawableAmountRaw"
> & {
  isPinned?: boolean;
};

/** Returns true when a stream id can be encoded as a positive Soroban u64. */
export function isValidWithdrawStreamId(
  streamId: string | null | undefined,
): streamId is string {
  if (!streamId) return false;

  const normalized = streamId.trim();
  if (!/^\d+$/.test(normalized)) return false;

  const value = BigInt(normalized);
  return value > 0n && value <= MAX_U64;
}

/**
 * Selects the recipient stream that should back the next withdrawal.
 * Pinned eligible streams take precedence. API IDs are never contract IDs.
 */
export function selectWithdrawStream(
  streams: WithdrawStreamCandidate[],
): WithdrawStreamCandidate | null {
  const activeWithdrawableStreams = streams.filter(
    (stream) =>
      stream.status === "Active" &&
      getWithdrawAmount(stream.withdrawableAmountRaw) !== null &&
      isValidWithdrawStreamId(stream.onChainStreamId),
  );

  return (
    activeWithdrawableStreams.find((stream) => stream.isPinned) ??
    activeWithdrawableStreams[0] ??
    null
  );
}

/** Converts only an exact API decimal into the contract's positive u64 amount. */
export function getWithdrawAmount(exact: string | undefined): string | null {
  if (!exact || !/^\d+(?:\.\d{1,7})?$/.test(exact.trim())) return null;
  const scaledAmount = amountToSmallestUnits(exact, USDC_DECIMALS).toString();
  const value = BigInt(scaledAmount);
  return value > 0n && value <= MAX_U64 ? scaledAmount : null;
}

export function getRecipientPageTitle(
  count: number,
  isTabFocused: boolean,
): string {
  if (isTabFocused || count <= 0) return RECIPIENT_PAGE_TITLE;

  const displayCount = count > 9 ? "9+" : count.toString();
  return `(${displayCount}) ${RECIPIENT_PAGE_TITLE}`;
}

export default function Recipient() {
  const { t } = useI18n();
  const isOnline = useOnlineStatus();
  const wallet = useWallet();
  const { addToast } = useToast();
  const recipientData = useRecipientPageData({
    address: wallet.address,
    connected: wallet.connected,
    accountContextVersion: wallet.accountContextVersion,
  });
  const {
    streams: liveStreams,
    hasLiveStreams,
    hasStreams,
    walletConnected,
    balance,
    activeStreams,
    totalAccrued,
    totalWithdrawn,
    pageLoading,
    effectiveEmptyStateLoading,
    isRetryingDisabled,
    error: streamsError,
    errorRequestId: streamsErrorRequestId,
    retryCount,
    isRetryExhausted,
    retryButtonRef: pageRetryButtonRef,
    refetch: handlePageRefetch,
  } = recipientData;

  const [txState, setTxState] = useState<
    "idle" | "signing" | "submitting" | "confirmed" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isTabFocused, setIsTabFocused] = useState<boolean>(() =>
    typeof window === "undefined" ? true : document.hasFocus(),
  );
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionState>(getBrowserNotificationPermission);
  const [alertsEnabled, setAlertsEnabled] = useState(
    () =>
      readBrowserStorage(ALERTS_STORAGE_KEY, getBrowserStorage("localStorage")) ===
      "true",
  );
  const [isPrimingNotifications, setIsPrimingNotifications] = useState(false);
  const [notificationState, setNotificationState] = useState<
    | "not-yet-asked"
    | "priming-shown"
    | "permission-granted"
    | "permission-denied"
    | "permission-denied-recovery-hint"
  >("not-yet-asked");
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);
  // Connect-wallet dialog offered by the not-connected empty state (#1732).
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs for modal accessibility
  const enrollmentModalRef = useRef(null);
  const verifyModalRef = useRef(null);

  const securityGate = useSecurityGate({
    accountId: wallet.address,
    onWithdrawVerified: () => {
      void executeOnChainWithdraw();
    },
    onGateDisabled: () => {
      addToast(t("recipient.security.gateDisabledToast"), "success");
    },
  });
  const {
    isBiometricSupported,
    isBiometricEnrolled,
    isSecurityGateEnabled,
    enrollmentStep,
    enrollmentError,
    isEnrollmentModalOpen,
    verifyState,
    verifyActionType,
    verifyError,
    isVerifyModalOpen,
    pinValue,
    confirmPinValue,
    verifyPinValue,
    handleToggleSecurityGate,
    handleUpdatePIN,
    continueToPinSetup,
    closeEnrollment,
    closeVerification,
    beginVerification,
    switchToPinFallback,
    triggerBiometricEnrollment,
    triggerBiometricVerification,
    handleEnrollPinKeyPress,
    handleVerifyPinKeyPress,
    reset: resetSecurityGate,
    setPinValue,
    setConfirmPinValue,
    setEnrollmentError,
    setEnrollmentStep,
    setIsEnrollmentModalOpen,
    setIsSecurityGateEnabled,
  } = securityGate;

  useEffect(() => {
    const handlePrivacyChange = (event: Event) => {
      const detail = (event as CustomEvent<{ biometric_processing_consent?: boolean }>).detail;
      if (detail?.biometric_processing_consent === false) resetSecurityGate();
    };
    window.addEventListener("fluxora:privacy-consent", handlePrivacyChange);
    return () => window.removeEventListener("fluxora:privacy-consent", handlePrivacyChange);
  }, [resetSecurityGate]);

  // Connect accessibility focus trap/scroll lock hooks
  useModalAccessibility({
    isOpen: isEnrollmentModalOpen,
    onClose: closeEnrollment,
    modalRef: enrollmentModalRef,
  });

  useModalAccessibility({
    isOpen: isVerifyModalOpen,
    onClose: () => {
      closeVerification();
      if (txState === "signing") setTxState("idle");
    },
    modalRef: verifyModalRef,
  });

  /**
   * Resets transaction state when the active wallet address changes.
   * This prevents stale errors or pending states from carrying over to a different account.
   */
  useEffect(() => {
    setTxState("idle");
    setErrorMsg(null);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [wallet.address]);

  useEffect(() => {
    const handleBlur = () => setIsTabFocused(false);
    const handleFocus = () => setIsTabFocused(true);

    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      document.title = RECIPIENT_PAGE_TITLE;
    };
  }, []);

  const incomingStreams = useMemo<Stream[]>(() => {
    if (liveStreams.length > 0) {
      return liveStreams.map(toRecipientStream);
    }
    return config.demoMode ? DEMO_INCOMING_STREAMS : [];
  }, [liveStreams]);

  const demoWithdrawStream: WithdrawStreamCandidate = {
    id: "demo",
    onChainStreamId: "1",
    status: "Active",
    withdrawableAmount: DEMO_BALANCE,
    withdrawableAmountRaw: "22600",
  };

  const isDemoMode = readDemoModeFlag() || config.demoMode;
  const withdrawStreamCandidates = walletConnected
    ? hasLiveStreams
      ? liveStreams
      : isDemoMode && !streamsError
        ? [demoWithdrawStream]
        : []
      : config.demoMode ? [demoWithdrawStream] : [];
  const pendingWithdrawalCount = withdrawStreamCandidates.filter(
    (stream) =>
      stream.status === "Active" &&
      getWithdrawAmount(stream.withdrawableAmountRaw) !== null &&
      isValidWithdrawStreamId(stream.onChainStreamId),
  ).length;
  const selectedWithdrawStream = selectWithdrawStream(withdrawStreamCandidates);
  const withdrawalPayload = useRef<ReceiptData | null>(null);
  const withdrawalInFlight = useRef(false);
  const withdrawalSubmission = useTransactionSubmission({
    params: { action: "withdraw", streamId: selectedWithdrawStream?.onChainStreamId },
    submit: async () => {
      const streamId = selectedWithdrawStream?.onChainStreamId;
      const amount = getWithdrawAmount(selectedWithdrawStream?.withdrawableAmountRaw);
      if (config.demoMode || !wallet.address || !isValidWithdrawStreamId(streamId) || !amount) {
        throw new Error("No stream with an on-chain ID and exact withdrawal amount is available.");
      }
      withdrawalPayload.current = {
        streamId,
        type: "Withdrawal",
        sender: "Treasury Smart Contract",
        recipient: wallet.address,
        amount: formatReceiptAmount(amount, USDC_DECIMALS, "USDC"),
        timestamp: new Date().toISOString(),
        status: "pending",
        network: config.networkLabel,
      };
      const response = await withdraw(wallet.address, streamId, amount);
      if (!response.txHash) throw new Error("Withdrawal response did not include a transaction hash.");
      return { txHash: response.txHash };
    },
    onResolved: (outcome, txHash) => {
      withdrawalInFlight.current = false;
      const payload = withdrawalPayload.current;
      if (!payload || payload.recipient !== wallet.address) return;
      setReceiptData({ ...payload, txHash, status: outcome === "timeout" ? "pending" : outcome });
      setShowReceiptModal(true);
      setTxState(outcome === "confirmed" ? "confirmed" : "error");
      if (outcome === "confirmed") {
        addToast("Withdrawal completed successfully on-chain!", "success", {
          timeout: 0, persist: { kind: "withdraw", reference: txHash },
        });
        void handlePageRefetch();
      } else {
        setErrorMsg(outcome === "timeout" ? "Withdrawal confirmation timed out." : "Withdrawal failed on-chain.");
      }
    },
  });

  const networkMismatch = wallet.connected && wallet.isNetworkMismatch;

  useEffect(() => {
    document.title = getRecipientPageTitle(
      pendingWithdrawalCount,
      isTabFocused,
    );
  }, [isTabFocused, pendingWithdrawalCount]);

  useFaviconBadge(pendingWithdrawalCount);

  const setStoredAlertsEnabled = (enabled: boolean) => {
    setAlertsEnabled(enabled);
    writeBrowserStorage(
      ALERTS_STORAGE_KEY,
      String(enabled),
      getBrowserStorage("localStorage"),
    );
  };

  const openNotificationPriming = () => {
    setNotificationState("priming-shown");
    setIsPrimingNotifications(true);
  };

  const enableNotifications = async () => {
    if (!("Notification" in window)) {
      setNotificationPermission("unsupported");
      setNotificationState("permission-denied-recovery-hint");
      setIsPrimingNotifications(false);
      addToast(
        "Browser notifications are not available here. Stream updates remain in Fluxora.",
        "info",
      );
      return;
    }

    const permission = await window.Notification.requestPermission();
    setNotificationPermission(permission);
    setIsPrimingNotifications(false);
    if (permission === "granted") {
      setNotificationState("permission-granted");
      setStoredAlertsEnabled(true);
      addToast("Stream alerts are enabled.", "success");
    } else {
      setNotificationState(
        permission === "denied"
          ? "permission-denied-recovery-hint"
          : "permission-denied",
      );
      addToast(
        "No browser permission was granted. You can try again from stream settings.",
        "info",
      );
    }
  };

  const notificationPreview = getStreamStatusNotificationContent(
    "new-stream",
    "a new USDC stream",
  );

  // Zero-accrual: connected + streams exist + no withdrawable balance yet
  const isZeroAccrual = walletConnected && hasStreams && balance === 0;

  const isPending = txState === "signing" || txState === "submitting" || withdrawalSubmission.isSubmitting;
  const disabled =
    !isOnline ||
    !walletConnected ||
    !wallet.address ||
    networkMismatch ||
    isPending ||
    !selectedWithdrawStream;

  const handleToggleSecurityGate = () => {
    if (isSecurityGateEnabled) {
      setVerifyActionType("disable_gate");
      setVerifyState(
        isBiometricEnrolled && isBiometricSupported
          ? "prompt-active"
          : "unsupported-device-fallback",
      );
      setVerifyPinValue("");
      setVerifyError(null);
      setIsVerifyModalOpen(true);
    } else {
      setIsEnrollmentModalOpen(true);
      setEnrollmentStep(isBiometricSupported ? "check-support" : "set-pin");
      setPinValue("");
      setConfirmPinValue("");
      setEnrollmentError(null);
    }
  };

  const handleUpdatePIN = () => {
    setIsEnrollmentModalOpen(true);
    setEnrollmentStep("set-pin");
    setPinValue("");
    setConfirmPinValue("");
    setEnrollmentError(null);
  };

  const triggerBiometricEnrollment = async () => {
    setEnrollmentError(null);
    try {
      if (!wallet.address) {
        setEnrollmentError("Connect a wallet before enabling biometric unlock.");
        return;
      }
      const privacyConsent = await getPrivacyConsent(wallet.address);
      if (!privacyConsent.biometric_processing_consent) {
        setEnrollmentError("Biometric processing consent is required. Enable it in Privacy settings first.");
        return;
      }
      if (
        typeof window !== "undefined" &&
        window.PublicKeyCredential &&
        navigator.credentials?.create
      ) {
        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        const options = {
          publicKey: {
            challenge,
            rp: { name: "Fluxora" },
            user: {
              id: new Uint8Array([1, 2, 3, 4]),
              name: "recipient@fluxora.xyz",
              displayName: "Recipient",
            },
            pubKeyCredParams: [{ type: "public-key", alg: -7 }],
            authenticatorSelection: {
              authenticatorAttachment: "platform",
              userVerification: "required",
            },
            timeout: 60000,
          },
        } as CredentialCreationOptions;
        await navigator.credentials.create(options);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      setIsBiometricEnrolled(true);
      setEnrollmentStep("set-pin");
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to register biometrics.";
      setEnrollmentError(message);
    }
  };

  const triggerBiometricVerification = async () => {
    setVerifyState("prompt-active");
    setVerifyError(null);
    try {
      if (
        typeof window !== "undefined" &&
        window.PublicKeyCredential &&
        navigator.credentials?.get
      ) {
        const challenge = new Uint8Array(32);
        window.crypto.getRandomValues(challenge);
        const options = {
          publicKey: {
            challenge,
            timeout: 60000,
            userVerification: "required" as const,
          },
        } as CredentialRequestOptions;
        await navigator.credentials.get(options);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      handleVerificationSuccess();
    } catch (err: unknown) {
      const error = err as { name?: string; message?: string };
      if (error.name === "NotAllowedError" || error.name === "AbortError") {
        setVerifyState("prompt-cancelled");
      } else {
        setVerifyState("prompt-failed");
        setVerifyError(error.message || "Biometric verification failed.");
      }
    }
  };

  const handleVerificationSuccess = () => {
    setVerifyState("prompt-succeeded");
    setTimeout(() => {
      setIsVerifyModalOpen(false);
      if (verifyActionType === "withdraw") {
        executeOnChainWithdraw();
      } else {
        setIsSecurityGateEnabled(false);
        addToast("Local security gate disabled.", "success");
      }
    }, 1000);
  };

  useEffect(() => {
    if (isVerifyModalOpen && verifyState === "prompt-active") {
      triggerBiometricVerification();
    }
  }, [isVerifyModalOpen, verifyState]);

  const handleEnrollPinKeyPress = (key: string) => {
    setEnrollmentError(null);
    const activePin = enrollmentStep === "set-pin" ? pinValue : confirmPinValue;
    const setActivePin =
      enrollmentStep === "set-pin" ? setPinValue : setConfirmPinValue;

    if (key === "backspace") {
      setActivePin(activePin.slice(0, -1));
      return;
    }

    if (key === "clear") {
      setActivePin("");
      return;
    }

    if (activePin.length < 4) {
      const nextPin = activePin + key;
      setActivePin(nextPin);

      if (nextPin.length === 4) {
        if (enrollmentStep === "set-pin") {
          setTimeout(() => {
            setEnrollmentStep("confirm-pin");
          }, 300);
        } else {
          if (nextPin === pinValue) {
            setBackupPin(pinValue);
            setIsSecurityGateEnabled(true);
            setTimeout(() => {
              setEnrollmentStep("success");
            }, 300);
          } else {
            setEnrollmentError("PINs do not match. Please try again.");
            setConfirmPinValue("");
          }
        }
      }
    }
  };

  const handleVerifyPinKeyPress = (key: string) => {
    setVerifyError(null);
    if (key === "backspace") {
      setVerifyPinValue(verifyPinValue.slice(0, -1));
      return;
    }

    if (key === "clear") {
      setVerifyPinValue("");
      return;
    }

    if (verifyPinValue.length < 4) {
      const nextPin = verifyPinValue + key;
      setVerifyPinValue(nextPin);

      if (nextPin.length === 4) {
        if (nextPin === backupPin) {
          handleVerificationSuccess();
        } else {
          setVerifyError("Incorrect PIN. Please try again.");
          setVerifyPinValue("");
        }
      }
    }
  };

  // ── Command-palette integration ───────────────────────────────────────────
  // When the palette fires `fluxora:open-withdraw`, scroll to and focus the
  // withdraw button so the user can confirm and sign without extra clicks.
  useEffect(() => {
    function handlePaletteWithdraw() {
      withdrawButtonRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      withdrawButtonRef.current?.focus();
    }
    window.addEventListener("fluxora:open-withdraw", handlePaletteWithdraw);
    return () => {
      window.removeEventListener("fluxora:open-withdraw", handlePaletteWithdraw);
    };
  }, []);

  const withdrawButtonRef = useRef<HTMLButtonElement>(null);

  const handleWithdraw = async () => {
    if (disabled) return;
    setErrorMsg(null);

    if (isSecurityGateEnabled) {
      beginVerification("withdraw");
    } else {
      void executeOnChainWithdraw();
    }
  };

  async function executeOnChainWithdraw() {
    if (!isOnline) return;
    setTxState("signing");
    const recipientAddr = wallet.address!;
    const amountStr = getWithdrawAmount(balance);
    const streamId = selectedWithdrawStream?.id;

    if (!isValidWithdrawStreamId(streamId) || !amountStr) {
      const message = !streamId
        ? "No valid stream is available for withdrawal."
        : "Withdrawal amount must be greater than zero.";
      setTxState("error");
      setErrorMsg(message);
      addToast(message, "error");
      return;
    }

    try {
      setTxState("submitting");
      const txRes = await withdraw(recipientAddr, streamId, amountStr);
      setTxState("confirmed");
      const newReceipt: ReceiptData = {
        streamId: streamId || "1",
  const executeOnChainWithdraw = async () => {
    if (disabled || withdrawalInFlight.current) return;
    const amount = getWithdrawAmount(selectedWithdrawStream?.withdrawableAmountRaw);
    if (!amount || !selectedWithdrawStream || !wallet.address) return;
    if (config.demoMode) {
      setReceiptData({
        streamId: selectedWithdrawStream.id,
        type: "Withdrawal",
        sender: "Demo Treasury",
        recipient: wallet.address,
        amount: formatReceiptAmount(amount, USDC_DECIMALS, "USDC"),
        timestamp: new Date().toISOString(),
        txHash: null,
        status: "confirmed",
        network: "Demo",
      });
      setShowReceiptModal(true);
      setTxState("confirmed");
      addToast("Demo withdrawal simulated. No transaction was submitted.", "success");
      return;
    }
    withdrawalInFlight.current = true;
    setTxState("submitting");
    try {
      await withdrawalSubmission.submit();
    } catch (err: unknown) {
      let message = t("txError.unknown");
      if (typeof TransactionError === "function" && err instanceof TransactionError) {
        message = t(getTransactionErrorKey(err), err.params);
      } else {
        logger.error("Withdrawal failed", err);
      }
      setTxState("error");
      setErrorMsg(message);
      addToast(t("txError.withdrawal.failed", { message }), "error", {
        timeout: 0,
        persist: { kind: "transaction-failed" },
      });
      withdrawalInFlight.current = false;
      const message = err instanceof Error ? err.message : "Withdrawal failed.";
      setTxState("error");
      setErrorMsg(message);
      addToast(message, "error", { timeout: 0, persist: { kind: "transaction-failed" } });
    }
  };

  const getButtonText = () => {
    switch (txState) {
      case "signing":
        return "Signing in Freighter...";
      case "submitting":
        return "Submitting to RPC...";
      case "confirmed":
        return "Withdrawn successfully!";
      case "error":
        return "Withdrawal Failed - Retry";
      default:
        return selectedWithdrawStream
          ? `Withdraw ${formatReceiptAmount(getWithdrawAmount(selectedWithdrawStream.withdrawableAmountRaw)!, USDC_DECIMALS, "USDC")}`
          : "No stream available for withdrawal";
    }
  };

  const renderPinKeypad = (
    ariaLabel: string,
    onKey: (key: string) => void | Promise<void>,
  ) => (
    <div className="pin-keypad" role="group" aria-label={ariaLabel}>
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
        <button
          key={n}
          type="button"
          className="pin-key"
          onClick={() => void onKey(String(n))}
        >
          {n}
        </button>
      ))}
      <button
        type="button"
        className="pin-key pin-key--util"
        onClick={() => void onKey("clear")}
        aria-label={t("recipient.security.clearPin")}
      >
        {t("recipient.security.clearPin")}
      </button>
      <button
        type="button"
        className="pin-key"
        onClick={() => void onKey("0")}
      >
        0
      </button>
      <button
        type="button"
        className="pin-key pin-key--util"
        onClick={() => void onKey("backspace")}
        aria-label={t("recipient.security.backspace")}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 4H8l-7 8 7 8h13a2 2 0 002-2V6a2 2 0 00-2-2z" />
          <line x1="18" y1="9" x2="12" y2="15" />
          <line x1="12" y1="9" x2="18" y2="15" />
        </svg>
      </button>
    </div>
  );
          {t("recipient.heading")}
        </h1>
        <p style={{ color: "var(--muted)", marginBottom: "2rem" }}>
          {t("recipient.description")}
        </p>
        <RecipientEmptyState
          walletConnected={walletConnected}
          loading={effectiveEmptyStateLoading}
          error={walletConnected ? streamsError : null}
          errorRequestId={walletConnected ? streamsErrorRequestId : null}
          onRetry={walletConnected ? handlePageRefetch : undefined}
          onPrimaryAction={
            walletConnected ? undefined : () => setIsConnectModalOpen(true)
          }
          ctaDisabled={isRetryingDisabled}
          retryButtonRef={pageRetryButtonRef}
        />

        {/* ── Local Security Gate (shown even without streams) ── */}
        {walletConnected && (
          <section
            className="security-gate-section"
            aria-labelledby="security-gate-title"
          >
            <div className="security-gate-card">
              <div className="security-gate-card__header">
                <div className="security-gate-icon-container">
                  <Shield className="security-gate-icon" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="security-gate-title">{t("recipient.security.title")}</h2>
                  <p className="security-gate-description">
                    {t("recipient.security.description")}
                  </p>
                </div>
              </div>
              <div className="security-gate-card__actions">
                <div className="security-gate-status">
                  <span className="security-status-label">{t("recipient.security.status")}</span>
                  <span
                    className={`security-status-badge ${isSecurityGateEnabled ? "security-status-badge--active" : "security-status-badge--inactive"}`}
                    aria-live="polite"
                    role="status"
                    aria-label={t("recipient.security.statusAria", { status: isSecurityGateEnabled ? t("recipient.security.active") : t("recipient.security.disabled") })}
                  >
                    {isSecurityGateEnabled ? t("recipient.security.active") : t("recipient.security.disabled")}
                  </span>
                </div>
                <button
                  type="button"
                  className={`streams-primary-button security-gate-toggle-btn ${isSecurityGateEnabled ? "danger" : ""}`}
                  onClick={handleToggleSecurityGate}
                >
                  {isSecurityGateEnabled ? t("recipient.security.disable") : t("recipient.security.enable")}
                </button>
                {isSecurityGateEnabled && (
                  <button
                    type="button"
                    className="security-gate-pin-btn"
                    onClick={handleUpdatePIN}
                    aria-label={t("recipient.security.updatePinAria")}
                  >
                    <Key size={14} aria-hidden="true" /> {t("recipient.security.updatePin")}
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {/* ── Connect-wallet dialog (#1732): the not-connected empty state's
             "Connect wallet" CTA opens this so the visitor can act on the
             offer, instead of being shown a dead button. ── */}
        {!walletConnected && (
          <ConnectWalletModal
            isOpen={isConnectModalOpen}
            onClose={() => setIsConnectModalOpen(false)}
          />
        )}
      </main>
    );
  }

  const securityGateCard = (
    <section
      className="security-gate-section"
      aria-labelledby="security-gate-title"
    >
      <div className="security-gate-card">
        <div className="security-gate-card__header">
          <div className="security-gate-icon-container">
            <Shield className="security-gate-icon" aria-hidden="true" />
          </div>
          <div>
            <h2 id="security-gate-title">{t("recipient.security.title")}</h2>
            <p className="security-gate-description">
              {t("recipient.security.description")}
            </p>
          </div>
        </div>
        <div className="security-gate-card__actions">
          <div className="security-gate-status">
            <span className="security-status-label">
              {t("recipient.security.status")}
            </span>
            <span
              className={`security-status-badge ${isSecurityGateEnabled ? "security-status-badge--active" : "security-status-badge--inactive"}`}
              aria-live="polite"
              role="status"
              aria-label={t("recipient.security.statusAria", {
                status: isSecurityGateEnabled
                  ? t("recipient.security.active")
                  : t("recipient.security.disabled"),
              })}
            >
              {isSecurityGateEnabled
                ? t("recipient.security.active")
                : t("recipient.security.disabled")}
            </span>
          </div>
          <button
            type="button"
            className={`streams-primary-button security-gate-toggle-btn ${isSecurityGateEnabled ? "danger" : ""}`}
            onClick={handleToggleSecurityGate}
            ref={withdrawButtonRef}
            disabled={disabled}
            className={`streams-primary-button ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
            onClick={handleWithdraw}
          >
            {isSecurityGateEnabled
              ? t("recipient.security.disable")
              : t("recipient.security.enable")}
          </button>
          {isSecurityGateEnabled && (
            <button
              type="button"
              className="security-gate-pin-btn"
              onClick={handleUpdatePIN}
              aria-label={t("recipient.security.updatePinAria")}
            >
              <Key size={14} aria-hidden="true" />{" "}
              {t("recipient.security.updatePin")}
            </button>
          )}
        </div>
      </div>
    </section>
  );

  const securityGateModals = (
    <>
      {/* ── Enrollment Modal ── */}
      {isEnrollmentModalOpen && (
        <div
          className="security-modal-overlay"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeEnrollment();
          }}
        >
          <div
            className="security-modal"
            ref={enrollmentModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="enrollment-modal-title"
          >
            <button
              type="button"
              className="security-modal__close-btn"
              onClick={closeEnrollment}
              aria-label={t("recipient.security.enrollment.closeAria")}
            >
              <X size={18} />
            </button>

            <div className="security-modal__header">
              <span className="security-modal__badge">
                {enrollmentStep === "success"
                  ? t("recipient.security.enrollment.badgeComplete")
                  : t("recipient.security.enrollment.badgeSetup")}
              </span>
              <h2 id="enrollment-modal-title">
                {enrollmentStep === "check-support" &&
                  t("recipient.security.enrollment.titleCheckSupport")}
                {enrollmentStep === "set-pin" &&
                  t("recipient.security.enrollment.titleSetPin")}
                {enrollmentStep === "confirm-pin" &&
                  t("recipient.security.enrollment.titleConfirmPin")}
                {enrollmentStep === "success" &&
                  t("recipient.security.enrollment.titleSuccess")}
      {/* ── Printable Monthly Summary ── */}
      <p role="status">
        {selectedWithdrawStream
          ? `Withdrawal from stream ${selectedWithdrawStream.id}.`
          : "No eligible stream: withdrawals require an on-chain stream ID and an exact positive amount."}
      </p>
      {hasLiveStreams && <RecipientMonthlySummary streams={liveStreams} />}

      <section
        className="recipient-alerts-panel"
        aria-labelledby="stream-alerts-title"
      >
        <div>
          <p className="recipient-alerts-eyebrow">{t("recipient.alerts.eyebrow")}</p>
          <h2 id="stream-alerts-title">{t("recipient.alerts.title")}</h2>
          <p>
            Get a browser notification when a cliff passes, a stream is fully
            accrued, or a new stream arrives.
          </p>
        </div>
        {alertsEnabled && notificationPermission === "granted" ? (
          <button
            type="button"
            className="recipient-alerts-toggle"
            onClick={() => setStoredAlertsEnabled(false)}
            aria-pressed="true"
          >
            Alerts on · Turn off
          </button>
        ) : (
          <button
            type="button"
            className="recipient-alerts-toggle"
            onClick={openNotificationPriming}
          >
            Notify me
          </button>
        )}
        {notificationState === "permission-denied-recovery-hint" && (
          <p className="recipient-alerts-recovery" role="status">
            Permission is blocked by your browser. Allow notifications for
            Fluxora in site settings, then choose Notify me again.
          </p>
        )}
      </section>

      {isPrimingNotifications && (
        <div
          className="recipient-alerts-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setIsPrimingNotifications(false);
          }}
        >
          <section
            className="recipient-alerts-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notification-priming-title"
            aria-describedby="notification-priming-description"
          >
            <p className="recipient-alerts-eyebrow">
              Before browser permission
            </p>
            <h2 id="notification-priming-title">
              Keep stream milestones in view
            </h2>
            <p id="notification-priming-description">
              Fluxora will notify you only when one of these happens:
            </p>
            <ul>
              <li>A stream cliff passes</li>
              <li>A stream becomes fully accrued</li>
              <li>You receive a new stream</li>
            </ul>
            <div
              className="recipient-alerts-preview"
              aria-label="Example notification"
            >
              <img
                src={notificationPreview.icon}
                alt=""
                width="24"
                height="24"
              />
              <span>
                <strong>{notificationPreview.title}</strong>
                <small>{notificationPreview.body}</small>
              </span>
            </div>
            <p className="recipient-alerts-note">
              You can turn Fluxora alerts off here later. Browser permission can
              be changed in your site settings.
            </p>
            <div className="recipient-alerts-actions">
              <button
                type="button"
                className="recipient-alerts-secondary"
                onClick={() => setIsPrimingNotifications(false)}
              >
                Not now
              </button>
              <button
                type="button"
                className="recipient-alerts-primary"
                onClick={() => void enableNotifications()}
              >
                Allow stream alerts
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ── Local Security Gate Settings ── */}
      <section
        className="security-gate-section"
        aria-labelledby="security-gate-title"
      >
        <div className="security-gate-card">
          <div className="security-gate-card__header">
            <div className="security-gate-icon-container">
              <Shield className="security-gate-icon" aria-hidden="true" />
            </div>
            <div>
              <h2 id="security-gate-title">Local Security Gate</h2>
              <p className="security-gate-description">
                Add an optional biometric or PIN confirmation step before each
                withdrawal. This is a local UX gate only and does not replace
                your wallet's cryptographic signing prompt.
              </p>
            </div>
          </div>
          <div className="security-gate-card__actions">
            <div className="security-gate-status">
              <span className="security-status-label">Status:</span>
              <span
                className={`security-status-badge ${isSecurityGateEnabled ? "security-status-badge--active" : "security-status-badge--inactive"}`}
                aria-live="polite"
                role="status"
                aria-label={`Local Security Gate status: ${isSecurityGateEnabled ? "Active" : "Disabled"}`}
              >
                {isSecurityGateEnabled ? "Active" : "Disabled"}
              </span>
            </div>
            <button
              type="button"
              className={`streams-primary-button security-gate-toggle-btn ${isSecurityGateEnabled ? "danger" : ""}`}
              onClick={handleToggleSecurityGate}
            >
              {isSecurityGateEnabled ? "Disable" : "Enable"}
            </button>
            {isSecurityGateEnabled && (
              <button
                type="button"
                className="security-gate-pin-btn"
                onClick={handleUpdatePIN}
                aria-label="Update backup PIN"
              >
                <Key size={14} aria-hidden="true" /> Update PIN
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ── Enrollment Modal ── */}
      {isEnrollmentModalOpen && (
        <div
          className="security-modal-overlay"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsEnrollmentModalOpen(false);
          }}
        >
          <div
            className="security-modal"
            ref={enrollmentModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="enrollment-modal-title"
          >
            <button
              type="button"
              className="security-modal__close-btn"
              onClick={() => setIsEnrollmentModalOpen(false)}
              aria-label="Close enrollment dialog"
            >
              <X size={18} />
            </button>

            <div className="security-modal__header">
              <span className="security-modal__badge">
                {enrollmentStep === "success" ? "Complete" : "Setup"}
              </span>
              <h2 id="enrollment-modal-title">
                {enrollmentStep === "check-support" && "Setup Security Gate"}
                {enrollmentStep === "set-pin" && "Set Security PIN"}
                {enrollmentStep === "confirm-pin" && "Confirm Security PIN"}
                {enrollmentStep === "success" && "Setup Complete!"}
              </h2>
            </div>

            <div className="security-modal__body">
              {enrollmentStep === "check-support" && (
                <>
                  <div className="security-visual-container">
                    <Fingerprint
                      className="security-visual-icon security-visual-icon--pulse"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {t(
                      "recipient.security.enrollment.descriptionCheckSupport",
                    )}
                  </p>
                  {enrollmentError && (
                    <div className="security-modal__error" role="alert">
                      {t(enrollmentError as TranslationKey)}
                    </div>
                  )}
                  <div className="security-modal__actions">
                    <button
                      type="button"
                      className="streams-primary-button"
                      onClick={() => void triggerBiometricEnrollment()}
                    >
                      <Fingerprint size={16} aria-hidden="true" />{" "}
                      {t(
                        "recipient.security.enrollment.registerBiometrics",
                      )}
                    </button>
                    <button
                      type="button"
                      className="streams-secondary-button"
                      onClick={continueToPinSetup}
                    >
                      {t("recipient.security.enrollment.skipPinOnly")}
                    </button>
                  </div>
                </>
              )}

              {enrollmentStep === "set-pin" && (
                <>
                  <div className="security-visual-container">
                    <Lock
                      className="security-visual-icon"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {t("recipient.security.enrollment.descriptionSetPin")}
                  </p>
                  {enrollmentError && (
                    <div className="security-modal__error" role="alert">
                      {t(enrollmentError as TranslationKey)}
                    </div>
                  )}
                  <div
                    className="pin-display-dots"
                    aria-label={t("recipient.security.pinEntryAria", {
                      count: pinValue.length,
                    })}
                  >
                    {[0, 1, 2, 3].map((i) => (
                      <span
                        key={i}
                        className={`pin-dot ${i < pinValue.length ? "pin-dot--filled" : ""}`}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  {renderPinKeypad(
                    t("recipient.security.pinKeypadAria"),
                    handleEnrollPinKeyPress,
                  )}
                </>
              )}

              {enrollmentStep === "confirm-pin" && (
                <>
                  <div className="security-visual-container">
                    <Key className="security-visual-icon" aria-hidden="true" />
                  </div>
                  <p className="security-modal__text">
                    {t(
                      "recipient.security.enrollment.descriptionConfirmPin",
                    )}
                  </p>
                  {enrollmentError && (
                    <div className="security-modal__error" role="alert">
                      {t(enrollmentError as TranslationKey)}
                    </div>
                  )}
                  <div
                    className="pin-display-dots"
                    aria-label={t("recipient.security.pinConfirmAria", {
                      count: confirmPinValue.length,
                    })}
                  >
                    {[0, 1, 2, 3].map((i) => (
                      <span
                        key={i}
                        className={`pin-dot ${i < confirmPinValue.length ? "pin-dot--filled" : ""}`}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  {renderPinKeypad(
                    t("recipient.security.pinConfirmKeypadAria"),
                    handleEnrollPinKeyPress,
                  )}
                </>
              )}

              {enrollmentStep === "success" && (
                <>
                  <div className="security-visual-container">
                    <CheckCircle2
                      className="security-visual-icon security-visual-icon--success"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {t(
                      "recipient.security.enrollment.descriptionSuccess",
                    )}
                  </p>
                  <div className="security-modal__actions">
                    <button
                      type="button"
                      className="streams-primary-button"
                      onClick={closeEnrollment}
                    >
                      {t("recipient.security.enrollment.done")}
                    </button>
                  </div>
                </>
              )}
            </div>

            <p className="security-modal__disclaimer">
              {t("recipient.security.disclaimer")}
            </p>
          </div>
        </div>
      )}

      {/* ── Verification Modal ── */}
      {isVerifyModalOpen && (
        <div
          className="security-modal-overlay"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              closeVerification();
              if (txState === "signing") setTxState("idle");
            }
          }}
        >
          <div
            className="security-modal"
            ref={verifyModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="verify-modal-title"
          >
            <button
              type="button"
              className="security-modal__close-btn"
              onClick={() => {
                closeVerification();
                if (txState === "signing") setTxState("idle");
              }}
              aria-label={t("recipient.security.verify.closeAria")}
            >
              <X size={18} />
            </button>

            <div className="security-modal__header">
              <span className="security-modal__badge">
                {t("recipient.security.verify.badge")}
              </span>
              <h2 id="verify-modal-title">
                {verifyState === "prompt-active" &&
                  (verifyActionType === "disable_gate"
                    ? t("recipient.security.verify.titleDisable")
                    : t("recipient.security.verify.titleWithdraw"))}
                {verifyState === "prompt-succeeded" &&
                  t("recipient.security.verify.titleSucceeded")}
                {verifyState === "prompt-failed" &&
                  t("recipient.security.verify.titleFailed")}
                {verifyState === "prompt-cancelled" &&
                  t("recipient.security.verify.titleCancelled")}
                {verifyState === "unsupported-device-fallback" &&
                  t("recipient.security.verify.titleFallback")}
              </h2>
            </div>

            <div className="security-modal__body">
              {verifyState === "prompt-active" && (
                <>
                  <div className="security-visual-container">
                    <Fingerprint
                      className="security-visual-icon security-visual-icon--pulse"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {t("recipient.security.verify.promptText")}
                  </p>
                  <div className="security-modal__actions">
                    <button
                      type="button"
                      className="streams-secondary-button"
                      onClick={switchToPinFallback}
                    >
                      {t("recipient.security.verify.useBackupPin")}
                    </button>
                  </div>
                </>
              )}

              {verifyState === "prompt-succeeded" && (
                <>
                  <div className="security-visual-container">
                    <CheckCircle2
                      className="security-visual-icon security-visual-icon--success"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {verifyActionType === "disable_gate"
                      ? t(
                          "recipient.security.verify.succeededDisableText",
                        )
                      : t("recipient.security.verify.succeededText")}
                  </p>
                </>
              )}

              {verifyState === "prompt-failed" && (
                <>
                  <div className="security-visual-container">
                    <XCircle
                      className="security-visual-icon security-visual-icon--error"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {t("recipient.security.verify.failedText")}
                  </p>
                  {verifyError && (
                    <div className="security-modal__error" role="alert">
                      {t(verifyError as TranslationKey)}
                    </div>
                  )}
                  <div className="security-modal__actions">
                    <button
                      type="button"
                      className="streams-primary-button"
                      onClick={triggerBiometricVerification}
                    >
                      <Fingerprint size={16} aria-hidden="true" />{" "}
                      {t("recipient.security.verify.tryAgain")}
                    </button>
                    <button
                      type="button"
                      className="streams-secondary-button"
                      onClick={switchToPinFallback}
                    >
                      {t("recipient.security.verify.useBackupPin")}
                    </button>
                  </div>
                </>
              )}

              {verifyState === "prompt-cancelled" && (
                <>
                  <div className="security-visual-container">
                    <AlertCircle
                      className="security-visual-icon security-visual-icon--warning"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {t("recipient.security.verify.cancelledText")}
                  </p>
                  <div className="security-modal__actions">
                    <button
                      type="button"
                      className="streams-primary-button"
                      onClick={triggerBiometricVerification}
                    >
                      <Fingerprint size={16} aria-hidden="true" />{" "}
                      {t("recipient.security.verify.tryAgain")}
                    </button>
                    <button
                      type="button"
                      className="streams-secondary-button"
                      onClick={switchToPinFallback}
                    >
                      {t("recipient.security.verify.useBackupPin")}
                    </button>
                  </div>
                </>
              )}

              {verifyState === "unsupported-device-fallback" && (
                <>
                  <div className="security-visual-container">
                    <Lock
                      className="security-visual-icon"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="security-modal__text">
                    {t("recipient.security.verify.pinPromptText")}
                  </p>
                  {verifyError && (
                    <div className="security-modal__error" role="alert">
                      {t(verifyError as TranslationKey)}
                    </div>
                  )}
                  <div
                    className="pin-display-dots"
                    aria-label={t("recipient.security.pinEntryAria", {
                      count: verifyPinValue.length,
                    })}
                  >
                    {[0, 1, 2, 3].map((i) => (
                      <span
                        key={i}
                        className={`pin-dot ${i < verifyPinValue.length ? "pin-dot--filled" : ""}`}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  {renderPinKeypad(
                    t("recipient.security.backupPinKeypadAria"),
                    handleVerifyPinKeyPress,
                  )}
                  {isBiometricSupported && isBiometricEnrolled && (
                    <button
                      type="button"
                      className="streams-secondary-button"
                      onClick={triggerBiometricVerification}
                    >
                      <Fingerprint size={16} aria-hidden="true" />{" "}
                      {t(
                        "recipient.security.verify.useBiometricsInstead",
                      )}
                    </button>
                  )}
                </>
              )}
            </div>

            <p className="security-modal__disclaimer">
              {t("recipient.security.disclaimerVerify")}
            </p>
          </div>
        </div>
      )}
    </>
  );

  if (pageLoading || isRetryExhausted) {
    return (
      <RecipientLoading retryCount={retryCount} onRetry={handlePageRefetch} />
    );
  }

  // Show empty-state path when:
  //   - wallet is disconnected, OR
  //   - no active streams for the connected wallet (including service errors,
  //     where we must not silently fall through to demo-balance values)
  const serviceError = walletConnected ? streamsError : null;
  if (!walletConnected || !hasStreams || serviceError) {
    return (
      <main aria-labelledby="recipient-page-title">
        <MetaTags title={t("recipient.pageTitle")} />
        <h1
          id="recipient-page-title"
          style={{ marginTop: 0, fontSize: "2rem", fontWeight: 700 }}
        >
          {t("recipient.heading")}
        </h1>
        <p style={{ color: "var(--muted)", marginBottom: "2rem" }}>
          {t("recipient.description")}
        </p>
        <RecipientEmptyState
          walletConnected={walletConnected}
          loading={effectiveEmptyStateLoading}
          error={walletConnected ? streamsError : null}
          onRetry={walletConnected ? handlePageRefetch : undefined}
          onPrimaryAction={
            walletConnected ? undefined : () => setIsConnectModalOpen(true)
          }
          ctaDisabled={isRetryingDisabled}
          retryButtonRef={pageRetryButtonRef}
        />

        {walletConnected && securityGateCard}
        {securityGateModals}

        {/* ── Connect-wallet dialog (#1732): the not-connected empty state's
             "Connect wallet" CTA opens this so the visitor can act on the
             offer, instead of being shown a dead button. ── */}
        {!walletConnected && (
          <ConnectWalletModal
            isOpen={isConnectModalOpen}
            onClose={() => setIsConnectModalOpen(false)}
          />
        )}
      </main>
    );
  }

  return (
    <main className="streams-page">
      <MetaTags title={t("recipient.pageTitle")} />
      {/* ── Page Header (Hero) ── */}
      <section className="streams-hero">
        <div className="streams-hero__copy">
          <p className="streams-eyebrow">{t("recipient.hero.eyebrow")}</p>
          <h1>{t("recipient.heading")}</h1>
          <p className="streams-subtitle">
            {t("recipient.hero.description")}
          </p>
          {(errorMsg || networkMismatch) && (
            <p
              className="validation-message validation-message--error"
              style={{ color: "var(--color-danger)", marginTop: "1rem" }}
              role="alert"
            >
              {networkMismatch
                ? `Wrong network: Freighter is connected to ${wallet.network?.toUpperCase()}, but Fluxora is configured for ${wallet.expectedNetworkLabel}.`
                : errorMsg}
            </p>
          )}
        </div>
        <div className="streams-hero__actions">
          <button
            disabled={disabled}
            className={`streams-primary-button ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
            onClick={handleWithdraw}
          >
            {getButtonText()}
          </button>
        </div>
      </section>

      {/* ── Zero-accrual banner (streams live, balance = 0) ── */}
      {isZeroAccrual && (
        <div style={{ marginBottom: "2rem" }}>
          <ZeroAccrualBanner
            reason="cliff"
            onAction={() => {
              /* Navigate to streams page for cliff details */
              window.location.href = "/app/streams";
            }}
            actionLabel="View stream details"
          />
        </div>
      )}

      {/* ── Overview Metrics ── */}
      <section className="streams-summary-grid" aria-label={t("recipient.metrics.aria")}>
        <div className="streams-summary-card">
          <span>{t("recipient.metrics.active")}</span>
          <strong>{activeStreams}</strong>
          <p>{t("recipient.metrics.activeDescription")}</p>
        </div>
        <div className="streams-summary-card">
          <span>{t("recipient.metrics.accrued")}</span>
          <strong>{formatAssetAmount(totalAccrued, "USDC")}</strong>
          <p>{t("recipient.metrics.accruedDescription")}</p>
        </div>
        <div className="streams-summary-card">
          <span>{t("recipient.metrics.withdrawn")}</span>
          <strong>{formatAssetAmount(totalWithdrawn, "USDC")}</strong>
          <p>{t("recipient.metrics.withdrawnDescription")}</p>
        </div>
        <div className="streams-summary-card">
          <span>{t("recipient.metrics.withdrawable")}</span>
          <strong style={{ color: "var(--accent)" }}>
            {formatAssetAmount(balance, "USDC")}
          </strong>
          <p>{t("recipient.metrics.withdrawableDescription")}</p>
        </div>
      </section>

      {/* ── Printable Monthly Summary ── */}
      {hasLiveStreams && <RecipientMonthlySummary streams={liveStreams} />}

      <section
        className="recipient-alerts-panel"
        aria-labelledby="stream-alerts-title"
      >
        <div>
          <p className="recipient-alerts-eyebrow">{t("recipient.alerts.eyebrow")}</p>
          <h2 id="stream-alerts-title">{t("recipient.alerts.title")}</h2>
          <p>
            Get a browser notification when a cliff passes, a stream is fully
            accrued, or a new stream arrives.
          </p>
        </div>
        {alertsEnabled && notificationPermission === "granted" ? (
          <button
            type="button"
            className="recipient-alerts-toggle"
            onClick={() => setStoredAlertsEnabled(false)}
            aria-pressed="true"
          >
            Alerts on · Turn off
          </button>
        ) : (
          <button
            type="button"
            className="recipient-alerts-toggle"
            onClick={openNotificationPriming}
          >
            Notify me
          </button>
        )}
        {notificationState === "permission-denied-recovery-hint" && (
          <p className="recipient-alerts-recovery" role="status">
            Permission is blocked by your browser. Allow notifications for
            Fluxora in site settings, then choose Notify me again.
          </p>
        )}
      </section>

      {isPrimingNotifications && (
        <div
          className="recipient-alerts-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setIsPrimingNotifications(false);
          }}
        >
          <section
            className="recipient-alerts-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notification-priming-title"
            aria-describedby="notification-priming-description"
          >
            <p className="recipient-alerts-eyebrow">
              Before browser permission
            </p>
            <h2 id="notification-priming-title">
              Keep stream milestones in view
            </h2>
            <p id="notification-priming-description">
              Fluxora will notify you only when one of these happens:
            </p>
            <ul>
              <li>A stream cliff passes</li>
              <li>A stream becomes fully accrued</li>
              <li>You receive a new stream</li>
            </ul>
            <div
              className="recipient-alerts-preview"
              aria-label="Example notification"
            >
              <img
                src={notificationPreview.icon}
                alt=""
                width="24"
                height="24"
              />
              <span>
                <strong>{notificationPreview.title}</strong>
                <small>{notificationPreview.body}</small>
              </span>
            </div>
            <p className="recipient-alerts-note">
              You can turn Fluxora alerts off here later. Browser permission can
              be changed in your site settings.
            </p>
            <div className="recipient-alerts-actions">
              <button
                type="button"
                className="recipient-alerts-secondary"
                onClick={() => setIsPrimingNotifications(false)}
              >
                Not now
              </button>
              <button
                type="button"
                className="recipient-alerts-primary"
                onClick={() => void enableNotifications()}
              >
                Allow stream alerts
              </button>
            </div>
          </section>
        </div>
      )}

      {securityGateCard}

      {securityGateModals}

      {/* ── Streams List ── */}
      <section className="streams-list-shell">
        <div className="streams-list-head">
          <div>
            <h2>Incoming streams</h2>
            <p className="streams-subtitle">
              Review and manage each individual stream currently committing
              funds to you.
            </p>
          </div>
        </div>
        <div className="mt-6">
          <RecipientStreams
            recipientId={wallet.address ?? undefined}
            streams={incomingStreams}
            isLoading={pageLoading}
            error={streamsError}
            onRetry={handlePageRefetch}
          />
        </div>
      </section>

      {/* ── Withdrawal Receipt Dialog Modal ── */}
      {showReceiptModal && receiptData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="withdrawal-receipt-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
        >
          <div className="w-full max-w-xl bg-[var(--surface-base)] border border-[var(--border-strong)] rounded-2xl p-6 shadow-2xl space-y-4 text-left max-h-[90vh] overflow-y-auto relative">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={20} className="text-emerald-400" />
                <h2
                  id="withdrawal-receipt-title"
                  className="text-base font-bold text-[var(--text-vivid)]"
                >
                  Withdrawal Confirmed
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowReceiptModal(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-vivid)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                aria-label="Close withdrawal receipt modal"
              >
                <X size={18} />
              </button>
            </div>

            <TransactionReceiptPreview data={receiptData} />

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowReceiptModal(false)}
                className="px-4 py-2 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] border border-[var(--border-neutral)] text-[var(--text-vivid)] text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
