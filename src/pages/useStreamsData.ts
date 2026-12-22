/**
 * useStreamsData
 *
 * Data + filter hook for the Streams page.  Extracted from Streams.tsx so the
 * data-loading, filter derivation, pagination, and session-recovery concerns
 * live in one testable unit without carrying any JSX.
 *
 * Covers:
 *  - useTreasury data fetch + optimistic overlay
 *  - Stale optimistic-operation reconciliation on mount
 *  - Filter state (status / search / sort)
 *  - visibleStreams + paginatedStreams derivation
 *  - Pagination state with automatic page-clamp
 *  - Summary metrics (activeStreams, monthlyOutflow, withdrawableNow, nextUnlock)
 *  - Zero-accrual banner flags
 *  - Session recovery (read / write / restore / discard)
 *  - Live announcement debounce
 *  - Rollback toast edge-case tracking
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTreasury } from "../components/treasuryOverviewPage/useTreasury";
import {
  useStreamList,
  type StreamListPageInfo,
} from "../hooks/useStreamList";
import { isMockMode } from "../lib/api/streamsService";
import { useOptimisticStreams } from "../hooks/useOptimisticStreams";
import {
  clearResolved as clearResolvedOptimistic,
  getPendingOperations as getPendingOptimistic,
  resolveByTxHash as resolveOptimisticByTxHash,
} from "../lib/optimisticTransactions";
import { getTransactionStatus } from "../lib/stellar/tx";
import { sortStreams, type StreamSortMode } from "../lib/streamSorting";
import { useLiveAnnouncer } from "../hooks/useLiveAnnouncer";
import { useWallet } from "../components/wallet-connect/Walletcontext";
import {
  readStreamsSession,
  writeStreamsSession,
  clearStreamsSession,
  isDraftMeaningful,
  isFilterSnapshotMeaningful,
  type StreamsSessionSnapshot,
  type StreamDraftSnapshot,
} from "../lib/streamsSessionRecovery";
import type { StreamRecord, StreamStatus } from "../data/streamRecords";
import { useI18n } from "../i18n";
import { MAX_LOADING_RETRIES } from "../components/Skeleton";
import type { SessionRecoveryBannerState } from "../components/SessionRecoveryBanner";
import { shouldShowZeroAccrualBanner } from "../lib/zeroAccrualBannerCondition";
import { useStreamSubscription } from "../lib/realtime/useStreamSubscription";
import { getSnapshot as getOptimisticSnapshot } from "../lib/optimisticTransactions";

// ─── Constants (duplicated here so hook is self-contained) ───────────────────
export type StatusFilter = "All" | StreamStatus;

export const STATUS_FILTERS: StatusFilter[] = [
  "All",
  "Active",
  "Paused",
  "Completed",
];
export const SORT_OPTIONS: StreamSortMode[] = ["recent", "name", "rate"];

const FILTER_ANNOUNCEMENT_DELAY_MS = 300;
const SESSION_AUTOSAVE_DEBOUNCE_MS = 500;
const SESSION_SAVED_PULSE_MS = 600;
const SESSION_RESTORED_AUTO_HIDE_MS = 5000;
const SESSION_START_FRESH_AUTO_HIDE_MS = 3000;

// ─── Public shape returned by the hook ──────────────────────────────────────

export interface StreamsDataResult {
  // ── Raw + merged stream lists ──────────────────────────────────────────────
  /** All streams from server + optimistic overlay. */
  streams: StreamRecord[];
  /** Number of locally-pending optimistic operations. */
  pendingCount: number;
  /** Number of rolled-back optimistic operations. */
  rolledBackCount: number;

  // ── Async state from useTreasury ──────────────────────────────────────────
  loading: boolean;
  error: string | null;
  errorCode?: string | null;
  errorRequestId?: string | null;
  retryCount: number;
  refetch: () => void;
  /**
   * Retry the read that failed. In live mode this resumes paging from the
   * cursor that failed (preserving already-loaded rows); in mock mode it
   * delegates to the treasury refetch.
   */
  retry: () => void;
  /** Refetch that also cancels any previously in-flight request. */
  refetchStreams: () => void;
  /** true when error should be hidden (AbortError from stale request). */
  isAbortError: boolean;

  // ── Filter / sort state ───────────────────────────────────────────────────
  statusFilter: StatusFilter;
  setStatusFilter: (v: StatusFilter) => void;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  sortBy: StreamSortMode;
  setSortBy: (v: StreamSortMode) => void;
  /** Human-readable labels keyed by StatusFilter value. */
  filterLabels: Record<StatusFilter, string>;

  // ── Derived streams ───────────────────────────────────────────────────────
  /** Filtered + sorted result (all pages). */
  visibleStreams: StreamRecord[];
  /** Current page slice of visibleStreams. */
  paginatedStreams: StreamRecord[];

  // ── Pagination state ──────────────────────────────────────────────────────
  currentPage: number;
  setCurrentPage: (p: number) => void;
  itemsPerPage: number;
  setItemsPerPage: (n: number) => void;

  // ── Paged loading (live mode) ─────────────────────────────────────────────
  /** True when the list is paged server-side (live) rather than sliced (mock). */
  pagedMode: boolean;
  /** True when the backend reported another page is available. */
  hasMore: boolean;
  /** True while a Load-more page is in flight. */
  loadingMore: boolean;
  /** Backend `include_total` count in live mode; loaded count in mock mode. */
  totalCount: number | null;
  /** Read the next page in live mode; a no-op in mock mode. */
  loadMore: () => void;

  // ── Summary metrics ───────────────────────────────────────────────────────
  activeStreams: StreamRecord[];
  monthlyOutflow: number;
  withdrawableNow: number;
  /** ISO date string of the soonest next unlock, or undefined. */
  nextUnlock: string | undefined;

  // ── Display flags ─────────────────────────────────────────────────────────
  hasStreams: boolean;
  showEmptyState: boolean;
  showZeroAccrual: boolean;
  zeroAccrualReason: "rate-zero" | "cliff";
  /** The id of the stream whose card should be expanded by default. */
  effectiveExpandedId: string | undefined;

  // ── Card UI state ─────────────────────────────────────────────────────────
  expandedStreamId: string;
  setExpandedStreamId: (id: string) => void;
  selectedStreamId: string;
  setSelectedStreamId: (id: string) => void;

  // ── Session recovery ──────────────────────────────────────────────────────
  bannerState: SessionRecoveryBannerState | null;
  detectedSnapshot: StreamsSessionSnapshot | null;
  liveDraft: StreamDraftSnapshot | null;
  setLiveDraft: (d: StreamDraftSnapshot | null) => void;
  restoredDraft: StreamDraftSnapshot | null;
  setRestoredDraft: (d: StreamDraftSnapshot | null) => void;
  recentlySaved: boolean;
  /** Whether the wallet identity used for recovery still matches current wallet. */
  recoveryIdentityMatches: boolean;
  walletAddress: string | null;
  handleRestoreSession: () => void;
  handleStartFreshSession: () => void;
  handleDismissSessionBanner: () => void;
  handleResumeDraft: () => void;
  /** Call when the user directly interacts with the page while a banner is pending. */
  resolveSessionOnInteraction: () => void;

  // ── ARIA / announcements ──────────────────────────────────────────────────
  announcement: string;
  alertAnnouncement: string;

  // ── Cleared optimistic state ──────────────────────────────────────────────
  clearResolvedOptimisticOps: () => void;
}

// ────────────────────────────────────────────────────────────────────────────
// Hook implementation
// ────────────────────────────────────────────────────────────────────────────

export function useStreamsData(): StreamsDataResult {
  const { announcement, alertAnnouncement, announce, announceStatus } = useLiveAnnouncer();
  const { t } = useI18n();
  const wallet = useWallet();
  const walletAddress = wallet.address?.trim() ?? "";

  // ── Filter / sort state ────────────────────────────────────────────────────
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<StreamSortMode>("recent");

  // ── Pagination state ───────────────────────────────────────────────────────
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // ── Server data ────────────────────────────────────────────────────────────
  // Two sources, one active at a time. Mock mode keeps the original whole-list
  // `useTreasury` fetch; live mode pages through the backend cursor API via
  // `useStreamList`, scoped to the connected wallet (`sender`) and the status
  // filter, requesting `itemsPerPage` rows at a time. Whichever source is
  // inactive is kept inert so the page never issues duplicate requests.
  const useMocks = isMockMode();
  const liveReadsEnabled = !useMocks && !wallet.loading && walletAddress.length > 0;

  const handlePageLoaded = useCallback(
    ({ pageSize, firstPage, total }: StreamListPageInfo) => {
      const noun = pageSize === 1 ? "stream" : "streams";
      if (firstPage) {
        announce(
          total !== null
            ? `Showing ${pageSize} of ${total} ${noun}.`
            : `Showing ${pageSize} ${noun}.`,
        );
      } else {
        announce(`Loaded ${pageSize} more ${noun}.`);
      }
    },
    [announce],
  );

  const streamList = useStreamList(
    {
      status: statusFilter === "All" ? undefined : statusFilter.toLowerCase(),
      sender: walletAddress || undefined,
      limit: itemsPerPage,
    },
    { enabled: liveReadsEnabled, onPageLoaded: handlePageLoaded },
  );

  const {
    streams: treasuryStreams,
    loading: treasuryLoading,
    error: treasuryError,
    refetch: treasuryRefetch,
    retryCount: treasuryRetryCount,
  } = useTreasury(undefined, 0, useMocks);

  const serverStreams = useMocks ? treasuryStreams : streamList.streams;
  const loading = useMocks
    ? treasuryLoading
    : wallet.loading || streamList.loading;
  const error = useMocks ? treasuryError : (streamList.error?.message ?? null);
  const retryCount = useMocks ? treasuryRetryCount : 0;
  const refetch = useMocks ? treasuryRefetch : streamList.refetch;
  const retry = useMocks ? treasuryRefetch : streamList.retry;

  // ── Real-time overlay: merge WebSocket updates into the server list ─────────
  // We keep a Map<id, StreamRecord> of WS-delivered updates. On each render we
  // merge them onto top of the server list (server records are authoritative
  // for fields the WS did not send; a WS update replaces an existing row).
  // Optimistic rows from useOptimisticStreams are always applied last so they
  // win over both server and WS state.
  const realtimeOverlayRef = useRef<Map<string, StreamRecord>>(new Map());

  // Bump a tick counter to force re-renders when WS updates arrive.
  const [realtimeTick, setRealtimeTick] = useState(0);

  // The treasury filter covers the sender side (all streams owned by this
  // wallet's treasury). No filter = subscribe to all updates the backend
  // authorises for the connected token.
  const wsFilter = walletAddress
    ? undefined // treasury context: backend authorises by token, no filter param needed
    : null;

  // We use a stable recipient_address filter here as a no-op when wallet is
  // connected — the backend filters by token anyway. We only need to pass the
  // wallet address so the hook enables itself.
  const streamsWsFilter = walletAddress
    ? { recipient_address: walletAddress }
    : null;

  const handleRealtimeUpdate = useCallback((incoming: StreamRecord) => {
    // Stale-frame guard: if there is a pending optimistic operation for this
    // stream, do not let the WS overwrite it. The optimistic overlay applied
    // below will produce the correct merged result once the server confirms.
    const { pending } = getOptimisticSnapshot();
    const hasPending = pending.some(
      (op) =>
        (op.data.id === incoming.id || op.data.streamId === incoming.id) &&
        op.status === "pending",
    );
    if (hasPending) return;

    realtimeOverlayRef.current.set(incoming.id, incoming);
    setRealtimeTick((t) => t + 1);
  }, []);

  useStreamSubscription({
    filter: streamsWsFilter,
    onUpdate: handleRealtimeUpdate,
    announce: announceStatus,
    accountContextVersion: wallet.accountContextVersion,
    enabled: Boolean(walletAddress),
  });

  // Reset the overlay whenever the server delivers fresh data (after a full
  // refetch the overlay is redundant and may be stale).
  const prevServerStreamsRef = useRef(serverStreams);
  useEffect(() => {
    if (prevServerStreamsRef.current !== serverStreams && serverStreams.length > 0) {
      prevServerStreamsRef.current = serverStreams;
      // Prune overlay entries that are now reflected in the server response.
      const serverIds = new Set(serverStreams.map((s) => s.id));
      for (const id of realtimeOverlayRef.current.keys()) {
        if (serverIds.has(id)) {
          realtimeOverlayRef.current.delete(id);
        }
      }
      setRealtimeTick((t) => t + 1);
    }
  }, [serverStreams]);

  // Also reset the overlay on account change.
  useEffect(() => {
    realtimeOverlayRef.current.clear();
    setRealtimeTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.accountContextVersion]);

  // Merge WS overlay onto server list: WS rows replace matching server rows;
  // new WS rows (not yet in server list) are appended.
  const mergedServerStreams = useMemo(() => {
    if (realtimeOverlayRef.current.size === 0) return serverStreams;
    const result = serverStreams.map((s) => realtimeOverlayRef.current.get(s.id) ?? s);
    for (const [id, record] of realtimeOverlayRef.current) {
      if (!serverStreams.some((s) => s.id === id)) {
        result.push(record);
      }
    }
    return result;
    // realtimeTick forces recalculation when the overlay changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverStreams, realtimeTick]);
    streams: serverStreams,
    loading,
    error,
    errorCode,
    errorRequestId,
    refetch,
    retryCount,
  } = useTreasury();

  const { streams, pendingCount, rolledBackCount } = useOptimisticStreams({
    streams: mergedServerStreams,
  });

  // ── Reconcile stale optimistic rows on first mount ─────────────────────────
  const reconciledRef = useRef(false);
  useEffect(() => {
    if (reconciledRef.current) return;
    reconciledRef.current = true;
    const pending = getPendingOptimistic();
    if (pending.length === 0) return;

    for (const op of pending) {
      if (!op.txHash) continue;
      void getTransactionStatus(op.txHash)
        .then((onChainStatus: string) => {
          if (onChainStatus === "confirmed") {
            resolveOptimisticByTxHash(op.txHash!, "confirmed");
          } else if (onChainStatus === "failed") {
            resolveOptimisticByTxHash(
              op.txHash!,
              "rolled-back",
              "Confirmed failed on-chain after reload",
            );
          }
        })
        .catch(() => {
          // Network error during reconciliation — leave the row as pending.
        });
    }
  }, []);

  // ── Abort-controller for manual refetch ───────────────────────────────────
  const abortControllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => abortControllerRef.current?.abort();
  }, []);

  const refetchStreams = useCallback(() => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    void (refetch as unknown as (signal?: AbortSignal) => Promise<void>)(
      controller.signal,
    );
  }, [refetch]);

  const filterLabels: Record<StatusFilter, string> = {
    All: t("streams.filter.all"),
    Active: t("streams.filter.active"),
    Paused: t("streams.filter.paused"),
    Completed: t("streams.filter.completed"),
  };

  // ── Card UI state ──────────────────────────────────────────────────────────
  const [expandedStreamId, setExpandedStreamId] = useState<string>("");
  const [selectedStreamId, setSelectedStreamId] = useState<string>("");

  // Auto-expand the first stream once data arrives (only once).
  const hasInitializedExpanded = useRef(false);
  useEffect(() => {
    if (!hasInitializedExpanded.current && streams.length > 0) {
      hasInitializedExpanded.current = true;
      setExpandedStreamId(streams[0]!.id);
    }
  }, [streams]);

  // ── Session recovery ───────────────────────────────────────────────────────
  const [bannerState, setBannerState] =
    useState<SessionRecoveryBannerState | null>(null);
  const [detectedSnapshot, setDetectedSnapshot] =
    useState<StreamsSessionSnapshot | null>(null);
  const [liveDraft, setLiveDraft] = useState<StreamDraftSnapshot | null>(null);
  const [restoredDraft, setRestoredDraft] =
    useState<StreamDraftSnapshot | null>(null);
  const [recentlySaved, setRecentlySaved] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  // Starts true; flipped false only when a meaningful snapshot is detected on
  // mount — to prevent autosave from overwriting it before the user decides.
  const sessionResolvedRef = useRef(true);
  const hasCheckedSessionRef = useRef(false);
  const recoveryAccountRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (wallet.loading) return;

    const accountAddress = walletAddress || null;
    if (
      recoveryAccountRef.current === accountAddress &&
      hasCheckedSessionRef.current
    ) {
      return;
    }

    const previousAccountAddress = recoveryAccountRef.current;
    if (previousAccountAddress && previousAccountAddress !== accountAddress) {
      clearStreamsSession(previousAccountAddress);
    }

    recoveryAccountRef.current = accountAddress;
    hasCheckedSessionRef.current = true;
    sessionResolvedRef.current = true;
    setDetectedSnapshot(null);
    setBannerState(null);
    setLiveDraft(null);
    setRestoredDraft(null);
    setStatusFilter("All");
    setSearchQuery("");
    setSortBy("recent");
    setCurrentPage(1);
    setItemsPerPage(10);
    setLastSavedAt(null);

    if (!accountAddress) return;

    const snapshot = readStreamsSession(Date.now(), accountAddress);
    if (
      snapshot &&
      (isFilterSnapshotMeaningful(snapshot.filters) ||
        isDraftMeaningful(snapshot.draft))
    ) {
      sessionResolvedRef.current = false;
      setDetectedSnapshot(snapshot);
      setBannerState("detected");
    }
  }, [wallet.loading, walletAddress]);

  const recoveryIdentityMatches =
    recoveryAccountRef.current === (walletAddress || null) && !wallet.loading;

  // Debounced autosave.
  useEffect(() => {
    if (!sessionResolvedRef.current || !walletAddress || wallet.loading) return;

    const timer = window.setTimeout(() => {
      writeStreamsSession(
        {
          filters: {
            statusFilter,
            searchQuery,
            sortBy,
            currentPage,
            itemsPerPage,
          },
          draft: liveDraft,
        },
        Date.now(),
        walletAddress,
      );
      setLastSavedAt(Date.now());
    }, SESSION_AUTOSAVE_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [
    statusFilter,
    searchQuery,
    sortBy,
    currentPage,
    itemsPerPage,
    liveDraft,
    walletAddress,
    wallet.loading,
  ]);

  // Briefly flag "recently saved" for the persistence indicator.
  useEffect(() => {
    if (lastSavedAt === null) return undefined;
    setRecentlySaved(true);
    const timer = window.setTimeout(
      () => setRecentlySaved(false),
      SESSION_SAVED_PULSE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [lastSavedAt]);

  // Auto-hide the transient banner sub-states.
  useEffect(() => {
    if (bannerState === "restored") {
      const timer = window.setTimeout(
        () => setBannerState(null),
        SESSION_RESTORED_AUTO_HIDE_MS,
      );
      return () => window.clearTimeout(timer);
    }
    if (bannerState === "start-fresh") {
      const timer = window.setTimeout(
        () => setBannerState(null),
        SESSION_START_FRESH_AUTO_HIDE_MS,
      );
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [bannerState]);

  const resolveSessionOnInteraction = useCallback(() => {
    if (sessionResolvedRef.current) return;
    sessionResolvedRef.current = true;
    setBannerState(null);
  }, []);

  const handleRestoreSession = useCallback(() => {
    if (
      !detectedSnapshot ||
      detectedSnapshot.accountAddress !== walletAddress ||
      !recoveryIdentityMatches
    ) {
      return;
    }
    const { filters } = detectedSnapshot;

    const restoredStatusFilter = (STATUS_FILTERS as string[]).includes(
      filters.statusFilter,
    )
      ? (filters.statusFilter as StatusFilter)
      : "All";
    const restoredSortBy = SORT_OPTIONS.includes(
      filters.sortBy as StreamSortMode,
    )
      ? (filters.sortBy as StreamSortMode)
      : "recent";

    setStatusFilter(restoredStatusFilter);
    setSearchQuery(filters.searchQuery);
    setSortBy(restoredSortBy);
    setCurrentPage(Math.max(1, filters.currentPage));
    setItemsPerPage(Math.max(1, filters.itemsPerPage));

    sessionResolvedRef.current = true;
    setBannerState("restored");
  }, [detectedSnapshot, recoveryIdentityMatches, walletAddress]);

  const handleStartFreshSession = useCallback(() => {
    if (walletAddress) {
      clearStreamsSession(walletAddress);
    }
    sessionResolvedRef.current = true;
    setBannerState("start-fresh");
  }, [walletAddress]);

  const handleDismissSessionBanner = useCallback(() => {
    sessionResolvedRef.current = true;
    setBannerState(null);
  }, []);

  const handleResumeDraft = useCallback(() => {
    if (
      !detectedSnapshot?.draft ||
      detectedSnapshot.accountAddress !== walletAddress ||
      !recoveryIdentityMatches
    ) {
      return;
    }
    setRestoredDraft(detectedSnapshot.draft);
    setBannerState(null);
  }, [detectedSnapshot, recoveryIdentityMatches, walletAddress]);

  // ── Derived stream lists ────────────────────────────────────────────────────
  const visibleStreams = useMemo(() => {
    const normalizedSearch = searchQuery.toLowerCase();
    return sortStreams(
      streams.filter((stream) => {
        const matchesStatus =
          statusFilter === "All" || stream.status === statusFilter;
        const matchesSearch =
          stream.name.toLowerCase().includes(normalizedSearch) ||
          stream.id.toLowerCase().includes(normalizedSearch) ||
          stream.recipientName.toLowerCase().includes(normalizedSearch);
        return matchesStatus && matchesSearch;
      }),
      sortBy,
    );
  }, [searchQuery, sortBy, statusFilter, streams]);

  // Auto-clamp page when total pages shrink below currentPage. Only relevant
  // in mock mode, where the client slices the list into fixed pages.
  useEffect(() => {
    if (!useMocks) return;
    const totalPages = Math.max(
      1,
      Math.ceil(visibleStreams.length / itemsPerPage),
    );
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [useMocks, visibleStreams.length, itemsPerPage, currentPage]);

  // In live mode the backend already pages the data, so the panel renders every
  // loaded row (client-side search/sort still applies over the loaded pages) and
  // "Load more" appends the next backend page. In mock mode the list is sliced
  // into pages as before.
  const paginatedStreams = useMemo(() => {
    if (!useMocks) return visibleStreams;
    const startIndex = (currentPage - 1) * itemsPerPage;
    return visibleStreams.slice(startIndex, startIndex + itemsPerPage);
  }, [useMocks, visibleStreams, currentPage, itemsPerPage]);

  // ── Server paging (live mode) ──────────────────────────────────────────────
  const pagedMode = !useMocks;
  const hasMore = useMocks ? false : streamList.hasMore;
  const loadingMore = useMocks ? false : streamList.loadingMore;
  const totalCount = useMocks
    ? visibleStreams.length
    : (streamList.total ?? null);
  const loadMore = streamList.loadMore;

  // ── Summary metrics ────────────────────────────────────────────────────────
  const activeStreams = streams.filter((s) => s.status === "Active");
  const monthlyOutflow = activeStreams.reduce(
    (total, s) => total + s.monthlyRate,
    0,
  );
  const withdrawableNow = streams.reduce(
    (total, s) => total + s.withdrawableAmount,
    0,
  );
  const nextUnlock = activeStreams
    .map((s) => s.nextUnlockDate)
    .filter(Boolean)
    .sort()[0];

  // ── Display flags ──────────────────────────────────────────────────────────
  const hasStreams = streams.length > 0;
  // walletConnected is always treated as true on this page (same as Streams.tsx).
  const walletConnected = true;
  const showEmptyState = !walletConnected || !hasStreams;

  // Derive banner visibility from the shared pure utility so the condition
  // matches the contract's accrual computation (issue #1669).
  const zeroAccrualState = shouldShowZeroAccrualBanner(
    streams.map((s) => ({
      status: s.status,
      monthlyRate: s.monthlyRate,
      cliffDate: s.cliffDate,
      withdrawableAmount: s.withdrawableAmount,
    })),
    walletConnected,
  );
  const showZeroAccrual = !showEmptyState && zeroAccrualState.show;
  const zeroAccrualReason: "rate-zero" | "cliff" =
    zeroAccrualState.reason === "rate-zero" ? "rate-zero" : "cliff";

  const effectiveExpandedId = paginatedStreams.some(
    (s) => s.id === expandedStreamId,
  )
    ? expandedStreamId
    : paginatedStreams[0]?.id;

  // ── Live filter announcement (debounced) ───────────────────────────────────
  const hasMountedFilterAnnouncer = useRef(false);
  useEffect(() => {
    if (!hasMountedFilterAnnouncer.current) {
      hasMountedFilterAnnouncer.current = true;
      return;
    }

    const timer = window.setTimeout(() => {
      const count = visibleStreams.length;
      const noun = count === 1 ? "stream" : "streams";
      const filterLabel =
        statusFilter !== "All" ? ` ${statusFilter.toLowerCase()}` : "";
      announce(`Showing ${count}${filterLabel} ${noun}.`);
    }, FILTER_ANNOUNCEMENT_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [announce, searchQuery, sortBy, statusFilter, visibleStreams.length]);

  // ── Abort-error guard ──────────────────────────────────────────────────────
  const isAbortError = Boolean(
    error && (error as unknown as { name?: string }).name === "AbortError",
  );

  // ── Loading/error boundary helpers that Streams.tsx uses ──────────────────
  // Expose retryCount so Streams.tsx can check >= MAX_LOADING_RETRIES.
  // MAX_LOADING_RETRIES is re-exported for convenience.

  return {
    // raw data
    streams,
    pendingCount,
    rolledBackCount,

    // async state
    loading,
    error,
    errorCode,
    errorRequestId,
    retryCount,
    refetch,
    retry,
    refetchStreams,
    isAbortError,

    // filter state
    statusFilter,
    setStatusFilter,
    searchQuery,
    setSearchQuery,
    sortBy,
    setSortBy,
    filterLabels,

    // derived streams
    visibleStreams,
    paginatedStreams,

    // pagination
    currentPage,
    setCurrentPage,
    itemsPerPage,
    setItemsPerPage,

    // paged loading (live mode)
    pagedMode,
    hasMore,
    loadingMore,
    totalCount,
    loadMore,

    // summary metrics
    activeStreams,
    monthlyOutflow,
    withdrawableNow,
    nextUnlock,

    // display flags
    hasStreams,
    showEmptyState,
    showZeroAccrual,
    zeroAccrualReason,
    effectiveExpandedId,

    // card UI state
    expandedStreamId,
    setExpandedStreamId,
    selectedStreamId,
    setSelectedStreamId,

    // session recovery
    bannerState,
    detectedSnapshot,
    liveDraft,
    setLiveDraft,
    restoredDraft,
    setRestoredDraft,
    recentlySaved,
    recoveryIdentityMatches,
    walletAddress: walletAddress || null,
    handleRestoreSession,
    handleStartFreshSession,
    handleDismissSessionBanner,
    handleResumeDraft,
    resolveSessionOnInteraction,

    // aria
    announcement,
    alertAnnouncement,

    // helpers
    clearResolvedOptimisticOps: clearResolvedOptimistic,
  };
}

// Re-export for callers that import from this module.
export { MAX_LOADING_RETRIES };
