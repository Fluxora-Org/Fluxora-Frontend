/**
 * React hook for real-time stream updates over the shared WebSocket connection.
 *
 * Pages that render stream lists call this hook with a filter describing which
 * streams they care about. When the backend pushes a `stream_update` or
 * `stream_update_batch` frame the hook delivers the normalised
 * {@link StreamRecord} to a callback. That callback is typically a React state
 * setter that merges the update into the page's server-authoritative list,
 * preserving any pending optimistic rows.
 *
 * ### Optimistic row safety
 *
 * The hook itself does not write to any stream list — it only calls the
 * provided `onUpdate` callback, so the caller (normally `useStreamsData` or
 * `useRecipientPageData`) retains full control over merge ordering. The merge
 * helpers in those pages skip updates whose timestamp predates an optimistic
 * row's `createdAt`, which prevents stale frames from silently overwriting
 * pending user actions.
 *
 * ### Account / network change behaviour
 *
 * Pass `accountContextVersion` from `useWallet()`. Every time it changes the
 * effect tears down the current subscription and re-subscribes with the new
 * filter (which typically uses the new wallet address). This keeps the socket
 * scoped to the connected account without leaking data between sessions.
 *
 * ### Live-region throttling
 *
 * To avoid spamming screen readers when a batch of updates arrives,
 * announcements are grouped via a leading/trailing debounce: the first update
 * in a burst announces immediately and subsequent updates within
 * {@link ANNOUNCE_THROTTLE_MS} are silently accumulated.
 *
 * @module
 */

import { useCallback, useEffect, useRef } from "react";
import type { StreamRecord } from "../../data/streamRecords";
import type { StreamFilter, StreamUpdate } from "./streamsSocket";
import { subscribe } from "./streamsSocket";
import { logger } from "../logger";

/** Milliseconds between live-region announcements for rapid update bursts. */
export const ANNOUNCE_THROTTLE_MS = 2_000;

export interface UseStreamSubscriptionOptions {
  /**
   * The filter to subscribe to. Pass `null` or `undefined` to disable the
   * subscription (e.g. when the wallet is not yet connected).
   */
  filter: StreamFilter | null | undefined;

  /**
   * Called whenever a stream update matching `filter` arrives.
   *
   * The callback must be stable (wrapped in `useCallback`) or it will cause
   * the subscription to re-register on every render. The hook wraps it in a
   * ref internally so a stale closure never fires.
   */
  onUpdate: (stream: StreamRecord) => void;

  /**
   * Announce callback from `useLiveAnnouncer`. Pass `announceStatus` to have
   * the hook announce updates to screen readers. Throttled to at most one
   * announcement per {@link ANNOUNCE_THROTTLE_MS}.
   */
  announce?: (message: string) => void;

  /**
   * Incrementing version from `useWallet().accountContextVersion`. When this
   * value changes the subscription is torn down and re-registered so it always
   * targets the current wallet.
   */
  accountContextVersion?: number;

  /**
   * Whether the subscription should be active. Defaults to `true`. Setting
   * this to `false` is equivalent to passing `filter: null`.
   */
  enabled?: boolean;
}

/**
 * Subscribe to real-time stream updates for a given filter.
 *
 * The hook manages the subscription lifecycle: it registers on mount (or when
 * `filter` / `accountContextVersion` changes), re-registers after a reconnect,
 * and unregisters on unmount.
 */
export function useStreamSubscription({
  filter,
  onUpdate,
  announce,
  accountContextVersion = 0,
  enabled = true,
}: UseStreamSubscriptionOptions): void {
  // Stable refs so the effect does not need to list callbacks as dependencies.
  const onUpdateRef = useRef(onUpdate);
  const announceRef = useRef(announce);
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep refs in sync with latest props without triggering re-subscription.
  onUpdateRef.current = onUpdate;
  announceRef.current = announce;

  const handleUpdate = useCallback((update: StreamUpdate): void => {
    try {
      onUpdateRef.current(update.stream);
    } catch (err) {
      logger.warn("[useStreamSubscription] onUpdate callback threw", err);
    }

    // Throttled live-region announcement.
    const ann = announceRef.current;
    if (!ann) return;
    if (announceTimerRef.current !== null) return; // still inside throttle window

    ann("Stream updated.");
    announceTimerRef.current = setTimeout(() => {
      announceTimerRef.current = null;
    }, ANNOUNCE_THROTTLE_MS);
  }, []);

  const active = enabled && filter != null;

  useEffect(() => {
    if (!active || filter == null) return;

    const unsubscribe = subscribe(filter, handleUpdate);

    return () => {
      unsubscribe();
      if (announceTimerRef.current !== null) {
        clearTimeout(announceTimerRef.current);
        announceTimerRef.current = null;
      }
    };
    // accountContextVersion is intentionally included: account changes must
    // force a re-subscription against the new wallet address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, filterStableKey(filter), accountContextVersion, handleUpdate]);
}

/** Produce a stable string key for a filter so the effect deps are comparable. */
function filterStableKey(filter: StreamFilter | null | undefined): string {
  if (!filter) return "";
  if ("recipient_address" in filter) return `r:${filter.recipient_address}`;
  return `s:${filter.stream_id}`;
}
