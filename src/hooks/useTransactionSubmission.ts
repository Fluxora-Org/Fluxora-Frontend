import { useCallback, useEffect, useRef, useState } from "react";
import { transactionPollingConfig } from "../lib/transactionConfig";
import {
  getTransactionStatus as getOnChainStatus,
  TransactionError,
} from "../lib/stellar/tx";
import { getTransactionErrorKey } from "../lib/stellar/errorMessages";
import {
  clearPendingTx,
  loadPendingTx,
  savePendingTx,
} from "../lib/stellar/idempotency";
import { useI18n } from "../i18n";

export type TxStatus =
  "idle" | "submitting" | "pending" | "confirmed" | "timeout" | "failed";

/** Outcome reported when the transaction reaches a terminal state. */
export type TransactionResolvedOutcome = "confirmed" | "failed" | "timeout";

export interface TransactionSubmissionOptions {
  submit: (
    idempotencyKey: string,
    signal?: AbortSignal,
  ) => Promise<{ txHash: string }>;
  getStatus?: (hash: string) => Promise<"pending" | "confirmed" | "failed">;
  pollIntervalMs?: number;
  maxAttempts?: number;
  backoffFactor?: number;
  params?: Record<string, unknown>;
  /** Aborts in-flight submission/polling when the wallet account changes. */
  accountContextVersion?: number;
  /**
   * Called exactly once when the transaction reaches a terminal state
   * (confirmed, failed, or timeout).  The callback receives the outcome and
   * the resolved `txHash` so the caller can reconcile optimistic rows.
   */
  onResolved?: (outcome: TransactionResolvedOutcome, txHash: string) => void;
}

export interface UseTransactionSubmissionResult {
  status: TxStatus;
  attempts: number;
  error: string | null;
  txHash: string | null;
  isSubmitting: boolean;
  submit: () => Promise<void>;
  reset: () => void;
}

export function useTransactionSubmission(
  optionsOrSubmit:
    | TransactionSubmissionOptions
    | ((idempotencyKey?: string) => Promise<{ txHash?: string } | unknown>),
): UseTransactionSubmissionResult {
  const options =
    typeof optionsOrSubmit === "function"
      ? {
          submit: optionsOrSubmit as (
            key: string,
          ) => Promise<{ txHash: string }>,
        }
      : optionsOrSubmit;

  const {
    submit,
    getStatus = getOnChainStatus,
    pollIntervalMs = transactionPollingConfig.pollIntervalMs,
    maxAttempts = transactionPollingConfig.maxAttempts,
    backoffFactor = transactionPollingConfig.backoffFactor,
    params = {},
    accountContextVersion,
    onResolved,
  } = options;

  const onResolvedRef = useRef(onResolved);
  onResolvedRef.current = onResolved;

  const { t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;

  const formatError = useCallback((err: unknown): string => {
    if (typeof TransactionError === "function" && err instanceof TransactionError) {
      return tRef.current(getTransactionErrorKey(err), err.params);
    }
    if (err instanceof Error && err.message) {
      return err.message;
    }
    return tRef.current("txError.unknown");
  }, []);

  const [status, setStatus] = useState<TxStatus>("idle");
  const [attempts, setAttempts] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);
  const submitInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const resumingRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);
  const accountContextVersionRef = useRef(accountContextVersion);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopTracking = useCallback(() => {
    submitInFlightRef.current = false;
  }, []);

  const reset = useCallback(() => {
    clearTimer();
    controllerRef.current?.abort();
    controllerRef.current = null;
    clearPendingTx();
    if (mountedRef.current) {
      setStatus("idle");
      setAttempts(0);
      setError(null);
      setTxHash(null);
    }
  }, [clearTimer, clearPendingTx]);

  const poll = useCallback(
    (hash: string, attempt: number) => {
      const runPoll = async (currentAttempt: number) => {
        const signal = controllerRef.current?.signal;
        if (signal?.aborted) return;
        if (mountedRef.current) {
          setAttempts(currentAttempt);
        }

        try {
          const nextStatus = await getStatus(hash);
          if (signal?.aborted) return;

          if (nextStatus === "confirmed") {
            if (mountedRef.current) {
              setStatus("confirmed");
              setTxHash(hash);
            }
            clearPendingTx();
            stopTracking();
            onResolvedRef.current?.("confirmed", hash);
            return;
          }

          if (nextStatus === "failed") {
            if (mountedRef.current) {
              setStatus("failed");
              setError(tRef.current("txError.polling.failed"));
            }
            clearPendingTx();
            stopTracking();
            onResolvedRef.current?.("failed", hash);
            return;
          }

          if (currentAttempt >= maxAttempts) {
            if (mountedRef.current) {
              setStatus("timeout");
              setError(tRef.current("txError.polling.timeout"));
            }
            stopTracking();
            onResolvedRef.current?.("timeout", hash);
            return;
          }

          if (signal?.aborted) return;
          const delay = Math.round(
            pollIntervalMs * Math.pow(backoffFactor, currentAttempt - 1),
          );
          timerRef.current = window.setTimeout(() => {
            void runPoll(currentAttempt + 1);
          }, delay);
        } catch (caughtError) {
          if (signal?.aborted) return;
          if (mountedRef.current) {
            setStatus("failed");
            setError(
              caughtError instanceof Error
                ? formatError(caughtError)
                : tRef.current("txError.polling.failed"),
            );
          }
          clearPendingTx();
          stopTracking();
          onResolvedRef.current?.("failed", hash);
        }
      };

      void runPoll(attempt);
    },
    [
      backoffFactor,
      clearPendingTx,
      formatError,
      getStatus,
      maxAttempts,
      pollIntervalMs,
      stopTracking,
    ],
  );

  const reconcileAndResume = useCallback(async (): Promise<boolean> => {
    const pending = loadPendingTx();
    if (!pending?.txHash) {
      return false;
    }

    try {
      const signal = controllerRef.current?.signal;
      const onChainStatus = await getStatus(pending.txHash);
      if (signal?.aborted) return false;
      if (onChainStatus === "confirmed") {
        if (mountedRef.current) {
          setStatus("confirmed");
          setTxHash(pending.txHash);
        }
        clearPendingTx();
        stopTracking();
        onResolvedRef.current?.("confirmed", pending.txHash);
        return true;
      }
      if (onChainStatus === "pending") {
        if (mountedRef.current) {
          setTxHash(pending.txHash);
          setStatus("pending");
        }
        if (!resumingRef.current) {
          poll(pending.txHash, 1);
        }
        stopTracking();
        return true;
      }
      // The tx was neither confirmed nor pending — treat as failed.
      clearPendingTx();
      stopTracking();
      onResolvedRef.current?.("failed", pending.txHash);
      return false;
    } catch {
      clearPendingTx();
      stopTracking();
      return false;
    }
  }, [clearPendingTx, getStatus, poll, setStatus, setTxHash, stopTracking]);

  useEffect(() => {
    mountedRef.current = true;
    resumingRef.current = true;
    if (!controllerRef.current || controllerRef.current.signal.aborted) {
      controllerRef.current = new AbortController();
    }

    void reconcileAndResume().finally(() => {
      resumingRef.current = false;
    });

    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      controllerRef.current = null;
      clearTimer();
      stopTracking();
    };
  }, [clearTimer, reconcileAndResume, stopTracking]);

  useEffect(() => {
    if (accountContextVersionRef.current === accountContextVersion) return;
    accountContextVersionRef.current = accountContextVersion;
    controllerRef.current?.abort();
    controllerRef.current = null;
    clearTimer();
    stopTracking();
  }, [accountContextVersion, clearTimer, stopTracking]);

  const doSubmit = useCallback(async () => {
    if (submitInFlightRef.current) {
      return;
    }

    submitInFlightRef.current = true;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    const pending = loadPendingTx();
    if (pending?.txHash) {
      const reconciled = await reconcileAndResume();
      if (reconciled) {
        return;
      }
    }

    if (mountedRef.current) {
      setStatus("submitting");
      setError(null);
      setTxHash(null);
    }

    const key = savePendingTx(params);

    try {
      const response = await submit(key, controller.signal);
      if (controller.signal.aborted) {
        submitInFlightRef.current = false;
        return;
      }
      const hash =
        typeof response === "object" &&
        response !== null &&
        "txHash" in response
          ? (response as { txHash: string }).txHash
          : typeof response === "string"
            ? response
            : null;
      if (mountedRef.current) {
        setTxHash(hash);
        setStatus(hash ? "pending" : "confirmed");
      }
      submitInFlightRef.current = false;
      if (hash) {
        poll(hash, 1);
      }
    } catch (err) {
      submitInFlightRef.current = false;
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        clearPendingTx();
        stopTracking();
        return;
      }
      clearPendingTx();
      const message = formatError(err);
      if (mountedRef.current) {
        setStatus("failed");
        setError(message);
      }
      // Submission errors (e.g. wallet rejection) do not have a txHash
      // to resolve, so we skip onResolved here.
      if (typeof TransactionError === "function" && err instanceof TransactionError) {
        throw err;
      }
      // @ts-expect-error ES2022 ErrorOptions ({ cause }) is supported at runtime; tsconfig lib is ES2020.
      throw new Error(message, { cause: err });
    }
  }, [clearPendingTx, formatError, params, poll, reconcileAndResume, submit]);
  }, [clearPendingTx, params, poll, reconcileAndResume, stopTracking, submit]);

  return {
    status,
    attempts,
    error,
    txHash,
    isSubmitting: status === "submitting" || status === "pending",
    submit: doSubmit,
    reset,
  };
}
