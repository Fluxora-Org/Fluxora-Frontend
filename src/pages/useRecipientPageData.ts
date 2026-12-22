import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { MAX_LOADING_RETRIES } from "../components/Skeleton";
import { useRecipientStreams } from "../components/treasuryOverviewPage/useTreasury";
import type { StreamRecord } from "../data/streamRecords";
import { config, readDemoModeFlag } from "../lib/config";
import { subtractTokenAmounts, sumTokenAmounts } from "../lib/formatters";
import { useStreamSubscription } from "../lib/realtime/useStreamSubscription";
import { getSnapshot as getOptimisticSnapshot } from "../lib/optimisticTransactions";

const MIN_LOADING_MS = 300;

interface RecipientPageIdentity {
  address: string | null | undefined;
  connected: boolean;
  accountContextVersion?: number;
}

export interface RecipientPageData {
  streams: StreamRecord[];
  hasLiveStreams: boolean;
  hasStreams: boolean;
  walletConnected: boolean;
  balance: number;
  activeStreams: number;
  totalAccrued: number;
  totalWithdrawn: number;
  pageLoading: boolean;
  effectiveEmptyStateLoading: boolean;
  isRetryingDisabled: boolean;
  pageRefetchState: "idle" | "retrying";
  error: string | null;
  errorCode?: string | null;
  errorRequestId?: string | null;
  retryCount: number;
  isRetryExhausted: boolean;
  retryButtonRef: RefObject<HTMLButtonElement>;
  refetch: () => Promise<void>;
}

const DEMO_BALANCE = 22600.0;
const DEMO_ACTIVE = 2;
const DEMO_TOTAL_ACCRUED = 43250.0;
const DEMO_TOTAL_WITHDRAWN = 20650.0;

function isSafeInt(value: number): boolean {
  return Number.isInteger(value) && Number.isSafeInteger(value);
}

function sumStreamAmounts(values: number[]): number {
  if (values.length === 0) return 0;
  if (values.every(isSafeInt)) {
    return Number(sumTokenAmounts(values.map(String)));
  }
  return values.reduce((sum, value) => sum + value, 0);
}

function sumWithdrawnAmounts(streams: StreamRecord[]): number {
  if (streams.length === 0) return 0;
  const allSafeInts = streams.every(
    (stream) => isSafeInt(stream.streamedAmount) && isSafeInt(stream.withdrawableAmount),
  );
  if (allSafeInts) {
    const withdrawnPerStream = streams.map((stream) =>
      subtractTokenAmounts(String(stream.streamedAmount), String(stream.withdrawableAmount)),
    );
    return Number(sumTokenAmounts(withdrawnPerStream));
  }
  return streams.reduce(
    (sum, stream) => sum + Math.max(0, stream.streamedAmount - stream.withdrawableAmount),
    0,
  );
}

export function useRecipientPageData({
  address,
  connected,
  accountContextVersion = 0,
}: RecipientPageIdentity): RecipientPageData {
  const recipientStreams = useRecipientStreams(address, accountContextVersion);
  const [minLoadingElapsed, setMinLoadingElapsed] = useState(false);
  const [pageRefetchState, setPageRefetchState] = useState<"idle" | "retrying">("idle");
  const prevStreamsErrorRef = useRef<string | null>(null);
  const minLoadingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null!);

  // ── Real-time overlay ────────────────────────────────────────────────────────
  // Merge WS-delivered stream updates onto the server-authoritative list.
  const realtimeOverlayRef = useRef<Map<string, StreamRecord>>(new Map());
  const [realtimeTick, setRealtimeTick] = useState(0);

  const handleRealtimeUpdate = useCallback((incoming: StreamRecord) => {
    // If there is a pending optimistic op for this stream, the optimistic
    // overlay from useOptimisticStreams (used by parent pages) wins; skip.
    const { pending } = getOptimisticSnapshot();
    const hasPending = pending.some(
      (op) =>
        (op.data.id === incoming.id || op.data.streamId === incoming.id) &&
        op.status === "pending",
    );
    if (hasPending) return;

    // Filter to streams belonging to this recipient.
    if (incoming.recipientAddress !== address) return;

    realtimeOverlayRef.current.set(incoming.id, incoming);
    setRealtimeTick((t) => t + 1);
  }, [address]);

  useStreamSubscription({
    filter: address ? { recipient_address: address } : null,
    onUpdate: handleRealtimeUpdate,
    accountContextVersion,
    enabled: Boolean(address) && connected,
  });

  // Reset overlay when server delivers fresh data or account changes.
  const prevServerStreamsRef = useRef(recipientStreams.streams);
  useEffect(() => {
    if (prevServerStreamsRef.current !== recipientStreams.streams) {
      prevServerStreamsRef.current = recipientStreams.streams;
      const serverIds = new Set(recipientStreams.streams.map((s) => s.id));
      for (const id of realtimeOverlayRef.current.keys()) {
        if (serverIds.has(id)) {
          realtimeOverlayRef.current.delete(id);
        }
      }
      setRealtimeTick((t) => t + 1);
    }
  }, [recipientStreams.streams]);

  useEffect(() => {
    realtimeOverlayRef.current.clear();
    setRealtimeTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountContextVersion]);

  // Merge overlay onto server list.
  const streams = useMemo(() => {
    const serverList = recipientStreams.streams;
    if (realtimeOverlayRef.current.size === 0) return serverList;
    const result = serverList.map((s) => realtimeOverlayRef.current.get(s.id) ?? s);
    for (const [id, record] of realtimeOverlayRef.current) {
      if (!serverList.some((s) => s.id === id)) {
        result.push(record);
      }
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientStreams.streams, realtimeTick]);

  useEffect(() => {
    minLoadingRef.current = setTimeout(() => setMinLoadingElapsed(true), MIN_LOADING_MS);
    return () => {
      if (minLoadingRef.current) clearTimeout(minLoadingRef.current);
    };
  }, []);

  useEffect(() => {
    const hadError = Boolean(prevStreamsErrorRef.current);
    const hasError = Boolean(recipientStreams.error);
    if (!hadError && hasError) retryButtonRef.current?.focus();
    prevStreamsErrorRef.current = recipientStreams.error ?? null;
  }, [recipientStreams.error]);

  useEffect(() => {
    setMinLoadingElapsed(false);
    if (minLoadingRef.current) clearTimeout(minLoadingRef.current);
    minLoadingRef.current = setTimeout(() => setMinLoadingElapsed(true), MIN_LOADING_MS);
    prevStreamsErrorRef.current = null;
  }, [address]);

  const refetch = useCallback(async () => {
    setPageRefetchState("retrying");
    try {
      await Promise.resolve(recipientStreams.refetch());
    } finally {
      setPageRefetchState("idle");
    }
  }, [recipientStreams]);

  const hasLiveStreams = streams.length > 0 && !recipientStreams.error;
  const isDemoMode = readDemoModeFlag() || config.demoMode;
  const useDemoFallback = isDemoMode && !hasLiveStreams && !recipientStreams.error;
  const pageLoading = useMemo(
    () => connected && (recipientStreams.loading || !minLoadingElapsed),
    [connected, recipientStreams.loading, minLoadingElapsed],
  );
  const effectiveEmptyStateLoading = useMemo(
    () => connected && !recipientStreams.error && (recipientStreams.loading || pageRefetchState === "retrying"),
    [connected, recipientStreams.error, recipientStreams.loading, pageRefetchState],
  );
  const balance = hasLiveStreams
    ? sumStreamAmounts(streams.map((stream) => stream.withdrawableAmount))
    : useDemoFallback
      ? DEMO_BALANCE
      : 0;
  const activeStreams = hasLiveStreams
    ? streams.filter((stream) => stream.status === "Active").length
    : useDemoFallback
      ? DEMO_ACTIVE
      : 0;
  const totalAccrued = hasLiveStreams
    ? sumStreamAmounts(streams.map((stream) => stream.streamedAmount))
    : useDemoFallback
      ? DEMO_TOTAL_ACCRUED
      : 0;
  const totalWithdrawn = hasLiveStreams
    ? sumWithdrawnAmounts(streams)
    : useDemoFallback
      ? DEMO_TOTAL_WITHDRAWN
      : 0;

  return {
    streams,
    hasLiveStreams,
    hasStreams: activeStreams > 0,
    walletConnected: connected,
    balance,
    activeStreams,
    totalAccrued,
    totalWithdrawn,
    pageLoading,
    effectiveEmptyStateLoading,
    isRetryingDisabled: pageRefetchState === "retrying" || recipientStreams.loading,
    pageRefetchState,
    error: recipientStreams.error,
    errorCode: recipientStreams.errorCode,
    errorRequestId: recipientStreams.errorRequestId,
    retryCount: recipientStreams.retryCount,
    isRetryExhausted: Boolean(recipientStreams.error && recipientStreams.retryCount >= MAX_LOADING_RETRIES),
    retryButtonRef: retryButtonRef as RefObject<HTMLButtonElement>,
    refetch,
  };
}
