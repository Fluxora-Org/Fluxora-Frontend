import { useState, useRef, useEffect } from "react";
import {
  ChevronDown,
  Copy,
  ExternalLink,
  LogOut,
  Check,
  Link2,
  Unlink,
} from "lucide-react";
import {
  SUPPORTED_STELLAR_NETWORKS,
  getNetworkLabel,
  isStellarNetworkMismatch,
  normalizeStellarNetwork,
} from "../../lib/stellarNetwork";
import { stellarExplorerUrl } from "../../lib/stellar";
import { useClipboard } from "../../hooks/useClipboard";
import { useOptionalToast } from "../toast/ToastProvider";
import { formatAddress } from "../common/TruncatedAddress";
import { useI18n } from "../../i18n";
import {
  type ShareProvider,
  SHARE_WORKSPACES_CHANGED_EVENT,
  connectWorkspace,
  disconnectWorkspace,
  getShareProviderLabel,
  readConnectedWorkspaces,
} from "../../lib/shareWorkspaces";

interface WalletStatusProps {
  address: string;
  network: string;
  expectedNetwork?: string;
  isNetworkMismatch?: boolean;
  onDisconnect?: () => void;
  /**
   * When true (e.g. during a route transition), the wallet *action* controls
   * are locked: the trigger is disabled, the menu cannot open, and any open
   * menu is force-closed. The *identity* (network badge + address) stays
   * visible so the user is not disoriented mid-navigation.
   */
  disabled?: boolean;
}

export default function WalletStatus({
  address,
  network,
  expectedNetwork,
  // Only flag a mismatch when the caller says which network is expected;
  // otherwise any supported network (PUBLIC or TESTNET) is shown as-is.
  isNetworkMismatch = expectedNetwork !== undefined &&
    isStellarNetworkMismatch(network, expectedNetwork),
  onDisconnect,
  disabled = false,
}: WalletStatusProps) {
  const [open, setOpen] = useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [workspaces, setWorkspaces] = useState(() => readConnectedWorkspaces());
  const { copy, status: copyStatus } = useClipboard();
  const toast = useOptionalToast();
  const { t } = useI18n();
  const copied = copyStatus === "copied";
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusRingClassName =
    "outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--navbar-bg)]";

  const networkUpper = normalizeStellarNetwork(network);
  const isWrongNetwork =
    Boolean(isNetworkMismatch) ||
    !networkUpper ||
    !(SUPPORTED_STELLAR_NETWORKS as readonly string[]).includes(networkUpper);
  const explorerUrl = stellarExplorerUrl(address, network);
  const networkLabel = isWrongNetwork
    ? t("wallet.status.network_badge_wrong")
    : networkUpper === "TESTNET"
      ? t("wallet.status.network_badge_testnet")
      : networkUpper === "PUBLIC"
        ? t("wallet.status.network_badge_mainnet")
        : getNetworkLabel(networkUpper);

  const slackWorkspace = workspaces.find((w) => w.provider === "slack");
  const teamsWorkspace = workspaces.find((w) => w.provider === "teams");

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setConfirmingDisconnect(false);
      }
    };

    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setConfirmingDisconnect(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);

    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (
        document.activeElement === triggerRef.current &&
        (e.key === "ArrowDown" || e.key === "ArrowUp")
      ) {
        e.preventDefault();
        setOpen(true);
        // Defer focus so the menu has time to render
        requestAnimationFrame(() => {
          const focusableElements =
            menuRef.current?.querySelectorAll<HTMLElement>(
              "button:not([disabled])",
            );
          if (!focusableElements || focusableElements.length === 0) return;
          if (e.key === "ArrowUp") {
            focusableElements[focusableElements.length - 1].focus();
          } else {
            focusableElements[0].focus();
          }
        });
      }
      return;
    }

    // Menu is open
    const focusableElements =
      menuRef.current?.querySelectorAll<HTMLElement>(
        "button:not([disabled])",
      ) || [];
    const items = Array.from(focusableElements);

    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    const firstItem = items[0];
    const lastItem = items[items.length - 1];

    if (e.key === "Tab") {
      if (
        e.shiftKey &&
        (document.activeElement === firstItem ||
          document.activeElement === triggerRef.current)
      ) {
        e.preventDefault();
        lastItem.focus();
      } else if (
        !e.shiftKey &&
        (document.activeElement === lastItem ||
          document.activeElement === triggerRef.current)
      ) {
        e.preventDefault();
        firstItem.focus();
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const nextIndex = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
      items[nextIndex].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
      items[prevIndex].focus();
    }
  };

  useEffect(() => {
    // Announce connection on mount
    setAnnouncement(`Wallet connected: ${formatAddress(address)}`);
    const timer = setTimeout(() => setAnnouncement(""), 1000);
    return () => clearTimeout(timer);
  }, [address]);

  // Locking: when disabled (e.g. a route transition is settling), the wallet
  // action menu must not be openable and any in-flight menu is dismissed so no
  // action from the previous context can be invoked against the new route.
  useEffect(() => {
    if (disabled) {
      setOpen(false);
      setConfirmingDisconnect(false);
    }
  }, [disabled]);

  useEffect(() => {
    const syncWorkspaces = () => setWorkspaces(readConnectedWorkspaces());
    window.addEventListener("storage", syncWorkspaces);
    window.addEventListener("focus", syncWorkspaces);
    window.addEventListener(SHARE_WORKSPACES_CHANGED_EVENT, syncWorkspaces);
    return () => {
      window.removeEventListener("storage", syncWorkspaces);
      window.removeEventListener("focus", syncWorkspaces);
      window.removeEventListener(
        SHARE_WORKSPACES_CHANGED_EVENT,
        syncWorkspaces,
      );
    };
  }, []);

  const handleWorkspaceConnect = (provider: ShareProvider) => {
    const connected = connectWorkspace(provider);
    setWorkspaces(readConnectedWorkspaces());
    toast?.addToast(
      `${getShareProviderLabel(provider)} workspace connected.`,
      "success",
    );
    setAnnouncement(
      `${getShareProviderLabel(provider)} connected to ${connected.workspaceName}`,
    );
    setTimeout(() => setAnnouncement(""), 2000);
  };

  const handleWorkspaceDisconnect = (provider: ShareProvider) => {
    disconnectWorkspace(provider);
    setWorkspaces(readConnectedWorkspaces());
    toast?.addToast(
      `${getShareProviderLabel(provider)} workspace disconnected.`,
      "info",
    );
    setAnnouncement(`${getShareProviderLabel(provider)} workspace disconnected`);
    setTimeout(() => setAnnouncement(""), 2000);
  };

  const handleCopy = async () => {
    // Copy via the shared hook (Clipboard API + execCommand fallback).
    const success = await copy(address);

    if (success) {
      setAnnouncement("Address copied to clipboard");
      setTimeout(() => setAnnouncement(""), 2000);
    } else {
      // Explicit failure feedback: live-region announcement + error toast.
      setAnnouncement("Failed to copy address");
      toast?.addToast("Failed to copy address. Please copy manually.", "error");
      setTimeout(() => setAnnouncement(""), 3000);
    }
  };

  const closeMenu = () => {
    setOpen(false);
    setConfirmingDisconnect(false);
    triggerRef.current?.focus();
  };

  const handleConfirmDisconnect = () => {
    onDisconnect?.();
    setAnnouncement(t("wallet.status.disconnected"));
    closeMenu();
  };

  return (
    <div ref={ref} onKeyDown={handleKeyDown} className="flex items-center gap-2">
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </div>

      {/* Network Badge — visible to assistive technology */}
      {isWrongNetwork ? (
        <span
          role="status"
          aria-label={`Active network: ${t("wallet.status.network_badge_wrong")}`}
          className="flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-semibold bg-red-500/20 text-red-400 border border-red-500/40"
        >
          <span className="w-2 h-2 rounded-full bg-red-400" aria-hidden="true" />
          {t("wallet.status.network_badge_wrong")}
          aria-label={`Active network: Wrong Network`}
          className="flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-semibold border"
          style={{
            backgroundColor: "var(--status-error-bg)",
            color: "var(--status-error)",
            borderColor: "color-mix(in srgb, var(--status-error) 40%, transparent)",
          }}
        >
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--status-error)" }} aria-hidden="true" />
          Wrong Network
        </span>
      ) : (
        <span
          role="status"
          aria-label={`Active network: ${networkLabel}`}
          className="flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-semibold border"
          style={{
            backgroundColor: isTestnet ? "var(--status-warning-bg)" : "var(--status-success-bg)",
            color: isTestnet ? "var(--status-warning)" : "var(--status-success)",
            borderColor: isTestnet
              ? "color-mix(in srgb, var(--status-warning) 35%, transparent)"
              : "color-mix(in srgb, var(--status-success) 35%, transparent)",
          }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: isTestnet ? "var(--status-warning)" : "var(--status-success)" }}
            aria-hidden="true"
          />
          {isTestnet ? t("wallet.status.network_badge_testnet") : t("wallet.status.network_badge_mainnet")}
        </span>
      )}

      {slackWorkspace && (
        <span
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full text-xs font-semibold bg-sky-400/15 text-sky-200 border border-sky-400/30"
          title={`Slack connected: ${slackWorkspace.workspaceName}`}
        >
          Slack · {slackWorkspace.workspaceName}
        </span>
      )}
      {teamsWorkspace && (
        <span
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-full text-xs font-semibold bg-indigo-400/15 text-indigo-200 border border-indigo-400/30"
          title={`Teams connected: ${teamsWorkspace.workspaceName}`}
        >
          Teams · {teamsWorkspace.workspaceName}
        </span>
      )}

      {/* Wallet Button — aria-label includes both address and active network */}
      <div className="relative">
        <button
          ref={triggerRef}
          onClick={() => setOpen((o) => !o)}
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-disabled={disabled || undefined}
          aria-label={`${
            disabled ? "Wallet controls unavailable while navigating. " : ""
          }Wallet ${formatAddress(address)} on ${networkLabel}. Open wallet options.`}
          className={`flex items-center gap-2 px-3 h-9 rounded-full bg-[var(--surface)] border border-[var(--border)] text-sm font-medium text-[var(--text)] cursor-pointer transition-colors hover:border-[var(--accent)]/50 ${focusRingClassName} ${
            disabled
              ? "opacity-60 cursor-not-allowed hover:border-[var(--border)]"
              : ""
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span className="font-mono text-xs">{formatAddress(address)}</span>
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--status-success)" }} />
          <span className="font-mono text-xs">{truncate(address)}</span>
          <ChevronDown
            size={16}
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>

        {/* Dropdown */}
        {open && (
          <div
            role="menu"
            ref={menuRef}
            aria-label="Wallet options"
            className="absolute right-0 mt-2 w-60 bg-[var(--navbar-bg)] border border-[var(--navbar-border)] rounded-xl shadow-md p-1.5 z-50"
          >
            {confirmingDisconnect ? (
              <div className="px-2 py-2">
                <p className="text-sm font-medium text-[var(--text)]">
                  {t("wallet.status.disconnect_warning")}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {t("wallet.status.disconnect_warning_detail")}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmingDisconnect(false)}
                    className={`flex-1 rounded-lg px-3 py-2 text-sm text-[var(--text)] bg-[var(--surface)] hover:bg-[var(--surface-elevated)] transition-colors ${focusRingClassName}`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDisconnect}
                    className={`flex-1 rounded-lg px-3 py-2 text-sm text-white bg-red-500 hover:bg-red-600 transition-colors ${focusRingClassName}`}
                  >
                    {t("wallet.status.disconnect")}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  role="menuitem"
                  onClick={handleCopy}
                  className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
                >
                  {copied ? (
                    <Check size={16} className="text-emerald-400" />
                  ) : (
                    <Copy size={16} />
                  )}
                  {copied ? t("wallet.status.copied") : t("wallet.status.copy_address")}
                </button>

                {explorerUrl && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      window.open(explorerUrl, "_blank", "noopener");
                      closeMenu();
                    }}
                    className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <ExternalLink size={16} />
                    {t("wallet.status.view_in_explorer")}
                  </button>
                )}

                <div className="my-1 h-px bg-[var(--navbar-border)]" />

                {slackWorkspace ? (
                  <button
                    role="menuitem"
                    onClick={() => handleWorkspaceDisconnect("slack")}
                    className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
                  >
                    <Unlink size={16} />
                      {t("wallet_status.share_slack_disconnect")}
                  </button>
                ) : (
                  <button
                    role="menuitem"
                    onClick={() => handleWorkspaceConnect("slack")}
                    className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
                  >
                    <Link2 size={16} />
                    {t("wallet_status.share_slack")}
                  </button>
                )}

                {teamsWorkspace ? (
                  <button
                    role="menuitem"
                    onClick={() => handleWorkspaceDisconnect("teams")}
                    className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
                  >
                    <Unlink size={16} />
                    {t("wallet_status.share_teams_disconnect")}
                  </button>
                ) : (
                  <button
                    role="menuitem"
                    onClick={() => handleWorkspaceConnect("teams")}
                    className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
                  >
                    <Link2 size={16} />
                    {t("wallet_status.share_teams")}
                  </button>
                )}

                <div className="my-1 h-px bg-[var(--navbar-border)]" />

                <button
                  role="menuitem"
                  onClick={() => {
                    setConfirmingDisconnect(true);
                    requestAnimationFrame(() => {
                      const firstButton =
                        menuRef.current?.querySelector<HTMLElement>(
                          "button:not([disabled])",
                        );
                      firstButton?.focus();
                    });
                  }}
                  className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-red-400 rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
                >
                  <LogOut size={16} />
                  Disconnect
                </button>
              </>
            )}
          <div className="absolute right-0 mt-2 w-52 bg-[var(--navbar-bg)] border border-[var(--navbar-border)] rounded-xl shadow-md p-1.5 z-50">
            <button
              onClick={handleCopy}
              className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
            >
              {copied ? (
                <Check size={16} style={{ color: "var(--status-success)" }} />
              ) : (
                <Copy size={16} />
              )}
              {copied ? "Copied!" : "Copy address"}
            </button>

            {explorerUrl && (
              <button
                role="menuitem"
                onClick={() => {
                  window.open(explorerUrl, "_blank", "noopener");
                  setOpen(false);
                }}
                className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ExternalLink size={16} />
                View in explorer
              </button>
            )}

            <div className="my-1 h-px bg-[var(--navbar-border)]" />

            <button
              role="menuitem"
              onClick={() => { setOpen(false); onDisconnect?.(); }}
              className={`flex items-center gap-2.5 w-full px-3 py-2 text-sm rounded-lg hover:bg-[var(--surface)] transition-colors ${focusRingClassName}`}
              style={{ color: "var(--status-error)" }}
            >
              <LogOut size={16} />
              Disconnect
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
