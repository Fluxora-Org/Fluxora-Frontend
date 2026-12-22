import { useCallback, useEffect, useRef, useState } from "react";
import {
  getStreamsPage,
  StreamsServiceError,
} from "../lib/api/streamsService";
import type { StreamRecord } from "../data/streamRecords";
import { flushPendingStreamRegistration, STREAM_REGISTERED_EVENT } from "../lib/api/registerConfirmedStream";

/**
 * Scope of a paged stream read. `status` is the backend's lowercase value
 * (`"active"` etc.), `sender` scopes the list to the connected wallet's
 * treasury, and `limit` is the requested page size. All three form the "page
 * context": changing any of them restarts paging from page 1.
 */
export interface StreamListQuery {
  status?: string;
  sender?: string;
  limit?: number;
}

/** Information reported after a page is successfully merged. */
export interface StreamListPageInfo {
  /** Number of rows in the page just merged. */
  pageSize: number;
  /** Whether the page was page 1 of a fresh context. */
  firstPage: boolean;
  /** Backend-reported total match count when requested, otherwise `null`. */
  total: number | null;
}

export interface UseStreamListOptions {
  /**
   * When false the hook performs no reads and exposes an empty, non-loading
   * list. Used to keep mock mode on its existing `useTreasury` path.
   */
  enabled?: boolean;
  /** Called after each page is successfully merged (e.g. for announcements). */
  onPageLoaded?: (info: StreamListPageInfo) => void;
}

export interface UseStreamListResult {
  streams: StreamRecord[];
  /** True while the first page of a fresh context (mount or filter change) is in flight. */
  loading: boolean;
  /** True while a `loadMore` page (or a background refetch page) is in flight. */
  loadingMore: boolean;
  /** True when the server returned a cursor, i.e. more pages may exist. */
  hasMore: boolean;
  /** Backend `include_total` count, or `null` when not requested. */
  total: number | null;
  error: Error | null;
  /** Read the next page and append it to the list. */
  loadMore: () => void;
  /**
   * Re-read the list from page 1 without clearing what the user is looking
   * at. Rows the server still returns are updated in place, genuinely new
   * rows are appended, and rows the server no longer returns are dropped
   * once the rebuild reaches the end of the list.
   */
  refetch: () => void;
  /**
   * Retry the read that failed. The failed read never advances the cursor,
   * so this resumes pagination exactly where it stopped.
   */
  retry: () => void;
}

/**
 * Merge one fetched page into an accumulated list without dropping or
 * duplicating entries (issue #1631).
 *
 * - A row already in `base` is replaced in place (its position is kept, its
 *   content refreshed), never added a second time.
 * - Rows the list has not seen are appended after the current tail, which is
 *   where an anchor-based cursor delivers them.
 * - Duplicate ids *within* a page are collapsed to the first occurrence.
 *
 * Pages are applied in fetch order; combined with a cursor that anchors on
 * the last row of the previous page (sort key + unique id) this guarantees
 * that page boundaries neither skip nor repeat a stream even when rows are
 * inserted or deleted between page reads.
 */
export function mergePage(
  base: StreamRecord[],
  page: StreamRecord[],
): StreamRecord[] {
  const pageById = new Map(page.map((s) => [s.id, s]));
  const merged = base.map((s) => pageById.get(s.id) ?? s);
  const known = new Set(base.map((s) => s.id));
  const appended: StreamRecord[] = [];
  const appendedIds = new Set<string>();
  for (const s of page) {
    if (known.has(s.id) || appendedIds.has(s.id)) continue;
    appendedIds.add(s.id);
    appended.push(s);
  }
  return appended.length > 0 ? [...merged, ...appended] : merged;
}

export function useStreamList(
  query: StreamListQuery,
  options: UseStreamListOptions = {},
): UseStreamListResult {
  const { enabled = true, onPageLoaded } = options;
  const status = query.status;
  const sender = query.sender;
  const limit = query.limit;

  const [streams, setStreams] = useState<StreamRecord[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  /** Cursor for the next page; only advanced by a successful read. */
  const cursorRef = useRef<string | null>(null);
  const streamsRef = useRef<StreamRecord[]>([]);
  /**
   * State of an in-flight position-preserving refetch: the list seeded from
   * what the user currently sees plus the ids re-read so far. While it is
   * non-null, page-1 reads swap the visible list and later pages accumulate
   * off-screen until the rebuild completes.
   */
  const pendingRef = useRef<{ list: StreamRecord[]; seen: Set<string> } | null>(
    null,
  );
  /** Bumped whenever the filter context changes; stale reads are abandoned. */
  const epochRef = useRef(0);
  const onPageLoadedRef = useRef(onPageLoaded);
  onPageLoadedRef.current = onPageLoaded;

  const commit = useCallback((next: StreamRecord[]) => {
    streamsRef.current = next;
    setStreams(next);
  }, []);

  const loadPage = useCallback(
    async (cursor: string | null) => {
      if (!enabled) return;

      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const { signal } = controller;
      const epoch = epochRef.current;
      const isBackgroundPageOne = pendingRef.current !== null;

      if (cursor === null && !isBackgroundPageOne) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }
      setError(null);

      try {
        const page = await getStreamsPage(
          { limit, cursor, status, sender, includeTotal: true },
          { signal },
        );
        if (cursor === null) {
          // Retry any queued backend registration before the list read so the
          // newly created stream is visible immediately (write-fence pin is
          // attached by fetchStreams to follow-up reads).
          await flushPendingStreamRegistration({ signal });
        }
        const data = await fetchStreams(filters, signal, cursor);
        if (epoch !== epochRef.current || signal.aborted) return;

        const records = page.streams;
        // Advance the cursor only on success: a failed read is retried with
        // the same cursor, so no page is skipped and none is read twice.
        cursorRef.current = page.nextCursor;
        setHasMore(page.hasMore);
        if (page.total !== undefined) setTotal(page.total);

        const pending = pendingRef.current;
        if (pending && cursor === null) {
          // Page 1 of a refetch: refresh what is on screen in place, keep
          // every row the user already has, append genuinely new rows.
          const merged = mergePage(pending.list, records);
          for (const s of records) pending.seen.add(s.id);
          pendingRef.current = { list: merged, seen: pending.seen };
          commit(merged);
        } else if (pending) {
          // Continuation of a refetch: accumulate off-screen; the visible
          // list is swapped wholesale when the rebuild completes.
          const merged = mergePage(pending.list, records);
          for (const s of records) pending.seen.add(s.id);
          pendingRef.current = { list: merged, seen: pending.seen };
        } else if (cursor === null) {
          commit(records);
        } else {
          commit(mergePage(streamsRef.current, records));
        }

        if (!page.hasMore && pendingRef.current) {
          // Refetch finished: drop rows the server no longer returns.
          const finished = pendingRef.current;
          pendingRef.current = null;
          commit(finished.list.filter((s) => finished.seen.has(s.id)));
        }

        setLoading(false);
        setLoadingMore(false);
        onPageLoadedRef.current?.({
          pageSize: records.length,
          firstPage: cursor === null,
          total: page.total ?? null,
        });
      } catch (err) {
        if (
          epoch !== epochRef.current ||
          signal.aborted ||
          (err as Error | undefined)?.name === "AbortError"
        ) {
          return;
        }

        // Scope-mismatch recovery: reusing a cursor with different filters is
        // rejected with HTTP 400. Restart the whole list at page 1 rather than
        // surfacing an error — there is no stale state left to reconcile.
        if (
          cursor !== null &&
          err instanceof StreamsServiceError &&
          err.kind === "http" &&
          err.status === 400
        ) {
          pendingRef.current = null;
          cursorRef.current = null;
          streamsRef.current = [];
          setStreams([]);
          setHasMore(false);
          setLoadingMore(false);
          void loadPage(null);
          return;
        }

        // The cursor was not advanced, so `retry` resumes mid-list and the
        // user's position is untouched by the failure.
        setError(err instanceof Error ? err : new Error(String(err)));
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [enabled, limit, status, sender, commit],
  );

  // Fresh context: mount or filter/account/page-size change. Reset everything
  // and read page 1. Aborts any in-flight page from the previous context.
  useEffect(() => {
    epochRef.current += 1;
    cursorRef.current = null;
    pendingRef.current = null;
    streamsRef.current = [];
    setStreams([]);
    setHasMore(false);
    setTotal(null);
    setLoadingMore(false);
    setError(null);

    if (!enabled) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    void loadPage(null);
    return () => controllerRef.current?.abort();
  }, [loadPage, commit, enabled]);

  // A position-preserving refetch rebuilds the whole list, so it drains its
  // remaining pages automatically. Normal list growth stays manual (Load more).
  useEffect(() => {
    if (
      pendingRef.current &&
      hasMore &&
      !loading &&
      !loadingMore &&
      !error
    ) {
      void loadPage(cursorRef.current);
    }
  }, [hasMore, loading, loadingMore, error, loadPage]);

  const loadMore = useCallback(() => {
    if (!enabled || loading || loadingMore || !hasMore) return;
    void loadPage(cursorRef.current);
  }, [enabled, loading, loadingMore, hasMore, loadPage]);

  const refetch = useCallback(() => {
    if (!enabled) return;
    if (pendingRef.current) return; // a rebuild is already reconciling
    pendingRef.current = { list: streamsRef.current, seen: new Set() };
    setError(null);
    void loadPage(null);
  }, [enabled, loadPage]);

  useEffect(() => {
    const onRegistered = () => refetch();
    window.addEventListener(STREAM_REGISTERED_EVENT, onRegistered);
    return () => window.removeEventListener(STREAM_REGISTERED_EVENT, onRegistered);
  }, [refetch]);

  const retry = useCallback(() => {
    if (!enabled) return;
    void loadPage(cursorRef.current);
  }, [enabled, loadPage]);

  return {
    streams,
    loading,
    loadingMore,
    hasMore,
    total,
    error,
    loadMore,
    refetch,
    retry,
  };
}
