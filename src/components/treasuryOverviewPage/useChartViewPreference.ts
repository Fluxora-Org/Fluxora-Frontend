import { useCallback, useState } from "react";
import {
  getBrowserStorage,
  readBrowserStorage,
  writeBrowserStorage,
} from "../../lib/browserStorage";

/**
 * Persists a chart's active view mode in `localStorage` via
 * `src/lib/browserStorage.ts`.
 *
 * Performs a lazy initial read inside `useState` so the stored view renders on
 * the very first pass without flashing the default view. Falls back safely to
 * `defaultView` when browser storage is unavailable, blocked, or contains an
 * unrecognized value.
 */
export function useChartViewPreference<T extends string>(
  storageKey: string,
  defaultView: T,
  allowedViews?: readonly T[],
): [T, (next: T) => void] {
  const [view, setViewState] = useState<T>(() => {
    const saved = readBrowserStorage(
      storageKey,
      getBrowserStorage("localStorage"),
    );
    if (!saved) return defaultView;
    if (allowedViews && !allowedViews.includes(saved as T)) {
      return defaultView;
    }
    return saved as T;
  });

  const setView = useCallback(
    (next: T) => {
      setViewState(next);
      writeBrowserStorage(storageKey, next, getBrowserStorage("localStorage"));
    },
    [storageKey],
  );

  return [view, setView];
}
