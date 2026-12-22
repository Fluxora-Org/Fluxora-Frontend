import { useCallback, useEffect, useRef, useState } from "react";
import {
  getRecipientStreams,
  getStreams,
  getTreasuryMetrics,
  StreamsServiceError,
  type StreamsFilters,
} from "../../lib/api/streamsService";
import type { StreamRecord } from "../../data/streamRecords";
import type { Metric } from "./Metric";
import { formatNumber } from "../../lib/formatters";

/**
 * Data returned by {@link useTreasury}. The hook drives loading-skeleton and
 * empty-state UI by exposing `loading` together with the latest `metrics` and
 * `streams` values, plus a single `error` string when the upstream request
 * fails. `refetch` re-runs both requests in parallel and reapplies the same
 * loading state transitions.
 */
export interface TreasuryData {
  metrics: Metric[];
  streams: StreamRecord[];
  loading: boolean;
  error: string | null;
  errorCode?: string | null;
  errorRequestId?: string | null;
  refetch: () => void;
  retryCount: number;
}

const GENERIC_ERROR = "Unable to load treasury data.";

function readError(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return GENERIC_ERROR;
}

function readErrorMeta(error: unknown): {
  code: string | null;
  requestId: string | null;
} {
  if (error instanceof StreamsServiceError) {
    return {
      code: error.code ?? null,
      requestId: error.requestId ?? null,
    };
  }
  return { code: null, requestId: null };
}

/**
 * React hook that fetches the treasury overview (metrics + streams) through
 * the streams service. Components consume `metrics`, `streams`, `loading`,
 * `error`, and `refetch` directly; the hook preserves the existing
 * loading-skeleton and empty-state contract by setting `loading=true` while
 * the initial request (and every `refetch`) is in flight and clearing it
 * before either `streams` or `error` is read by the page.
 *
 * Accepts an optional `filters` argument that is forwarded to
 * {@link getStreams}. Changes to `filters` trigger an automatic refetch.
 *
 * Pass `enabled: false` to keep the hook inert (no requests, `loading: false`).
 * The Streams page uses this to keep the whole-list `useTreasury` fetch only in
 * mock mode while live mode pages through the cursor API instead.
 */
export function useTreasury(
  filters?: StreamsFilters,
  /** Changes when another tab changes the active wallet account. */
  accountContextVersion = 0,
  enabled = true,
): TreasuryData {
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [streams, setStreams] = useState<StreamRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorRequestId, setErrorRequestId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const accountContextVersionRef = useRef(accountContextVersion);
  const filtersKey = serializeFilters(filters);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    const accountChanged = accountContextVersionRef.current !== accountContextVersion;
    accountContextVersionRef.current = accountContextVersion;
    if (accountChanged) {
      // Do not render the prior account's cached rows while the replacement
      // request is pending in this tab.
      setMetrics([]);
      setStreams([]);
    }
    setLoading(true);
    setError(null);
    setErrorCode(null);
    setErrorRequestId(null);
    setRetryCount((count) => count + 1);

    Promise.all([
      getTreasuryMetrics({ signal: controller.signal }),
      getStreams(filters, { signal: controller.signal }),
    ])
      .then(([nextMetrics, nextStreams]) => {
        if (controller.signal.aborted) return;

        const activeStreams = nextStreams.filter(s => s.status === "Active");
        
        const totalStreamingByAsset = activeStreams.reduce((acc, s) => {
          acc[s.asset] = (acc[s.asset] || 0) + s.depositAmount;
          return acc;
        }, {} as Record<string, number>);

        const withdrawableByAsset = nextStreams.reduce((acc, s) => {
          acc[s.asset] = (acc[s.asset] || 0) + s.withdrawableAmount;
          return acc;
        }, {} as Record<string, number>);

        const toTokens = (amounts: Record<string, number>) => {
          return Object.entries(amounts)
            .map(([asset, amount]) => ({ asset, amount }))
            .sort((a, b) => b.amount - a.amount);
        };

        const updatedMetrics = nextMetrics.map(m => {
          if (m.labelKey === "treasury.metrics.activeStreams.label" || m.label === "Active Streams") {
            return {
              ...m,
              labelKey: m.labelKey ?? "treasury.metrics.activeStreams.label",
              descKey: m.descKey ?? "treasury.metrics.activeStreams.desc",
              value: formatNumber(activeStreams.length),
            };
          }
          if (m.labelKey === "treasury.metrics.totalStreaming.label" || m.label === "Total Streaming") {
            return {
              ...m,
              labelKey: m.labelKey ?? "treasury.metrics.totalStreaming.label",
              descKey: m.descKey ?? "treasury.metrics.totalStreaming.desc",
              tokens: toTokens(totalStreamingByAsset),
            };
          }
          if (m.labelKey === "treasury.metrics.withdrawable.label" || m.label === "Withdrawable") {
            return {
              ...m,
              labelKey: m.labelKey ?? "treasury.metrics.withdrawable.label",
              descKey: m.descKey ?? "treasury.metrics.withdrawable.desc",
              tokens: toTokens(withdrawableByAsset),
            };
          }
          return m;
        });

        setMetrics(updatedMetrics);
        setStreams(nextStreams);
        setError(null);
        setErrorCode(null);
        setErrorRequestId(null);
        setRetryCount(0);
        setLoading(false);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        const meta = readErrorMeta(cause);
        setMetrics([]);
        setStreams([]);
        setError(readError(cause));
        setErrorCode(meta.code);
        setErrorRequestId(meta.requestId);
        setLoading(false);
      });

    return () => controller.abort();
  // Account context is intentionally included even where the backend query is
  // not account-filtered: cleanup aborts old-account work before it can commit.
  }, [accountContextVersion, reloadToken, filtersKey, enabled]);

  const refetch = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  return {
    metrics,
    streams,
    loading,
    error,
    errorCode,
    errorRequestId,
    refetch,
    retryCount,
  };
}

/**
 * Hook variant scoped to a single recipient. Returns the same
 * `{ streams, loading, error, refetch }` contract used by {@link useTreasury}
 * but pulls from {@link getRecipientStreams} so the recipient surface does
 * not see treasury-wide data. An empty `address` short-circuits to an empty
 * result without contacting the network.
 */
export function useRecipientStreams(
  address: string | null | undefined,
  accountContextVersion = 0,
): {
  streams: StreamRecord[];
  loading: boolean;
  error: string | null;
  errorCode?: string | null;
  errorRequestId?: string | null;
  refetch: () => void;
  retryCount: number;
} {
  const [streams, setStreams] = useState<StreamRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(address));
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorRequestId, setErrorRequestId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const accountContextVersionRef = useRef(accountContextVersion);

  useEffect(() => {
    const accountChanged = accountContextVersionRef.current !== accountContextVersion;
    accountContextVersionRef.current = accountContextVersion;

    if (accountChanged) {
      setStreams([]);
      setError(null);
      setErrorCode(null);
      setErrorRequestId(null);
    }

    if (!address) {
      setStreams([]);
      setLoading(false);
      setError(null);
      setErrorCode(null);
      setErrorRequestId(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setErrorCode(null);
    setErrorRequestId(null);
    setRetryCount((count) => count + 1);

    getRecipientStreams(address, { signal: controller.signal })
      .then((next) => {
        if (controller.signal.aborted) return;
        setStreams(next.filter((stream) => stream.recipientAddress === address));
        setError(null);
        setErrorCode(null);
        setErrorRequestId(null);
        setRetryCount(0);
        setLoading(false);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        const meta = readErrorMeta(cause);
        setStreams([]);
        setError(readError(cause));
        setErrorCode(meta.code);
        setErrorRequestId(meta.requestId);
        setLoading(false);
      });

    return () => controller.abort();
  }, [accountContextVersion, address, reloadToken]);

  const refetch = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  return {
    streams,
    loading,
    error,
    errorCode,
    errorRequestId,
    refetch,
    retryCount,
  };
}

function serializeFilters(filters?: StreamsFilters): string {
  if (!filters) return "";
  return [
    filters.status ?? "",
    filters.recipient ?? "",
    filters.treasury ?? "",
    filters.period ?? "",
  ].join("|");
}
