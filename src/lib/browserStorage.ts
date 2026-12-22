type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const ACCOUNT_BROWSER_STORAGE_CLEARED_EVENT =
  "fluxora:account-browser-storage-cleared";

export const LOCALE_STORAGE_KEY = "fluxora:locale";
export const SHORTCUTS_DISABLED_KEY = "FLUXORA_SHORTCUTS_DISABLED";
export const ALERTS_STORAGE_KEY = "fluxora.stream-alerts.enabled";
export const COMMAND_PALETTE_RECENTS_STORAGE_KEY =
  "fluxora_command_palette_recents";

/** Non-sensitive preference keys preserved when account data is cleared. */
export const PREFERENCE_STORAGE_KEYS: readonly string[] = [
  LOCALE_STORAGE_KEY,
  SHORTCUTS_DISABLED_KEY,
  ALERTS_STORAGE_KEY,
  COMMAND_PALETTE_RECENTS_STORAGE_KEY,
  "theme",
  "easy-read-font",
  "theme:custom",
  "fluxora:treasury:heatmap-view",
  "fluxora:treasury:sankey-view",
  "fluxora:treasury:widget-layout",
  "toast-sound",
  "pwa-banner-dismissed",
  "fluxora_onboarding_progress",
  "fluxora_onboarding_dismissed",
];

const fallbackValues = new WeakMap<object, Map<string, string>>();

function getFallbackValues(storage: object): Map<string, string> {
  let values = fallbackValues.get(storage);
  if (!values) {
    values = new Map<string, string>();
    fallbackValues.set(storage, values);
  }
  return values;
}

export function readBrowserStorage(
  key: string,
  storage: Pick<Storage, "getItem"> | null,
): string | null {
  if (!storage) return null;

  const values = getFallbackValues(storage);

  try {
    const value = storage.getItem(key);
    return value ?? values.get(key) ?? null;
  } catch {
    return values.get(key) ?? null;
  }
}

/**
 * Writes `value` to storage. Returns true only when the write reached the
 * real storage; on failure (quota, blocked site data) the value is kept in an
 * in-memory fallback for this page's lifetime and false is returned.
 */
export function writeBrowserStorage(
  key: string,
  value: string,
  storage: StorageLike | null,
): boolean {
  if (!storage) return false;

  try {
    storage.setItem(key, value);
    getFallbackValues(storage).delete(key);
    return true;
  } catch {
    getFallbackValues(storage).set(key, value);
    return false;
  }
}

/** Removes `key` from storage. Returns true only when the removal reached the real storage. */
export function removeBrowserStorage(
  key: string,
  storage: Pick<Storage, "removeItem"> | null,
): boolean {
  if (!storage) return false;

  getFallbackValues(storage).delete(key);

  try {
    storage.removeItem(key);
    getFallbackValues(storage).delete(key);
    return true;
  } catch {
    getFallbackValues(storage).delete(key);
    return false;
  }
}

/**
 * Returns `window[name]`, or null when there is no window or when merely
 * accessing the property throws — browsers throw a SecurityError there when
 * site data is blocked.
 */
export function getBrowserStorage(
  name: "localStorage" | "sessionStorage",
): Storage | null {
  if (typeof window === "undefined") return null;

  try {
    return window[name] ?? null;
  } catch {
    return null;
  }
}

/** Clear account/session data when a wallet disconnects, preserving preferences. */
export function clearAccountBrowserStorage(): void {
  const local = getBrowserStorage("localStorage");
  const session = getBrowserStorage("sessionStorage");
  try {
    session?.clear();
  } catch {
    // Storage can be blocked by browser policy.
  }
  if (!local) return;
  const sensitiveKeys = new Set([
    "fluxora_offline_queue",
    "fluxora_pending_stream_tx",
    "fluxora_optimistic_operations",
    // Legacy key no longer written; kept so disconnect purges old data.
    "fluxora.recent-created-streams",
    "fluxora_address_book",
    // Legacy keys from the pre-WebAuthn local security gate. The gate now
    // keeps credential and PIN-verifier state in memory only; these keys are
    // still cleared so old plaintext PINs are purged from existing browsers.
    "fluxora_backup_pin",
    "fluxora_biometric_enrolled",
    "fluxora_security_gate_enabled",
    "fluxora-share-workspaces",
    "fluxora:session-recovery",
  ]);
  try {
    const keys = Array.from({ length: local.length }, (_, index) => local.key(index))
      .filter((key): key is string => Boolean(key));
    for (const key of keys) {
      if (sensitiveKeys.has(key)) {
        removeBrowserStorage(key, local);
      } else if (
        key.startsWith("fluxora:session-recovery:v1:") ||
        key.startsWith("fluxora_streams_session_v2_")
      ) {
        local.removeItem(key);
      }
    }
  } catch {
    // Best effort: preserve the disconnect path if storage is unavailable.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(ACCOUNT_BROWSER_STORAGE_CLEARED_EVENT));
  }
}

/**
 * Whether writes are actually reaching storage: "unknown" until the first
 * write, then the outcome of the most recent one.
 */
export type StorageWriteStatus = "unknown" | "available" | "unavailable";

/**
 * Creates a small observable of storage write outcomes, shaped for React's
 * useSyncExternalStore. Feature modules own an instance and `record` the
 * result of each of their writes, so UI can reflect real storage state.
 */
export function createStorageWriteStatus() {
  let status: StorageWriteStatus = "unknown";
  const listeners = new Set<() => void>();

  const set = (next: StorageWriteStatus) => {
    if (next === status) return;
    status = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: (): StorageWriteStatus => status,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    record(succeeded: boolean): void {
      set(succeeded ? "available" : "unavailable");
    },
    reset(): void {
      set("unknown");
    },
  };
}

export const MAX_COMMAND_PALETTE_RECENTS = 5;

/** Read stored recent command palette item IDs (up to MAX_COMMAND_PALETTE_RECENTS). */
export function getRecentPaletteItemIds(
  storage: Pick<Storage, "getItem"> | null = getBrowserStorage("localStorage"),
): string[] {
  const raw = readBrowserStorage(COMMAND_PALETTE_RECENTS_STORAGE_KEY, storage);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((id): id is string => typeof id === "string")
        .slice(0, MAX_COMMAND_PALETTE_RECENTS);
    }
  } catch {
    // Return empty on corrupt storage
  }
  return [];
}

/** Record a recently used palette item ID in MRU order. */
export function saveRecentPaletteItemId(
  id: string,
  storage: StorageLike | null = getBrowserStorage("localStorage"),
): void {
  if (!id) return;
  const current = getRecentPaletteItemIds(storage as Storage);
  const updated = [id, ...current.filter((existing) => existing !== id)].slice(
    0,
    MAX_COMMAND_PALETTE_RECENTS,
  );
  writeBrowserStorage(
    COMMAND_PALETTE_RECENTS_STORAGE_KEY,
    JSON.stringify(updated),
    storage,
  );
}

/** Clear recently used palette item IDs from storage. */
export function clearRecentPaletteItemIds(
  storage: Pick<Storage, "removeItem"> | null = getBrowserStorage("localStorage"),
): void {
  removeBrowserStorage(COMMAND_PALETTE_RECENTS_STORAGE_KEY, storage);
}
