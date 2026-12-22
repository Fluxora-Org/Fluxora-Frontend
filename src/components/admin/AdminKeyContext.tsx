import React, { createContext, useCallback, useContext, useMemo, useState } from "react";

export interface AdminKeyContextValue {
  adminKey: string;
  hasAdminKey: boolean;
  setAdminKey: (key: string) => void;
  clearAdminKey: () => void;
}

const AdminKeyContext = createContext<AdminKeyContextValue | undefined>(undefined);

export interface AdminKeyProviderProps {
  children: React.ReactNode;
  initialKey?: string;
}

/**
 * Minimal shared operator admin-key context.
 *
 * The key is held strictly in React memory (never written to localStorage or
 * sessionStorage) and cleared when the page reloads or the operator signs out.
 */
export const AdminKeyProvider: React.FC<AdminKeyProviderProps> = ({
  children,
  initialKey = "",
}) => {
  const [adminKey, setAdminKeyState] = useState<string>(initialKey);

  const setAdminKey = useCallback((key: string) => {
    setAdminKeyState(key.trim());
  }, []);

  const clearAdminKey = useCallback(() => {
    setAdminKeyState("");
  }, []);

  const value = useMemo<AdminKeyContextValue>(
    () => ({
      adminKey,
      hasAdminKey: adminKey.length > 0,
      setAdminKey,
      clearAdminKey,
    }),
    [adminKey, setAdminKey, clearAdminKey],
  );

  return (
    <AdminKeyContext.Provider value={value}>{children}</AdminKeyContext.Provider>
  );
};

export function useAdminKey(): AdminKeyContextValue {
  const ctx = useContext(AdminKeyContext);
  if (!ctx) {
    throw new Error("useAdminKey must be used within an AdminKeyProvider");
  }
  return ctx;
}
