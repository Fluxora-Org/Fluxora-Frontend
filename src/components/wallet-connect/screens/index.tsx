import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Cpu,
  Download,
  Lock,
  Loader2,
  PowerOff,
  RefreshCw,
  Smartphone,
  Timer,
} from "lucide-react";
import type { I18nContextType } from "../../../i18n";
import type { WalletMachineEvent } from "../useWalletStateMachine";
import styles from "../../ConnectWalletModal.module.css";
import WalletIcon from "../../WalletIcon";

export type WalletConnectDisplayState =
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
  | "mobile-unsupported";

export type ScreenTranslator = I18nContextType["t"];

export interface ScreenActions {
  t: ScreenTranslator;
  send: (event: WalletMachineEvent) => void;
  onBack: () => void;
  onRetry: () => void;
  onDownloadFreighter?: () => void;
  showStateSwitcher: boolean;
  expectedNetworkLabel: string;
  actualNetworkLabel: string | null;
  onSimulateConnection: () => void;
  onMobileConnect: () => void;
}

interface WalletOption {
  id: string;
  name: string;
  description: string;
  iconSrc?: string;
  icon?: string;
  action: () => void;
  disabled?: boolean;
}

export interface WalletListScreenProps {
  t: ScreenTranslator;
  walletOptions: WalletOption[];
  hoveredOptionId: string | null;
  focusedOptionId: string | null;
  connectingId: string | null;
  isConnecting: boolean;
  onHover: (id: string | null) => void;
  onFocus: (id: string | null) => void;
}

export function WalletListScreen({
  t,
  walletOptions,
  hoveredOptionId,
  focusedOptionId,
  connectingId,
  isConnecting,
  onHover,
  onFocus,
}: WalletListScreenProps) {
  return (
    <>
      <div className={styles.header}>
        <span className={styles.badge} id="badge-default">
          {t("connectWallet.stepLabel")}
        </span>
        <h2 id="connect-wallet-modal-title" className={styles.title}>
          {t("connectWallet.title")}
        </h2>
        <p id="connect-wallet-modal-description" className={styles.subtitle}>
          {t("connectWallet.description")}
        </p>
      </div>

      <div
        className={styles.walletList}
        role="list"
        aria-label={t("connectWallet.ariaWalletProviders")}
      >
        {walletOptions.map((wallet) => {
          const isActive =
            !wallet.disabled &&
            (hoveredOptionId === wallet.id || focusedOptionId === wallet.id);
          const isConnectingThis = isConnecting && connectingId === wallet.id;
          const isDisabled = wallet.disabled || isConnecting;

          return (
            <button
              key={wallet.id}
              type="button"
              role="listitem"
              className={styles.walletOption}
              style={{
                background: wallet.disabled
                  ? "var(--surface-neutral)"
                  : isActive
                    ? "var(--surface-elevated)"
                    : "var(--surface-neutral)",
                borderColor: wallet.disabled
                  ? "var(--border-neutral)"
                  : isActive
                    ? "var(--border-interactive)"
                    : "var(--border-neutral)",
                boxShadow:
                  !wallet.disabled && isActive
                    ? "0 0 0 2px var(--surface-base), 0 0 0 4px var(--interactive-focus-ring)"
                    : "none",
                opacity: wallet.disabled ? 0.5 : 1,
                cursor: isDisabled ? "not-allowed" : "pointer",
              }}
              onClick={isDisabled ? undefined : wallet.action}
              onMouseEnter={() => !wallet.disabled && onHover(wallet.id)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => !wallet.disabled && onFocus(wallet.id)}
              onBlur={() => onFocus(null)}
              aria-label={
                wallet.disabled
                  ? t("connectWallet.ariaComingSoon", { name: wallet.name })
                  : t("connectWallet.ariaConnectWith", { name: wallet.name })
              }
              aria-disabled={isDisabled}
              disabled={isDisabled}
            >
              <div
                className={styles.walletIcon}
                aria-hidden={isConnectingThis ? true : undefined}
              >
                {isConnectingThis ? (
                  <Loader2
                    size={24}
                    className={styles.spinning}
                    aria-hidden="true"
                  />
                ) : (
                  <WalletIcon name={wallet.name} iconSrc={wallet.iconSrc} />
                )}
              </div>
              <div className={styles.walletInfo}>
                <div className={styles.walletName}>
                  {wallet.name}
                  {wallet.disabled && (
                    <span
                      style={{
                        marginLeft: "0.5rem",
                        fontSize: "0.7em",
                        fontWeight: 500,
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        color: "var(--text-tertiary, #888)",
                        border: "1px solid currentColor",
                        borderRadius: "4px",
                        padding: "1px 5px",
                        verticalAlign: "middle",
                      }}
                      aria-hidden="true"
                    >
                      {t("connectWallet.comingSoon")}
                    </span>
                  )}
                </div>
                <div className={styles.walletDescription}>
                  {isConnectingThis
                    ? t("connectWallet.connecting")
                    : wallet.description}
                </div>
              </div>
              {!wallet.disabled && !isConnectingThis && (
                <svg
                  className={styles.chevron}
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M6 3l5 5-5 5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>
          );
        })}
      </div>

      <p className={styles.footer}>
        {t("connectWallet.termsPrefix")}{" "}
        <a href="/terms" className={styles.termsLink}>
          {t("connectWallet.termsLink")}
        </a>
        .
      </p>
    </>
  );
}
interface ErrorScreenProps {
  testId: string;
  icon: React.ReactNode;
  iconStyle: string;
  badgeId: string;
  badge: string;
  title: string;
  description: string;
  children: React.ReactNode;
}

function ErrorScreen({
  testId,
  icon,
  iconStyle,
  badgeId,
  badge,
  title,
  description,
  children,
}: ErrorScreenProps) {
  return (
    <div className={styles.errorContainer} data-testid={testId}>
      <div className={`${styles.errorIcon} ${iconStyle}`} aria-hidden="true">
        {icon}
      </div>
      <span className={styles.badge} id={badgeId}>
        {badge}
      </span>
      <h2 id="connect-wallet-modal-title" className={styles.errorTitle}>
        {title}
      </h2>
      <p
        id="connect-wallet-modal-description"
        className={styles.errorDescription}
      >
        {description}
      </p>
      {children}
    </div>
  );
}

function ActionGroup({ children }: { children: React.ReactNode }) {
  return <div className={styles.actionGroup}>{children}</div>;
}

function BackButton({
  onBack,
  label,
  ariaLabel,
}: {
  onBack: () => void;
  label: string;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      className={styles.secondaryButton}
      onClick={onBack}
      aria-label={ariaLabel}
    >
      <ArrowLeft size={16} style={{ marginRight: 8 }} />
      {label}
    </button>
  );
}

function RetryButton({
  onRetry,
  label,
  ariaLabel,
  autofocus = true,
}: {
  onRetry: () => void;
  label: string;
  ariaLabel: string;
  autofocus?: boolean;
}) {
  return (
    <button
      type="button"
      className={styles.primaryButton}
      data-autofocus={autofocus ? "true" : undefined}
      onClick={onRetry}
      aria-label={ariaLabel}
    >
      <RefreshCw size={18} />
      {label}
    </button>
  );
}

export function NotInstalledScreen({
  t,
  onBack,
  onDownloadFreighter,
}: ScreenActions) {
  return (
    <ErrorScreen
      testId="error-state-not-installed"
      icon={<Download size={28} />}
      iconStyle={styles.iconNotInstalled}
      badgeId="badge-not-installed"
      badge={t("connectWallet.notInstalled.badge")}
      title={t("connectWallet.notInstalled.title")}
      description={t("connectWallet.notInstalled.description")}
    >
      <ActionGroup>
        <a
          href="https://www.freighter.app/"
          target="_blank"
          rel="noopener noreferrer"
          className={styles.primaryButton}
          data-autofocus="true"
          onClick={onDownloadFreighter}
          aria-label={t("connectWallet.notInstalled.ariaDownload")}
        >
          <Download size={18} />
          {t("connectWallet.notInstalled.downloadBtn")}
        </a>
        <BackButton
          onBack={onBack}
          label={t("connectWallet.notInstalled.backBtn")}
          ariaLabel={t("connectWallet.notInstalled.ariaBack")}
        />
      </ActionGroup>
    </ErrorScreen>
  );
}

export function RejectedScreen({ t, onBack, onRetry }: ScreenActions) {
  return (
    <ErrorScreen
      testId="error-state-rejected"
      icon={<AlertCircle size={28} />}
      iconStyle={styles.iconRejected}
      badgeId="badge-rejected"
      badge={t("connectWallet.rejected.badge")}
      title={t("connectWallet.rejected.title")}
      description={t("connectWallet.rejected.description")}
    >
      <ActionGroup>
        <RetryButton
          onRetry={onRetry}
          label={t("connectWallet.rejected.retryBtn")}
          ariaLabel={t("connectWallet.rejected.ariaRetry")}
        />
        <BackButton
          onBack={onBack}
          label={t("connectWallet.rejected.backBtn")}
          ariaLabel={t("connectWallet.rejected.ariaBack")}
        />
      </ActionGroup>
    </ErrorScreen>
  );
}

export function PopupBlockedScreen({ t, onBack, onRetry }: ScreenActions) {
  return (
    <ErrorScreen
      testId="error-state-popup-blocked"
      icon={<AlertCircle size={28} />}
      iconStyle={styles.iconRejected}
      badgeId="badge-popup-blocked"
      badge={t("connectWallet.popupBlocked.badge")}
      title={t("connectWallet.popupBlocked.title")}
      description={t("connectWallet.popupBlocked.description")}
    >
      <ActionGroup>
        <RetryButton
          onRetry={onRetry}
          label={t("connectWallet.popupBlocked.retryBtn")}
          ariaLabel={t("connectWallet.popupBlocked.ariaRetry")}
        />
        <BackButton
          onBack={onBack}
          label={t("connectWallet.popupBlocked.backBtn")}
          ariaLabel={t("connectWallet.popupBlocked.ariaBack")}
        />
      </ActionGroup>
    </ErrorScreen>
  );
}

export function NetworkMismatchScreen({
  t,
  onBack,
  onRetry,
  expectedNetworkLabel,
  actualNetworkLabel,
}: ScreenActions) {
  const instructions = [
    t("connectWallet.networkMismatch.instruction1"),
    t("connectWallet.networkMismatch.instruction2"),
    t("connectWallet.networkMismatch.instruction3", {
      expected: expectedNetworkLabel,
    }),
  ];

  return (
    <ErrorScreen
      testId="error-state-network-mismatch"
      icon={<AlertTriangle size={28} />}
      iconStyle={styles.iconMismatch}
      badgeId="badge-network-mismatch"
      badge={t("connectWallet.networkMismatch.badge")}
      title={t("connectWallet.networkMismatch.title")}
      description={t("connectWallet.networkMismatch.description", {
        expected: expectedNetworkLabel,
        actual: actualNetworkLabel ?? "an unsupported network",
      })}
    >
      <ol
        className={styles.errorInstructions}
        aria-label={t("connectWallet.networkMismatch.ariaInstructions")}
      >
        {instructions.map((instruction, index) => (
          <li className={styles.instructionItem} key={index}>
            <span className={styles.instructionNumber}>{index + 1}</span>
            <span className={styles.instructionText}>{instruction}</span>
          </li>
        ))}
      </ol>
      <ActionGroup>
        <button
          type="button"
          className={styles.primaryButton}
          data-autofocus="true"
          onClick={onRetry}
          aria-label={t("connectWallet.networkMismatch.ariaCheck")}
        >
          <RefreshCw size={18} />
          {t("connectWallet.networkMismatch.checkBtn")}
        </button>
        <BackButton
          onBack={onBack}
          label={t("connectWallet.networkMismatch.backBtn")}
          ariaLabel={t("connectWallet.networkMismatch.ariaBack")}
        />
      </ActionGroup>
    </ErrorScreen>
  );
}

export function NetworkTimeoutScreen({ t, onBack, onRetry }: ScreenActions) {
  return (
    <ErrorScreen
      testId="error-state-network-timeout"
      icon={<Timer size={28} />}
      iconStyle={styles.iconRejected}
      badgeId="badge-timeout"
      badge={t("connectWallet.timeout.badge")}
      title={t("connectWallet.timeout.title")}
      description={t("connectWallet.timeout.description")}
    >
      <ActionGroup>
        <RetryButton
          onRetry={onRetry}
          label={t("connectWallet.timeout.retryBtn")}
          ariaLabel={t("connectWallet.timeout.ariaRetry")}
        />
        <BackButton
          onBack={onBack}
          label={t("connectWallet.timeout.backBtn")}
          ariaLabel={t("connectWallet.timeout.ariaBack")}
        />
      </ActionGroup>
    </ErrorScreen>
  );
}

export function DeviceSearchingScreen({
  t,
  send,
  showStateSwitcher,
  onBack,
}: ScreenActions) {
  return (
    <div
      className={styles.errorContainer}
      data-testid="error-state-device-searching"
    >
      <div className={styles.radarContainer} aria-hidden="true">
        <div className={styles.radarRing}></div>
        <div className={styles.radarRing2}></div>
        <div className={styles.pulseDot}></div>
      </div>
      <div
        className={styles.ariaLiveContainer}
        role="status"
        aria-live="polite"
      >
        {t("connectWallet.deviceSearching.scanningAria")}
      </div>
      <span className={styles.badge} id="badge-device-searching">
        {t("connectWallet.deviceSearching.stepLabel")}
      </span>
      <h2 id="connect-wallet-modal-title" className={styles.errorTitle}>
        {t("connectWallet.deviceSearching.title")}
      </h2>
      <p
        id="connect-wallet-modal-description"
        className={styles.errorDescription}
      >
        {t("connectWallet.deviceSearching.description")}
      </p>
      <ActionGroup>
        {showStateSwitcher && (
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => send({ type: "DEVICE_FOUND" })}
            aria-label={t("connectWallet.deviceSearching.ariaSimulate")}
          >
            {t("connectWallet.deviceSearching.simulateBtn")}
          </button>
        )}
        <BackButton
          onBack={onBack}
          label={t("connectWallet.deviceSearching.cancelBtn")}
          ariaLabel={t("connectWallet.deviceSearching.ariaBack")}
        />
      </ActionGroup>
    </div>
  );
}

export function DeviceFoundScreen({ t, send }: ScreenActions) {
  const [selectedDevice, setSelectedDevice] = useState<"ledger" | "trezor">(
    "ledger",
  );
  const [derivationPath, setDerivationPath] = useState("m/44'/148'/0'");
  const [customPath, setCustomPath] = useState("m/44'/148'/0'");
  const [pathError, setPathError] = useState<string | null>(null);
  const customPathInputRef = useRef<HTMLInputElement>(null);

  const changeCustomPath = (value: string) => {
    setCustomPath(value);
    setPathError(
      /^m\/44'\/148'\/[0-9]+'?$/.test(value)
        ? null
        : "Invalid Stellar derivation path format (e.g. m/44'/148'/0')",
    );
  };

  useEffect(() => {
    if (derivationPath !== "custom") return;
    const timer = setTimeout(() => customPathInputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [derivationPath]);

  return (
    <div
      className={styles.errorContainer}
      data-testid="error-state-device-found-selecting"
    >
      <div
        className={`${styles.errorIcon} ${styles.iconNotInstalled}`}
        aria-hidden="true"
      >
        <Cpu size={28} />
      </div>
      <span className={styles.badge} id="badge-device-found-selecting">
        {t("connectWallet.deviceFound.stepLabel")}
      </span>
      <h2 id="connect-wallet-modal-title" className={styles.errorTitle}>
        {t("connectWallet.deviceFound.title")}
      </h2>
      <p
        id="connect-wallet-modal-description"
        className={styles.errorDescription}
      >
        {t("connectWallet.deviceFound.description")}
      </p>

      <div
        className={styles.deviceList}
        role="radiogroup"
        aria-label={t("connectWallet.deviceFound.ariaSelectDevice")}
      >
        {(["ledger", "trezor"] as const).map((device) => (
          <button
            type="button"
            role="radio"
            aria-checked={selectedDevice === device}
            className={`${styles.deviceOption} ${selectedDevice === device ? styles.deviceOptionActive : ""}`}
            onClick={() => setSelectedDevice(device)}
            aria-label={t(`connectWallet.deviceFound.${device}Aria`)}
            key={device}
          >
            <div
              className={styles.walletIcon}
              aria-hidden="true"
              style={{ fontSize: "1.2rem" }}
            >
              {device === "ledger" ? "L" : "T"}
            </div>
            <div className={styles.walletInfo}>
              <div className={styles.walletName}>
                {t(`connectWallet.deviceFound.${device}Name`)}
              </div>
              <div className={styles.walletDescription}>
                {t(`connectWallet.deviceFound.${device}Desc`)}
              </div>
            </div>
          </button>
        ))}
      </div>

      <div className={styles.derivationPathContainer}>
        <label
          htmlFor="derivation-path-select"
          className={styles.derivationPathLabel}
        >
          {t("connectWallet.deviceFound.derivationLabel")}
        </label>
        <select
          id="derivation-path-select"
          className={styles.selectInput}
          value={derivationPath}
          onChange={(event) => {
            setDerivationPath(event.target.value);
            if (event.target.value !== "custom") setPathError(null);
          }}
        >
          <option value="m/44'/148'/0'">
            {t("connectWallet.deviceFound.stellarStandard")}
          </option>
          <option value="m/44'/148'/1'">
            {t("connectWallet.deviceFound.stellarSecondary")}
          </option>
          <option value="custom">
            {t("connectWallet.deviceFound.customOption")}
          </option>
        </select>

        {derivationPath === "custom" && (
          <div>
            <input
              type="text"
              ref={customPathInputRef}
              id="custom-derivation-path-input"
              className={styles.customPathInput}
              value={customPath}
              onChange={(event) => changeCustomPath(event.target.value)}
              placeholder="m/44'/148'/0'"
              aria-label={t("connectWallet.deviceFound.ariaCustomPath")}
              aria-invalid={pathError !== null}
              aria-describedby={pathError ? "custom-path-error" : undefined}
            />
            {pathError && (
              <span
                id="custom-path-error"
                style={{
                  color: "var(--status-error)",
                  fontSize: "0.85em",
                  marginTop: "4px",
                  display: "block",
                }}
              >
                {pathError}
              </span>
            )}
          </div>
        )}
      </div>

      <ActionGroup>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={derivationPath === "custom" && pathError !== null}
          onClick={() => send({ type: "DEVICE_CONFIRMED" })}
          aria-label={t("connectWallet.deviceFound.ariaConfirm")}
        >
          <Check size={18} />
          {t("connectWallet.deviceFound.confirmBtn")}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => send({ type: "BACK" })}
          aria-label={t("connectWallet.deviceFound.ariaBack")}
        >
          <ArrowLeft size={16} style={{ marginRight: 8 }} />
          {t("connectWallet.deviceFound.backBtn")}
        </button>
      </ActionGroup>
    </div>
  );
}

export function AwaitingDeviceConfirmationScreen({
  t,
  showStateSwitcher,
  send,
  onSimulateConnection,
}: ScreenActions) {
  return (
    <div
      className={styles.errorContainer}
      data-testid="error-state-awaiting-device-confirmation"
    >
      <div className={styles.radarContainer} aria-hidden="true">
        <div
          className={styles.radarRing}
          style={{ animationDuration: "1.5s" }}
        ></div>
        <div
          className={styles.pulseDot}
          style={{
            background: "var(--status-info)",
            boxShadow: "0 0 8px var(--status-info)",
          }}
        ></div>
      </div>
      <div
        className={styles.ariaLiveContainer}
        role="status"
        aria-live="polite"
      >
        {t("connectWallet.awaiting.scanningAria")}
      </div>
      <span className={styles.badge} id="badge-awaiting-device-confirmation">
        {t("connectWallet.awaiting.stepLabel")}
      </span>
      <h2 id="connect-wallet-modal-title" className={styles.errorTitle}>
        {t("connectWallet.awaiting.title")}
      </h2>
      <p
        id="connect-wallet-modal-description"
        className={styles.errorDescription}
      >
        {t("connectWallet.awaiting.description")}
      </p>
      <ActionGroup>
        {showStateSwitcher && (
          <button
            type="button"
            className={styles.primaryButton}
            onClick={onSimulateConnection}
            aria-label={t("connectWallet.awaiting.ariaSimulate")}
          >
            {t("connectWallet.awaiting.simulateBtn")}
          </button>
        )}
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => send({ type: "BACK" })}
          aria-label={t("connectWallet.awaiting.ariaBack")}
        >
          <ArrowLeft size={16} style={{ marginRight: 8 }} />
          {t("connectWallet.awaiting.backBtn")}
        </button>
      </ActionGroup>
    </div>
  );
}

function HardwareErrorScreen({
  t,
  onBack,
  send,
  badgeId,
  namespace,
  testId,
  icon,
  iconStyle,
  actionLabel,
  actionAriaLabel,
}: ScreenActions & {
  badgeId: string;
  namespace: "deviceLocked" | "wrongApp" | "unplugged";
  testId: string;
  icon: React.ReactNode;
  iconStyle: string;
  actionLabel: string;
  actionAriaLabel: string;
}) {
  return (
    <ErrorScreen
      testId={testId}
      icon={icon}
      iconStyle={iconStyle}
      badgeId={badgeId}
      badge={t(`connectWallet.${namespace}.badge`)}
      title={t(`connectWallet.${namespace}.title`)}
      description={t(`connectWallet.${namespace}.description`)}
    >
      <ActionGroup>
        <button
          type="button"
          className={styles.primaryButton}
          onClick={() => send({ type: "RETRY" })}
          aria-label={actionAriaLabel}
        >
          <RefreshCw size={18} />
          {actionLabel}
        </button>
        <BackButton
          onBack={onBack}
          label={t(`connectWallet.${namespace}.backBtn`)}
          ariaLabel={t(`connectWallet.${namespace}.ariaBack`)}
        />
      </ActionGroup>
    </ErrorScreen>
  );
}

export function DeviceLockedErrorScreen(props: ScreenActions) {
  const { t } = props;
  return (
    <HardwareErrorScreen
      {...props}
      testId="error-state-device-locked-error"
      icon={<Lock size={28} />}
      iconStyle={styles.iconRejected}
      badgeId="badge-device-locked"
      namespace="deviceLocked"
      actionLabel={t("connectWallet.deviceLocked.retryBtn")}
      actionAriaLabel={t("connectWallet.deviceLocked.ariaRetry")}
    />
  );
}

export function WrongAppErrorScreen(props: ScreenActions) {
  const { t } = props;
  return (
    <HardwareErrorScreen
      {...props}
      testId="error-state-wrong-app-error"
      icon={<AlertTriangle size={28} />}
      iconStyle={styles.iconMismatch}
      badgeId="badge-wrong-app"
      namespace="wrongApp"
      actionLabel={t("connectWallet.wrongApp.retryBtn")}
      actionAriaLabel={t("connectWallet.wrongApp.ariaRetry")}
    />
  );
}

export function UnpluggedErrorScreen(props: ScreenActions) {
  const { t } = props;
  return (
    <HardwareErrorScreen
      {...props}
      testId="error-state-unplugged-error"
      icon={<PowerOff size={28} />}
      iconStyle={styles.iconRejected}
      badgeId="badge-unplugged"
      namespace="unplugged"
      actionLabel={t("connectWallet.unplugged.scanBtn")}
      actionAriaLabel={t("connectWallet.unplugged.ariaScan")}
    />
  );
}

export function MobileUnsupportedScreen({
  t,
  onBack,
  onMobileConnect,
}: ScreenActions) {
  return (
    <ErrorScreen
      testId="error-state-mobile-unsupported"
      icon={<Smartphone size={28} />}
      iconStyle={styles.iconMismatch}
      badgeId="badge-mobile-unsupported"
      badge={t("connectWallet.mobileUnsupported.badge")}
      title={t("connectWallet.mobileUnsupported.title")}
      description={t("connectWallet.mobileUnsupported.description")}
    >
      <ActionGroup>
        <button
          type="button"
          className={styles.primaryButton}
          onClick={onMobileConnect}
          aria-label={t("connectWallet.mobileUnsupported.ariaConnect")}
        >
          {t("connectWallet.mobileUnsupported.connectBtn")}
        </button>
        <BackButton
          onBack={onBack}
          label={t("connectWallet.mobileUnsupported.backBtn")}
          ariaLabel={t("connectWallet.mobileUnsupported.ariaBack")}
        />
      </ActionGroup>
    </ErrorScreen>
  );
}
