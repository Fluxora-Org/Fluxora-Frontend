import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useWallet } from "./Walletcontext";
import {
  clearSession,
  createSession,
  getSessionState,
  refreshSession,
  subscribeSession,
  type BackendSessionState,
  type SessionErrorInfo,
  type SessionRole,
} from "../../lib/api/session";

export interface BackendSessionContextType {
  status: BackendSessionState["status"];
  token: string | null;
  /** Role actually granted by the backend (may differ from requestedRole). */
  role: SessionRole | null;
  requestedRole: SessionRole;
  address: string | null;
  expiresAt: number | null;
  error: SessionErrorInfo | null;
  retryAfterSeconds: number | null;
  isAuthenticated: boolean;
  setRequestedRole: (role: SessionRole) => void;
  refresh: () => Promise<void>;
  retry: () => Promise<void>;
  clear: () => void;
}

const BackendSessionContext = createContext<BackendSessionContextType | undefined>(
  undefined,
);

export interface BackendSessionProviderProps {
  children: ReactNode;
  /** Explicit role override; defaults to viewer for every new wallet context. */
  initialRole?: SessionRole;
}

export function BackendSessionProvider({
  children,
  initialRole = "viewer",
}: BackendSessionProviderProps) {
  const wallet = useWallet();
  const session = useSyncExternalStore(
    subscribeSession,
    getSessionState,
    getSessionState,
  );
  const [requestedRole, setRequestedRoleState] = useState<SessionRole>(
    initialRole === "operator" ? "operator" : "viewer",
  );
  const previousIdentityRef = useRef<string | null>(null);
  const hasEstablishedIdentityRef = useRef(false);

  const connectedAddress =
    wallet.connected && wallet.address ? wallet.address : null;
  const identityKey = connectedAddress
    ? `${wallet.network ?? ""}|${connectedAddress}`
    : null;

  useEffect(() => {
    if (identityKey !== previousIdentityRef.current) {
      previousIdentityRef.current = identityKey;
      if (
        hasEstablishedIdentityRef.current &&
        requestedRole !== "viewer"
      ) {
        clearSession();
        setRequestedRoleState("viewer");
        return;
      }
      if (identityKey !== null) {
        hasEstablishedIdentityRef.current = true;
      }
    }

    if (!connectedAddress) {
      clearSession();
      return;
    }

    const controller = new AbortController();
    // Drop the previous token and abort its in-flight requests before the new
    // wallet context establishes its own session.
    clearSession();
    void createSession({
      address: connectedAddress,
      role: requestedRole,
      signal: controller.signal,
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      // Failure state is recorded in the session store; never auto-retry.
    });

    return () => {
      controller.abort();
      clearSession();
    };
  }, [connectedAddress, identityKey, requestedRole]);

  const setRequestedRole = useCallback((role: SessionRole) => {
    setRequestedRoleState(role === "operator" ? "operator" : "viewer");
  }, []);

  const refresh = useCallback(async () => {
    await refreshSession();
  }, []);

  const retry = useCallback(async () => {
    if (!connectedAddress) {
      clearSession();
      return;
    }
    try {
      await createSession({ address: connectedAddress, role: requestedRole });
    } catch {
      // Failure state is already exposed through context.
    }
  }, [connectedAddress, requestedRole]);

  const clear = useCallback(() => {
    clearSession();
  }, []);

  const value = useMemo<BackendSessionContextType>(
    () => ({
      status: session.status,
      token: session.token,
      role: session.role,
      requestedRole,
      address: session.address,
      expiresAt: session.expiresAt,
      error: session.error,
      retryAfterSeconds: session.retryAfterSeconds,
      isAuthenticated: session.status === "authenticated" && session.token !== null,
      setRequestedRole,
      refresh,
      retry,
      clear,
    }),
    [clear, refresh, requestedRole, retry, session, setRequestedRole],
  );

  return (
    <BackendSessionContext.Provider value={value}>
      {children}
    </BackendSessionContext.Provider>
  );
}

export function useBackendSession(): BackendSessionContextType {
  const context = useContext(BackendSessionContext);
  if (!context) {
    throw new Error(
      "useBackendSession must be used inside <BackendSessionProvider>",
    );
  }
  return context;
}

export const useBackendSessionContext = useBackendSession;
