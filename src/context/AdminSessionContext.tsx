import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useWallet } from "../components/wallet-connect/Walletcontext";

export interface AdminSessionContextValue {
  /** In-memory admin API key for the current tab session. Never persisted. */
  adminKey: string | null;
  hasAdminKey: boolean;
  /** Optional reason shown on the locked screen (e.g. 401/403 or manual lock). */
  lockReason: string | null;
  setAdminKey: (key: string) => void;
  lock: (reason?: string | null) => void;
}

const DEFAULT_ADMIN_SESSION: AdminSessionContextValue = {
  adminKey: null,
  hasAdminKey: false,
  lockReason: null,
  setAdminKey: () => {},
  lock: () => {},
};

const AdminSessionContext = createContext<AdminSessionContextValue>(
  DEFAULT_ADMIN_SESSION,
);

export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const { connected } = useWallet();
  const [adminKey, setAdminKeyState] = useState<string | null>(null);
  const [lockReason, setLockReason] = useState<string | null>(null);
  const wasConnectedRef = useRef(connected);

  const setAdminKey = useCallback((key: string) => {
    const trimmed = key.trim();
    if (!trimmed) return;
    setAdminKeyState(trimmed);
    setLockReason(null);
  }, []);

  const lock = useCallback((reason?: string | null) => {
    setAdminKeyState(null);
    setLockReason(reason ?? null);
  }, []);

  // Clear the in-memory admin key whenever the wallet disconnects.
  useEffect(() => {
    if (wasConnectedRef.current && !connected) {
      setAdminKeyState(null);
      setLockReason(null);
    }
    wasConnectedRef.current = connected;
  }, [connected]);

  return (
    <AdminSessionContext.Provider
      value={{
        adminKey,
        hasAdminKey: adminKey !== null && adminKey.length > 0,
        lockReason,
        setAdminKey,
        lock,
      }}
    >
      {children}
    </AdminSessionContext.Provider>
  );
}

export function useAdminSession(): AdminSessionContextValue {
  return useContext(AdminSessionContext);
}
