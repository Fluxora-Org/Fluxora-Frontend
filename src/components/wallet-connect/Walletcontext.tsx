import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";
import {
  WatchWalletChanges,
  isAllowed,
  isConnected,
} from "@stellar/freighter-api";
import { getOnlineStatus, useOnlineStatus } from "../../hooks/useOnlineStatus";
import { clearAccountBrowserStorage } from "../../lib/browserStorage";
import {
  getExpectedStellarNetwork,
  isStellarNetworkMismatch,
  type StellarNetwork,
} from "../../lib/stellarNetwork";
import { isValidStellarAddress } from "../../lib/stellar";
import { getNetworkLabel, getWalletWatchIntervalMs, WALLET_WATCH_MIN_INTERVAL_MS } from "../../lib/config";
import {
  subscribeToAccountContext,
  type AccountContextMessage,
} from "../../lib/accountContextSync";
import {
  forgetWalletProviderId,
  isWalletProviderId,
  readRememberedWalletProviderId,
  rememberWalletProviderId,
  setActiveWalletProviderId,
  toWalletProviderError,
  type WalletProviderErrorType,
  type WalletProviderId,
} from "./walletProvider";
import { getWalletProvider } from "./walletProviders";
import { setStreamCacheAccountContext } from "../../lib/api/streamCache";

/**
 * Safe wallet restore error categories exposed to the UI. Raw wallet errors
 * stay inside the provider so addresses and extension internals are not leaked.
 */
export type WalletError = { type: WalletProviderErrorType };

interface WalletState {
  address: string | null;
  network: string | null;
  connected: boolean;
  error: WalletError | null;
  /** True while the provider is silently restoring a prior session. */
  loading: boolean;
  /** Wallet that owns the current session (remembered across reloads). */
  providerId: WalletProviderId | null;
}

/**
 * Health of the wallet link, reported separately from whether a session
 * exists (#1678).
 *
 * - `connected`: a session exists and the wallet is reachable.
 * - `dropped`: the session is kept (same address/network, `connected` stays
 *   true) but the wallet is locked/unreachable or the browser is offline.
 *   Views stay mounted; wallet actions must wait for recovery.
 * - `reconnecting`: the single recovery check is in flight.
 * - `disconnected`: no session (never connected, restore failed, or the user
 *   disconnected / revoked access).
 */
export type WalletConnectionStatus =
  | "connected"
  | "dropped"
  | "reconnecting"
  | "disconnected";

type LinkStatus = "ok" | "dropped" | "reconnecting";

type WalletProbe =
  | { kind: "ok"; address: string; network: string }
  | { kind: "unreachable" }
  | { kind: "revoked" };

interface WalletContextType extends WalletState {
  /** Increments for both local and cross-tab account changes. */
  accountContextVersion: number;
  connectionStatus: WalletConnectionStatus;
  /**
   * Re-checks a dropped connection. Single-flight: concurrent calls (and the
   * automatic online/visibility/focus/watcher triggers) share one check.
   */
  reconnect: () => Promise<void>;
  expectedNetwork: StellarNetwork;
  expectedNetworkLabel: string;
  isNetworkMismatch: boolean;
  /** Active wallet adapter; `freighter` unless another provider connected. */
  providerId: WalletProviderId | null;
  connect: (
    address: string,
    network: string,
    providerId?: WalletProviderId,
  ) => void;
  disconnect: () => void;
}

const WalletContext = createContext<WalletContextType | undefined>(undefined);

/**
 * Minimum allowed polling interval (ms) for {@link WatchWalletChanges}.
 *
 * Values below this floor would hammer the Freighter extension and the RPC
 * endpoint it queries. Any configured or default value is clamped up to this
 * minimum before being passed to the constructor.
 *
 * Re-exported from `src/lib/config.ts`, which owns the environment read.
 */
export { WALLET_WATCH_MIN_INTERVAL_MS };

/**
 * How often {@link WatchWalletChanges} polls the Freighter extension for
 * account and network changes, in milliseconds.
 *
 * - Default: `2000 ms`
 * - Override: set `VITE_WALLET_WATCH_INTERVAL_MS` in your `.env` file.
 * - The value is clamped to a minimum of {@link WALLET_WATCH_MIN_INTERVAL_MS}
 *   to prevent tight polling loops against the wallet extension.
 *
 * Resolved through `src/lib/config.ts` so this component never reads
 * `import.meta.env` directly (see issue #1722).
 *
 * @example
 * // .env
 * VITE_WALLET_WATCH_INTERVAL_MS=5000   // slow network / CI
 * VITE_WALLET_WATCH_INTERVAL_MS=2000   // default (can be omitted)
 */
export const WALLET_WATCH_INTERVAL_MS: number = getWalletWatchIntervalMs();

const INITIAL: WalletState = {
  address: null,
  network: null,
  connected: false,
  error: null,
  loading: true,
  providerId: null,
};

const DISCONNECTED: WalletState = {
  address: null,
  network: null,
  connected: false,
  error: null,
  loading: false,
  providerId: null,
};

function classifyWalletError(error: unknown): WalletError {
  return { type: toWalletProviderError(error, "unknown").type };
}

/**
 * Silently asks Freighter whether the current session is usable again. Never
 * opens a popup and never throws.
 */
async function probeWallet(providerId: WalletProviderId): Promise<WalletProbe> {
  const provider = getWalletProvider(providerId);
  try {
    if (providerId === "freighter") {
      const conn = await isConnected();
      if (conn.error || !conn.isConnected) return { kind: "unreachable" };

      const allowed = await isAllowed();
      if (!allowed.error && !allowed.isAllowed) return { kind: "revoked" };
    }

    const address = await provider.getAddress();
    if (!isValidStellarAddress(address)) return { kind: "unreachable" };
    const network = await provider.getNetwork();

    return { kind: "ok", address, network };
  } catch {
    return { kind: "unreachable" };
  }
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const isOnline = useOnlineStatus();
  const [state, setState] = useState<WalletState>(INITIAL);
  const stateRef = useRef(state);
  const [accountContextVersion, setAccountContextVersion] = useState(0);
  const watcherRef = useRef<InstanceType<typeof WatchWalletChanges> | null>(
    null,
  );
  const watcherGenerationRef = useRef(0);
  const accountChangeGenerationRef = useRef(0);
  const latestRemoteChangeRef = useRef(0);
  const latestChangeSourceRef = useRef("");
  const channelRef = useRef<ReturnType<typeof subscribeToAccountContext> | null>(null);
  const sourceRef = useRef(`wallet-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`);
  const [linkStatus, setLinkStatus] = useState<LinkStatus>("ok");
  const linkStatusRef = useRef<LinkStatus>("ok");
  // Bumped whenever the link recovers so an older recovery check that is
  // still in flight cannot overwrite the newer result.
  const linkGenerationRef = useRef(0);
  const checkPromiseRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      watcherGenerationRef.current += 1;
      checkPromiseRef.current = null;
    };
  }, []);

  const expectedNetwork = getExpectedStellarNetwork();
  const expectedNetworkLabel = getNetworkLabel(expectedNetwork);
  const isNetworkMismatch =
    state.connected && isStellarNetworkMismatch(state.network, expectedNetwork);
  const connectionStatus: WalletConnectionStatus = !state.connected
    ? "disconnected"
    : linkStatus === "ok"
      ? "connected"
      : linkStatus;

  const setLink = useCallback((next: LinkStatus) => {
    if (next === "ok") linkGenerationRef.current += 1;
    linkStatusRef.current = next;
    setLinkStatus(next);
  }, []);

  const applyAccountChange = useCallback((
    next: WalletState,
    options: { broadcast: boolean; changedAt?: number } = { broadcast: true },
  ) => {
    if (!next.connected) clearAccountBrowserStorage();
    accountChangeGenerationRef.current += 1;
    stateRef.current = next;
    setStreamCacheAccountContext(
      next.connected ? next.address : null,
      next.connected ? next.network : null,
    );
    // Any account change (including a disconnect) supersedes a dropped link
    // and any recovery check still in flight for the previous context.
    checkPromiseRef.current = null;
    setLink("ok");
    setAccountContextVersion((version) => version + 1);
    setState(next);

    if (options.broadcast) {
      const changedAt = options.changedAt ?? Date.now();
      latestRemoteChangeRef.current = Math.max(latestRemoteChangeRef.current, changedAt);
      latestChangeSourceRef.current = sourceRef.current;
      channelRef.current?.publish({
        type: "account-context",
        address: next.address,
        network: next.network,
        connected: next.connected,
        providerId: next.providerId,
        changedAt,
        source: sourceRef.current,
      });
    }
  }, [setLink]);

  /**
   * Marks the session as dropped without clearing it: address, network and
   * accountContextVersion are untouched, so no route guard redirects and no
   * account-scoped data is reset or refetched (#1678).
   */
  const markDropped = useCallback(() => {
    if (!stateRef.current.connected) return;
    if (linkStatusRef.current === "reconnecting") return;
    setLink("dropped");
  }, [setLink]);

  /**
   * Single-flight recovery check. Only one probe runs at a time; every trigger
   * that arrives meanwhile shares its promise. It only reads wallet state — it
   * never replays a request (signing, submission, fetch) that was in flight
   * when the connection dropped.
   */
  const checkConnection = useCallback((): Promise<void> => {
    if (checkPromiseRef.current) return checkPromiseRef.current;
    if (!stateRef.current.connected) return Promise.resolve();
    if (!getOnlineStatus()) {
      markDropped();
      return Promise.resolve();
    }

    const accountGeneration = accountChangeGenerationRef.current;
    const linkGeneration = linkGenerationRef.current;
    if (linkStatusRef.current !== "ok") setLink("reconnecting");

    const run = (async () => {
      const result = await probeWallet(stateRef.current.providerId ?? "freighter");
      if (
        !mountedRef.current ||
        !stateRef.current.connected ||
        accountChangeGenerationRef.current !== accountGeneration ||
        linkGenerationRef.current !== linkGeneration
      ) {
        return;
      }

      if (result.kind === "revoked") {
        // The user removed this app's access in the wallet: an explicit
        // disconnect, so the existing disconnect behaviour applies.
        watcherGenerationRef.current += 1;
        applyAccountChange(DISCONNECTED);
        return;
      }

      if (result.kind === "unreachable" || !getOnlineStatus()) {
        setLink("dropped");
        return;
      }

      const current = stateRef.current;
      if (result.address === current.address && result.network === current.network) {
        setLink("ok");
        return;
      }

      // A different account (or network) came back: treat it as the account
      // switch it is, never as a continuation of the old session.
      applyAccountChange({
        address: result.address,
        network: result.network,
        connected: true,
        error: null,
        loading: false,
        providerId: current.providerId,
      });
    })();

    checkPromiseRef.current = run;
    void run.finally(() => {
      if (checkPromiseRef.current === run) checkPromiseRef.current = null;
    });
    return run;
  }, [applyAccountChange, markDropped, setLink]);

  const connect = (
    address: string,
    network: string,
    providerId: WalletProviderId = "freighter",
  ) => {
    if (!isValidStellarAddress(address)) return;
    // Keep the signing layer and the persisted session in sync with the
    // selected wallet so `tx.ts` signs with the same provider.
    setActiveWalletProviderId(providerId);
    rememberWalletProviderId(providerId);
    applyAccountChange({
      address,
      network,
      connected: true,
      error: null,
      loading: false,
      providerId,
    });
  };

  const disconnect = () => {
    // Invalidate any callback captured by the previous watcher before the
    // disconnected state is exposed to consumers.
    watcherGenerationRef.current += 1;
    const provider = getWalletProvider(
      stateRef.current.providerId ?? "freighter",
    );
    // Release provider listeners/handles (e.g. Albedo's cached account) and
    // forget the remembered provider so the next visit starts clean.
    void provider.disconnect().catch(() => {});
    forgetWalletProviderId();
    applyAccountChange(DISCONNECTED);
  };

  // A remote account change invalidates restore work started by this tab before
  // the message arrived. This is what keeps a delayed Freighter/API result for
  // the previous account from becoming visible again.
  useEffect(() => {
    const subscription = subscribeToAccountContext((message: AccountContextMessage) => {
      if (
        message.source === sourceRef.current ||
        message.changedAt < latestRemoteChangeRef.current ||
        (message.changedAt === latestRemoteChangeRef.current &&
          message.source <= latestChangeSourceRef.current)
      ) return;
      if (message.connected && (!message.address || !isValidStellarAddress(message.address))) return;
      latestRemoteChangeRef.current = message.changedAt;
      latestChangeSourceRef.current = message.source;
      const providerId: WalletProviderId | null = message.connected
        ? isWalletProviderId(message.providerId)
          ? message.providerId
          : (readRememberedWalletProviderId() ?? "freighter")
        : null;
      if (providerId) setActiveWalletProviderId(providerId);
      applyAccountChange(
        message.connected
          ? { address: message.address, network: message.network, connected: true, error: null, loading: false, providerId }
          : DISCONNECTED,
        { broadcast: false, changedAt: message.changedAt },
      );
    });
    channelRef.current = subscription;
    return () => {
      if (channelRef.current === subscription) channelRef.current = null;
      subscription.close();
    };
  }, [applyAccountChange]);

  // Silently restore session if the user already approved this app.
  useEffect(() => {
    let cancelled = false;
    const restoreGeneration = accountChangeGenerationRef.current;

    const finishRestore = () => {
      if (cancelled || accountChangeGenerationRef.current !== restoreGeneration) {
        return;
      }

      setState((prev) => {
        const next = prev.loading ? { ...prev, loading: false } : prev;
        stateRef.current = next;
        return next;
      });
    };

    const restoreError = (error: unknown) => {
      if (cancelled || accountChangeGenerationRef.current !== restoreGeneration) {
        return;
      }

      setState((prev) => {
        const next = {
          ...prev,
          address: null,
          network: null,
          connected: false,
          error: classifyWalletError(error),
          loading: false,
        };
        stateRef.current = next;
        return next;
      });
    };

    // Restore with the wallet that was used last. Freighter stays the default
    // for first-time visitors.
    const restoreProviderId = readRememberedWalletProviderId() ?? "freighter";
    const restoreProvider = getWalletProvider(restoreProviderId);
    setActiveWalletProviderId(restoreProviderId);

    (async () => {
      try {
        const account = await restoreProvider.restore();
        if (!account) {
          finishRestore();
          return;
        }

        if (!isValidStellarAddress(account.address)) {
          restoreError({
            message: `Invalid Stellar address returned by ${restoreProvider.name}`,
          });
          return;
        }

        if (cancelled || accountChangeGenerationRef.current !== restoreGeneration) return;
        applyAccountChange({
          address: account.address,
          network: account.network,
          connected: true,
          error: null,
          loading: false,
          providerId: restoreProviderId,
        });
      } catch (error) {
        // Keep restore silent but expose a recoverable category to consumers.
        restoreError(error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyAccountChange]);

  // Watch for account / network switches inside Freighter. Other providers
  // surface a changed account through their next signing request, so only the
  // extension-based watcher runs here.
  useEffect(() => {
    if (!state.connected || state.providerId !== "freighter") {
      return undefined;
    }

    const generation = ++watcherGenerationRef.current;
    const watcher = new WatchWalletChanges(WALLET_WATCH_INTERVAL_MS);

    watcherRef.current = watcher;

    watcher.watch(({ address, network }) => {
      // A callback from an old watcher must never be allowed to mutate the
      // current wallet state.
      if (watcherGenerationRef.current !== generation) {
        return;
      }

      // An empty/invalid address means the extension is locked, unavailable
      // or has revoked access. Keep the session and report a drop; the probe
      // tells a revocation (→ disconnect) apart from a lock.
      if (!isValidStellarAddress(address)) {
        if (stateRef.current.connected) {
          markDropped();
          void checkConnection();
        }
        return;
      }

      if (
        address !== stateRef.current.address ||
        network !== stateRef.current.network
      ) {
        applyAccountChange({
          address,
          network,
          connected: true,
          error: null,
          loading: false,
          providerId: "freighter",
        });
      }
    });

    // WatchWalletChanges doesn't always fire when the session expires (wallet locked).
    // We actively poll getAddress() which returns an empty string when locked without a popup.
    const pollInterval = setInterval(async () => {
      if (watcherGenerationRef.current !== generation) return;
      try {
        const provider = getWalletProvider(stateRef.current.providerId ?? "freighter");
        const address = await provider.getAddress();
        if (watcherGenerationRef.current !== generation) return;

        if (!isValidStellarAddress(address)) {
          if (stateRef.current.connected) {
            markDropped();
            void checkConnection();
          }
        }
      } catch {
        if (stateRef.current.connected) {
          markDropped();
          void checkConnection();
        }
      }
    }, WALLET_WATCH_INTERVAL_MS);

    return () => {
      // Invalidate the callback before stopping the watcher so even a
      // synchronous/delayed callback cannot update state after cleanup.
      if (watcherGenerationRef.current === generation) {
        watcherGenerationRef.current += 1;
      }

      if (watcherRef.current === watcher) {
        watcherRef.current = null;
      }

      clearInterval(pollInterval);
      watcher.stop();
    };
  }, [applyAccountChange, checkConnection, markDropped, state.connected, state.providerId]);

  useEffect(() => {
    if (!state.connected) return undefined;

    const handleOffline = () => markDropped();
    const handleOnline = () => {
      if (getOnlineStatus()) void checkConnection();
    };
    const handleFocus = () => {
      if (document.visibilityState === "visible") void checkConnection();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void checkConnection();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [checkConnection, markDropped, state.connected]);

  useEffect(() => {
    if (!state.connected) return;
    if (!isOnline) {
      markDropped();
    } else if (linkStatusRef.current !== "ok") {
      void checkConnection();
    }
  }, [checkConnection, isOnline, markDropped, state.connected]);

  return (
    <WalletContext.Provider
      value={{
        ...state,
        accountContextVersion,
        connectionStatus,
        reconnect: checkConnection,
        expectedNetwork,
        expectedNetworkLabel,
        isNetworkMismatch,
        providerId: state.providerId,
        connect,
        disconnect,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be inside <WalletProvider>");
  return ctx;
}
