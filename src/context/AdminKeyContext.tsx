import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

interface AdminKeyContextValue {
  adminKey: string;
  setAdminKey: (key: string) => void;
  clearAdminKey: () => void;
}

const AdminKeyContext = createContext<AdminKeyContextValue | null>(null);

export function AdminKeyProvider({ children }: { children: ReactNode }) {
  const [adminKey, setAdminKeyState] = useState("");

  const value = useMemo<AdminKeyContextValue>(
    () => ({
      adminKey,
      setAdminKey: (key: string) => setAdminKeyState(key.trim()),
      clearAdminKey: () => setAdminKeyState(""),
    }),
    [adminKey],
  );

  return (
    <AdminKeyContext.Provider value={value}>
      {children}
    </AdminKeyContext.Provider>
  );
}

export function useAdminKey(): AdminKeyContextValue {
  const value = useContext(AdminKeyContext);
  if (!value) {
    throw new Error("useAdminKey must be used inside AdminKeyProvider");
  }
  return value;
}
