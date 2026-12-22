import { useState, useRef, useEffect } from "react";
import { ChevronDown, Copy, ExternalLink, LogOut, Check } from "lucide-react";

interface WalletStatusProps {
  address: string;
  network: string;
  onDisconnect?: () => void;
  /** Expected network for mismatch detection (passed by AppNavbar, unused in this implementation). */
  expectedNetwork?: string;
  /** Whether the wallet network differs from the expected network. */
  isNetworkMismatch?: boolean;
  /** When true, disables wallet action controls during route transitions. */
  disabled?: boolean;
}

function truncate(addr: string) {
  return addr.length <= 12 ? addr : `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

const SUPPORTED_NETWORKS = ["PUBLIC", "TESTNET"];

export default function WalletStatus({
  address,
  network,
  onDisconnect,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  expectedNetwork: _expectedNetwork,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isNetworkMismatch: _isNetworkMismatch,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  disabled: _disabled,
}: WalletStatusProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const focusRingClassName =
    "outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--navbar-bg)]";

  const networkUpper = network?.toUpperCase() ?? "";
  const isWrongNetwork = !SUPPORTED_NETWORKS.includes(networkUpper);
  const isTestnet = networkUpper === "TESTNET";

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);

    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const networkLabel = isWrongNetwork
    ? "Wrong Network"
    : isTestnet
      ? "Testnet"
      : "Mainnet";

  return (
    <div ref={ref} className="flex items-center gap-2">
      {/* Network Badge — visible to assistive technology */}
      {isWrongNetwork ? (
        <span
          role="status"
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
          {isTestnet ? "Testnet" : "Mainnet"}
        </span>
      )}

      {/* Wallet Button — aria-label includes both address and active network */}
      <div className="relative">
        <button
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Wallet ${truncate(address)} on ${networkLabel}. Open wallet options.`}
          className={`flex items-center gap-2 px-3 h-9 rounded-full bg-[var(--surface)] border border-[var(--border)] text-sm font-medium text-[var(--text)] cursor-pointer transition-colors hover:border-[var(--accent)]/50 ${focusRingClassName}`}
        >
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "var(--status-success)" }} />
          <span className="font-mono text-xs">{truncate(address)}</span>
          <ChevronDown
            size={16}
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>

        {/* Dropdown */}
        {open && (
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

            <button
              role="menuitem"
              onClick={() => { 
                const netPath = network?.toLowerCase() === "public" ? "public" : "testnet";
                window.open(`https://stellar.expert/explorer/${netPath}/account/${address}`, "_blank", "noopener"); 
                setOpen(false); 
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-[var(--text)] rounded-lg hover:bg-[var(--surface)] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <ExternalLink size={16} />
              View in explorer
            </button>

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
