import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  DatabaseBackup,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  StopCircle,
  XCircle,
} from "lucide-react";
import { useAdminKey } from "../components/admin/AdminKeyContext";
import {
  ConfirmModal,
  type TransactionStatus,
} from "../components/common/ConfirmModal";
import { useI18n } from "../i18n";
import {
  cancelReindex,
  clearIndexerStall,
  getReindexStatus,
  isTerminalReindexStatus,
  isTerminalRestoreStatus,
  listRestoreJobs,
  PRODUCTION_CONFIRM_PHRASE,
  startReindex,
  startRestoreJob,
  validateReindexInput,
  validateRestoreInput,
  type ReindexJob,
  type ReindexValidationErrors,
  type RestoreEnvironment,
  type RestoreJob,
  type RestoreValidationErrors,
  type StartRestoreRequest,
} from "../lib/api/adminService";

const POLL_INITIAL_MS = 2_000;
const POLL_MAX_MS = 15_000;
const POLL_BACKOFF_FACTOR = 1.5;

function computeProgress(job: ReindexJob): number | null {
  if (typeof job.progress === "number" && Number.isFinite(job.progress)) {
    return Math.max(0, Math.min(100, Math.round(job.progress)));
  }
  if (
    typeof job.processed_blocks === "number" &&
    typeof job.total_blocks === "number" &&
    job.total_blocks > 0
  ) {
    return Math.max(
      0,
      Math.min(100, Math.round((job.processed_blocks / job.total_blocks) * 100)),
    );
  }
  return null;
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "running":
    case "pending":
      return "bg-blue-500/15 text-blue-400 border-blue-500/30";
    case "completed":
      return "bg-emerald-500/15 text-emerald-400 border-emerald-500/30";
    case "failed":
      return "bg-red-500/15 text-red-400 border-red-500/30";
    case "cancelled":
      return "bg-amber-500/15 text-amber-400 border-amber-500/30";
    default:
      return "bg-neutral-500/15 text-[var(--text-secondary)] border-[var(--border-neutral)]";
  }
}

export default function AdminJobsPage() {
  const { t } = useI18n();
  const { adminKey, hasAdminKey, setAdminKey, clearAdminKey } = useAdminKey();

  const [keyInput, setKeyInput] = useState("");
  const [announcement, setAnnouncement] = useState("");

  // Reindex state
  const [reindexJob, setReindexJob] = useState<ReindexJob | null>(null);
  const [reindexLoadError, setReindexLoadError] = useState<string | null>(null);
  const [reindexConflictMessage, setReindexConflictMessage] = useState<
    string | null
  >(null);
  const [reindexSubmitError, setReindexSubmitError] = useState<string | null>(
    null,
  );
  const [reindexSubmitting, setReindexSubmitting] = useState(false);

  const [contractId, setContractId] = useState("");
  const [ledger, setLedger] = useState("");
  const [fromBlock, setFromBlock] = useState("");
  const [toBlock, setToBlock] = useState("");
  const [reindexFieldErrors, setReindexFieldErrors] =
    useState<ReindexValidationErrors>({});

  // Cancel reindex modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelModalStatus, setCancelModalStatus] =
    useState<TransactionStatus>("idle");
  const [cancelModalError, setCancelModalError] = useState<string>("");

  // Clear stall modal
  const [stallModalOpen, setStallModalOpen] = useState(false);
  const [stallModalStatus, setStallModalStatus] =
    useState<TransactionStatus>("idle");
  const [stallModalError, setStallModalError] = useState<string>("");
  const [stallMessage, setStallMessage] = useState<string | null>(null);

  // Restore state
  const [restoreJobs, setRestoreJobs] = useState<RestoreJob[]>([]);
  const [restoreLoadError, setRestoreLoadError] = useState<string | null>(null);
  const [restoreSubmitError, setRestoreSubmitError] = useState<string | null>(
    null,
  );
  const [restoreSubmitting, setRestoreSubmitting] = useState(false);

  const [backupId, setBackupId] = useState("");
  const [targetEnvironment, setTargetEnvironment] =
    useState<RestoreEnvironment>("staging");
  const [productionConfirmText, setProductionConfirmText] = useState("");
  const [restoreFieldErrors, setRestoreFieldErrors] =
    useState<RestoreValidationErrors>({});

  // Production restore confirm modal
  const [pendingRestorePayload, setPendingRestorePayload] =
    useState<StartRestoreRequest | null>(null);
  const [restoreModalOpen, setRestoreModalOpen] = useState(false);
  const [restoreModalStatus, setRestoreModalStatus] =
    useState<TransactionStatus>("idle");
  const [restoreModalError, setRestoreModalError] = useState<string>("");

  const previousReindexStatusRef = useRef<string | null>(null);

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
  }, []);

  // Fetch initial state when adminKey becomes available
  const refreshReindex = useCallback(
    async (signal?: AbortSignal) => {
      if (!adminKey) return null;
      try {
        const job = await getReindexStatus(adminKey, { signal });
        setReindexJob(job);
        setReindexLoadError(null);
        if (
          previousReindexStatusRef.current &&
          previousReindexStatusRef.current !== job.status
        ) {
          announce(t("adminJobs.announce.reindexStatus", { status: job.status }));
        }
        previousReindexStatusRef.current = job.status;
        return job;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return null;
        }
        const msg =
          err instanceof Error ? err.message : t("adminJobs.error.generic");
        setReindexLoadError(msg);
        return null;
      }
    },
    [adminKey, announce, t],
  );

  const refreshRestoreJobs = useCallback(
    async (signal?: AbortSignal) => {
      if (!adminKey) return null;
      try {
        const jobs = await listRestoreJobs(adminKey, { signal });
        setRestoreJobs(jobs);
        setRestoreLoadError(null);
        return jobs;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return null;
        }
        const msg =
          err instanceof Error ? err.message : t("adminJobs.error.generic");
        setRestoreLoadError(msg);
        return null;
      }
    },
    [adminKey, t],
  );

  useEffect(() => {
    if (!hasAdminKey) {
      setReindexJob(null);
      setRestoreJobs([]);
      previousReindexStatusRef.current = null;
      return;
    }

    const controller = new AbortController();
    void refreshReindex(controller.signal);
    void refreshRestoreJobs(controller.signal);

    return () => {
      controller.abort();
    };
  }, [hasAdminKey, refreshReindex, refreshRestoreJobs]);

  // Bounded backoff polling for running reindex job; stops on unmount, terminal state, and tab hidden.
  const isReindexRunning =
    hasAdminKey &&
    reindexJob !== null &&
    !isTerminalReindexStatus(reindexJob.status);

  useEffect(() => {
    if (!isReindexRunning) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let delayMs = POLL_INITIAL_MS;
    const controller = new AbortController();

    const clearTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      if (cancelled || document.visibilityState === "hidden") return;
      clearTimer();
      timerId = setTimeout(async () => {
        if (cancelled || document.visibilityState === "hidden") return;
        const job = await refreshReindex(controller.signal);
        if (cancelled) return;
        if (job && isTerminalReindexStatus(job.status)) {
          return;
        }
        delayMs = Math.min(
          POLL_MAX_MS,
          Math.round(delayMs * POLL_BACKOFF_FACTOR),
        );
        scheduleNext();
      }, delayMs);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        clearTimer();
      } else if (!cancelled) {
        delayMs = POLL_INITIAL_MS;
        void refreshReindex(controller.signal).then((job) => {
          if (!cancelled && job && !isTerminalReindexStatus(job.status)) {
            scheduleNext();
          }
        });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    scheduleNext();

    return () => {
      cancelled = true;
      clearTimer();
      controller.abort();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isReindexRunning, refreshReindex]);

  // Bounded backoff polling for active restore jobs; stops on unmount, terminal state, and tab hidden.
  const hasActiveRestoreJob =
    hasAdminKey && restoreJobs.some((j) => !isTerminalRestoreStatus(j.status));

  useEffect(() => {
    if (!hasActiveRestoreJob) return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let delayMs = POLL_INITIAL_MS;
    const controller = new AbortController();

    const clearTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      if (cancelled || document.visibilityState === "hidden") return;
      clearTimer();
      timerId = setTimeout(async () => {
        if (cancelled || document.visibilityState === "hidden") return;
        const jobs = await refreshRestoreJobs(controller.signal);
        if (cancelled) return;
        if (jobs && jobs.every((j) => isTerminalRestoreStatus(j.status))) {
          announce(t("adminJobs.announce.restoreFinished"));
          return;
        }
        delayMs = Math.min(
          POLL_MAX_MS,
          Math.round(delayMs * POLL_BACKOFF_FACTOR),
        );
        scheduleNext();
      }, delayMs);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        clearTimer();
      } else if (!cancelled) {
        delayMs = POLL_INITIAL_MS;
        void refreshRestoreJobs(controller.signal).then((jobs) => {
          if (
            !cancelled &&
            jobs &&
            jobs.some((j) => !isTerminalRestoreStatus(j.status))
          ) {
            scheduleNext();
          }
        });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    scheduleNext();

    return () => {
      cancelled = true;
      clearTimer();
      controller.abort();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [hasActiveRestoreJob, refreshRestoreJobs, announce, t]);

  const handleKeySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    setAdminKey(keyInput);
    setKeyInput("");
    announce(t("adminJobs.announce.keySet"));
  };

  const handleStartReindex = async (e: React.FormEvent) => {
    e.preventDefault();
    setReindexSubmitError(null);
    setReindexConflictMessage(null);

    const validation = validateReindexInput({
      contract_id: contractId,
      ledger,
      from_block: fromBlock,
      to_block: toBlock,
    });

    if (!validation.valid) {
      setReindexFieldErrors(validation.errors);
      return;
    }

    setReindexFieldErrors({});
    setReindexSubmitting(true);
    try {
      const result = await startReindex(adminKey, validation.payload);
      setReindexJob(result.job);
      previousReindexStatusRef.current = result.job.status;

      if (result.conflict) {
        const conflictMsg =
          result.message || t("adminJobs.reindex.conflictDefault");
        setReindexConflictMessage(conflictMsg);
        announce(t("adminJobs.announce.reindexConflict"));
      } else {
        announce(t("adminJobs.announce.reindexStarted"));
      }
    } catch (err) {
      setReindexSubmitError(
        err instanceof Error ? err.message : t("adminJobs.error.generic"),
      );
    } finally {
      setReindexSubmitting(false);
    }
  };

  const executeCancelReindex = async () => {
    setCancelModalStatus("pending");
    setCancelModalError("");
    try {
      const job = await cancelReindex(adminKey);
      setReindexJob(job);
      previousReindexStatusRef.current = job.status;
      setCancelModalStatus("success");
      announce(t("adminJobs.announce.reindexCancelled"));
    } catch (err) {
      setCancelModalStatus("error");
      setCancelModalError(
        err instanceof Error ? err.message : t("adminJobs.error.generic"),
      );
    }
  };

  const executeClearStall = async () => {
    setStallModalStatus("pending");
    setStallModalError("");
    try {
      const res = await clearIndexerStall(adminKey);
      setStallModalStatus("success");
      const msg = res.message || t("adminJobs.stall.clearedSuccess");
      setStallMessage(msg);
      announce(msg);
    } catch (err) {
      setStallModalStatus("error");
      setStallModalError(
        err instanceof Error ? err.message : t("adminJobs.error.generic"),
      );
    }
  };

  const runStartRestore = async (payload: StartRestoreRequest) => {
    setRestoreSubmitting(true);
    setRestoreSubmitError(null);
    try {
      const job = await startRestoreJob(adminKey, payload);
      setRestoreJobs((prev) => [
        job,
        ...prev.filter((existing) => existing.jobId !== job.jobId),
      ]);
      setBackupId("");
      setProductionConfirmText("");
      announce(t("adminJobs.announce.restoreStarted", { jobId: job.jobId }));
      return job;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t("adminJobs.error.generic");
      setRestoreSubmitError(msg);
      throw err;
    } finally {
      setRestoreSubmitting(false);
    }
  };

  const handleRestoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRestoreSubmitError(null);

    const validation = validateRestoreInput({
      backupId,
      targetEnvironment,
      productionConfirmText,
    });

    if (!validation.valid) {
      setRestoreFieldErrors(validation.errors);
      return;
    }

    setRestoreFieldErrors({});

    if (validation.payload.targetEnvironment === "production") {
      setPendingRestorePayload(validation.payload);
      setRestoreModalStatus("idle");
      setRestoreModalError("");
      setRestoreModalOpen(true);
      return;
    }

    try {
      await runStartRestore(validation.payload);
    } catch {
      // Error surfaced via restoreSubmitError
    }
  };

  const executeProductionRestore = async () => {
    if (!pendingRestorePayload) return;
    setRestoreModalStatus("pending");
    setRestoreModalError("");
    try {
      await runStartRestore(pendingRestorePayload);
      setRestoreModalStatus("success");
    } catch (err) {
      setRestoreModalStatus("error");
      setRestoreModalError(
        err instanceof Error ? err.message : t("adminJobs.error.generic"),
      );
    }
  };

  const progress = reindexJob ? computeProgress(reindexJob) : null;

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-8">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-neutral)] pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-vivid)]">
            {t("adminJobs.title")}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {t("adminJobs.subtitle")}
          </p>
        </div>

        {hasAdminKey && (
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              <KeyRound size={14} aria-hidden="true" />
              {t("adminJobs.auth.connected")}
            </span>
            <button
              type="button"
              onClick={clearAdminKey}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border-neutral)] text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)]"
            >
              {t("adminJobs.auth.clearBtn")}
            </button>
          </div>
        )}
      </header>

      {/* Admin Key Gate */}
      {!hasAdminKey ? (
        <section
          aria-labelledby="admin-key-heading"
          className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 space-y-4 max-w-lg"
        >
          <h2
            id="admin-key-heading"
            className="text-lg font-semibold text-[var(--text-vivid)] flex items-center gap-2"
          >
            <KeyRound size={18} aria-hidden="true" />
            {t("adminJobs.auth.heading")}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {t("adminJobs.auth.description")}
          </p>
          <form onSubmit={handleKeySubmit} className="space-y-3">
            <div>
              <label
                htmlFor="admin-api-key"
                className="block text-sm font-medium text-[var(--text-vivid)] mb-1"
              >
                {t("adminJobs.auth.label")}
              </label>
              <input
                id="admin-api-key"
                type="password"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder={t("adminJobs.auth.placeholder")}
                autoComplete="off"
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-[var(--text-vivid)] text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={!keyInput.trim()}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold disabled:opacity-50"
            >
              {t("adminJobs.auth.submitBtn")}
            </button>
          </form>
        </section>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Contract Event Reindex */}
          <section
            aria-labelledby="reindex-heading"
            className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2
                  id="reindex-heading"
                  className="text-lg font-semibold text-[var(--text-vivid)] flex items-center gap-2"
                >
                  <RefreshCw size={18} aria-hidden="true" />
                  {t("adminJobs.reindex.heading")}
                </h2>
                <p className="text-sm text-[var(--text-secondary)]">
                  {t("adminJobs.reindex.description")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshReindex()}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border-neutral)] text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)]"
              >
                {t("adminJobs.actions.refresh")}
              </button>
            </div>

            {/* 409 Conflict Banner */}
            {reindexConflictMessage && (
              <div
                role="alert"
                className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 text-sm flex items-start gap-2"
              >
                <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{reindexConflictMessage}</span>
              </div>
            )}

            {reindexLoadError && (
              <div
                role="alert"
                className="p-3 rounded-xl border border-red-500/40 bg-red-500/10 text-red-400 text-sm"
              >
                {reindexLoadError}
              </div>
            )}

            {/* Current Reindex Job Card */}
            {reindexJob && (
              <div
                data-testid="reindex-job-status"
                className="rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[var(--text-secondary)]">
                      {t("adminJobs.reindex.currentStatus")}
                    </span>
                    <span
                      data-testid="reindex-status-badge"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadgeClass(reindexJob.status)}`}
                    >
                      {reindexJob.status === "running" && (
                        <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                      )}
                      {reindexJob.status === "completed" && (
                        <CheckCircle2 size={12} aria-hidden="true" />
                      )}
                      {reindexJob.status === "failed" && (
                        <XCircle size={12} aria-hidden="true" />
                      )}
                      {t(`adminJobs.status.${reindexJob.status}` as Parameters<typeof t>[0])}
                    </span>
                  </div>

                  {reindexJob.status === "running" && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelModalStatus("idle");
                        setCancelModalError("");
                        setCancelModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                    >
                      <StopCircle size={14} aria-hidden="true" />
                      {t("adminJobs.reindex.cancelBtn")}
                    </button>
                  )}
                </div>

                {reindexJob.contract_id && (
                  <p className="text-xs font-mono text-[var(--text-secondary)] break-all">
                    {t("adminJobs.reindex.contractLabel")}: {reindexJob.contract_id}
                    {typeof reindexJob.ledger === "number" &&
                      ` · ${t("adminJobs.reindex.ledgerLabel")}: ${reindexJob.ledger}`}
                  </p>
                )}

                {progress !== null && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                      <span>{t("adminJobs.reindex.progressLabel")}</span>
                      <span>{progress}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t("adminJobs.reindex.progressLabel")}
                      className="w-full h-2 rounded-full bg-[var(--surface-base)] overflow-hidden"
                    >
                      <div
                        className="h-full bg-[var(--accent)] transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                )}

                {reindexJob.error && (
                  <p className="text-xs text-red-400" role="alert">
                    {reindexJob.error}
                  </p>
                )}
              </div>
            )}

            {/* Reindex Form */}
            <form onSubmit={handleStartReindex} noValidate className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reindex-contract-id"
                    className="block text-sm font-medium text-[var(--text-vivid)] mb-1"
                  >
                    {t("adminJobs.reindex.contractLabel")}
                  </label>
                  <input
                    id="reindex-contract-id"
                    name="contract_id"
                    type="text"
                    value={contractId}
                    onChange={(e) => setContractId(e.target.value)}
                    placeholder="C..."
                    aria-invalid={Boolean(reindexFieldErrors.contract_id)}
                    aria-describedby={
                      reindexFieldErrors.contract_id
                        ? "reindex-contract-id-error"
                        : undefined
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-[var(--text-vivid)] text-sm font-mono"
                  />
                  {reindexFieldErrors.contract_id && (
                    <p
                      id="reindex-contract-id-error"
                      role="alert"
                      className="mt-1 text-xs text-red-400"
                    >
                      {reindexFieldErrors.contract_id}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="reindex-ledger"
                    className="block text-sm font-medium text-[var(--text-vivid)] mb-1"
                  >
                    {t("adminJobs.reindex.ledgerLabel")}
                  </label>
                  <input
                    id="reindex-ledger"
                    name="ledger"
                    type="text"
                    inputMode="numeric"
                    value={ledger}
                    onChange={(e) => setLedger(e.target.value)}
                    placeholder="100000"
                    aria-invalid={Boolean(reindexFieldErrors.ledger)}
                    aria-describedby={
                      reindexFieldErrors.ledger
                        ? "reindex-ledger-error"
                        : undefined
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-[var(--text-vivid)] text-sm"
                  />
                  {reindexFieldErrors.ledger && (
                    <p
                      id="reindex-ledger-error"
                      role="alert"
                      className="mt-1 text-xs text-red-400"
                    >
                      {reindexFieldErrors.ledger}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="reindex-from-block"
                    className="block text-sm font-medium text-[var(--text-vivid)] mb-1"
                  >
                    {t("adminJobs.reindex.fromBlockLabel")}
                  </label>
                  <input
                    id="reindex-from-block"
                    name="from_block"
                    type="text"
                    inputMode="numeric"
                    value={fromBlock}
                    onChange={(e) => setFromBlock(e.target.value)}
                    placeholder="0"
                    aria-invalid={Boolean(reindexFieldErrors.from_block)}
                    aria-describedby={
                      reindexFieldErrors.from_block
                        ? "reindex-from-block-error"
                        : undefined
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-[var(--text-vivid)] text-sm"
                  />
                  {reindexFieldErrors.from_block && (
                    <p
                      id="reindex-from-block-error"
                      role="alert"
                      className="mt-1 text-xs text-red-400"
                    >
                      {reindexFieldErrors.from_block}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="reindex-to-block"
                    className="block text-sm font-medium text-[var(--text-vivid)] mb-1"
                  >
                    {t("adminJobs.reindex.toBlockLabel")}
                  </label>
                  <input
                    id="reindex-to-block"
                    name="to_block"
                    type="text"
                    inputMode="numeric"
                    value={toBlock}
                    onChange={(e) => setToBlock(e.target.value)}
                    placeholder="50000"
                    aria-invalid={Boolean(reindexFieldErrors.to_block)}
                    aria-describedby={
                      reindexFieldErrors.to_block
                        ? "reindex-to-block-error"
                        : undefined
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-[var(--text-vivid)] text-sm"
                  />
                  {reindexFieldErrors.to_block && (
                    <p
                      id="reindex-to-block-error"
                      role="alert"
                      className="mt-1 text-xs text-red-400"
                    >
                      {reindexFieldErrors.to_block}
                    </p>
                  )}
                </div>
              </div>

              {reindexSubmitError && (
                <p role="alert" className="text-sm text-red-400">
                  {reindexSubmitError}
                </p>
              )}

              <button
                type="submit"
                disabled={reindexSubmitting || reindexJob?.status === "running"}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold disabled:opacity-50"
              >
                <Play size={15} aria-hidden="true" />
                {reindexSubmitting
                  ? t("adminJobs.reindex.startingBtn")
                  : t("adminJobs.reindex.startBtn")}
              </button>
            </form>
          </section>

          {/* Section 2: Indexer Stall Recovery */}
          <section
            aria-labelledby="stall-heading"
            className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 flex flex-wrap items-center justify-between gap-4"
          >
            <div>
              <h2
                id="stall-heading"
                className="text-lg font-semibold text-[var(--text-vivid)] flex items-center gap-2"
              >
                <RotateCcw size={18} aria-hidden="true" />
                {t("adminJobs.stall.heading")}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {t("adminJobs.stall.description")}
              </p>
              {stallMessage && (
                <p className="text-xs text-emerald-400 mt-2">{stallMessage}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setStallModalStatus("idle");
                setStallModalError("");
                setStallModalOpen(true);
              }}
              className="px-4 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 text-sm font-semibold"
            >
              {t("adminJobs.stall.clearBtn")}
            </button>
          </section>

          {/* Section 3: Backup Restore Jobs */}
          <section
            aria-labelledby="restore-heading"
            className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2
                  id="restore-heading"
                  className="text-lg font-semibold text-[var(--text-vivid)] flex items-center gap-2"
                >
                  <DatabaseBackup size={18} aria-hidden="true" />
                  {t("adminJobs.restore.heading")}
                </h2>
                <p className="text-sm text-[var(--text-secondary)]">
                  {t("adminJobs.restore.description")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshRestoreJobs()}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--border-neutral)] text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)]"
              >
                {t("adminJobs.actions.refresh")}
              </button>
            </div>

            {/* Restore Form */}
            <form onSubmit={handleRestoreSubmit} noValidate className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="restore-backup-id"
                    className="block text-sm font-medium text-[var(--text-vivid)] mb-1"
                  >
                    {t("adminJobs.restore.backupIdLabel")}
                  </label>
                  <input
                    id="restore-backup-id"
                    name="backupId"
                    type="text"
                    value={backupId}
                    onChange={(e) => setBackupId(e.target.value)}
                    placeholder="bkp-2026-04-01"
                    aria-invalid={Boolean(restoreFieldErrors.backupId)}
                    aria-describedby={
                      restoreFieldErrors.backupId
                        ? "restore-backup-id-error"
                        : undefined
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-[var(--text-vivid)] text-sm font-mono"
                  />
                  {restoreFieldErrors.backupId && (
                    <p
                      id="restore-backup-id-error"
                      role="alert"
                      className="mt-1 text-xs text-red-400"
                    >
                      {restoreFieldErrors.backupId}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="restore-target-env"
                    className="block text-sm font-medium text-[var(--text-vivid)] mb-1"
                  >
                    {t("adminJobs.restore.targetEnvLabel")}
                  </label>
                  <select
                    id="restore-target-env"
                    name="targetEnvironment"
                    value={targetEnvironment}
                    onChange={(e) => {
                      setTargetEnvironment(e.target.value as RestoreEnvironment);
                      setProductionConfirmText("");
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-[var(--text-vivid)] text-sm"
                  >
                    <option value="development">
                      {t("adminJobs.restore.env.development")}
                    </option>
                    <option value="staging">
                      {t("adminJobs.restore.env.staging")}
                    </option>
                    <option value="production">
                      {t("adminJobs.restore.env.production")}
                    </option>
                  </select>
                </div>
              </div>

              {targetEnvironment === "production" && (
                <div className="p-4 rounded-xl border border-red-500/40 bg-red-500/10 space-y-2">
                  <p className="text-sm font-semibold text-red-400 flex items-center gap-2">
                    <AlertTriangle size={16} aria-hidden="true" />
                    {t("adminJobs.restore.productionWarning")}
                  </p>
                  <label
                    htmlFor="restore-production-confirm"
                    className="block text-xs text-[var(--text-vivid)]"
                  >
                    {t("adminJobs.restore.productionConfirmLabel", {
                      phrase: PRODUCTION_CONFIRM_PHRASE,
                    })}
                  </label>
                  <input
                    id="restore-production-confirm"
                    name="productionConfirmText"
                    type="text"
                    value={productionConfirmText}
                    onChange={(e) => setProductionConfirmText(e.target.value)}
                    placeholder={PRODUCTION_CONFIRM_PHRASE}
                    aria-invalid={Boolean(
                      restoreFieldErrors.productionConfirmText,
                    )}
                    aria-describedby={
                      restoreFieldErrors.productionConfirmText
                        ? "restore-production-confirm-error"
                        : undefined
                    }
                    className="w-full px-3 py-2 rounded-lg border border-red-500/40 bg-[var(--surface-base)] text-[var(--text-vivid)] text-sm font-mono"
                  />
                  {restoreFieldErrors.productionConfirmText && (
                    <p
                      id="restore-production-confirm-error"
                      role="alert"
                      className="text-xs text-red-400"
                    >
                      {restoreFieldErrors.productionConfirmText}
                    </p>
                  )}
                </div>
              )}

              {restoreSubmitError && (
                <p role="alert" className="text-sm text-red-400">
                  {restoreSubmitError}
                </p>
              )}

              <button
                type="submit"
                disabled={restoreSubmitting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold disabled:opacity-50"
              >
                <DatabaseBackup size={15} aria-hidden="true" />
                {restoreSubmitting
                  ? t("adminJobs.restore.startingBtn")
                  : t("adminJobs.restore.startBtn")}
              </button>
            </form>

            {/* Restore Jobs List */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[var(--text-vivid)]">
                {t("adminJobs.restore.listHeading")}
              </h3>

              {restoreLoadError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl border border-red-500/40 bg-red-500/10 text-red-400 text-sm"
                >
                  {restoreLoadError}
                </div>
              )}

              {restoreJobs.length === 0 ? (
                <p className="text-sm text-[var(--text-secondary)]">
                  {t("adminJobs.restore.empty")}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-neutral)] rounded-xl border border-[var(--border-neutral)] overflow-hidden">
                  {restoreJobs.map((job) => (
                    <li
                      key={job.jobId}
                      data-testid={`restore-job-${job.jobId}`}
                      className="p-4 bg-[var(--surface-sunken)] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-[var(--text-vivid)]">
                            {job.jobId}
                          </span>
                          <span className="text-xs px-2 py-0.5 rounded bg-[var(--surface-base)] border border-[var(--border-neutral)] text-[var(--text-secondary)]">
                            {job.targetEnvironment}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-[var(--text-secondary)]">
                          {t("adminJobs.restore.backupIdLabel")}: {job.backupId}
                        </p>
                        {job.error && (
                          <p className="text-xs text-red-400">{job.error}</p>
                        )}
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusBadgeClass(job.status)}`}
                      >
                        {(job.status === "running" ||
                          job.status === "pending") && (
                          <Loader2
                            size={12}
                            className="animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        {t(
                          `adminJobs.status.${job.status}` as Parameters<
                            typeof t
                          >[0],
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Confirm Cancel Reindex Modal */}
      <ConfirmModal
        isOpen={cancelModalOpen}
        title={t("adminJobs.reindex.cancelModal.title")}
        description={t("adminJobs.reindex.cancelModal.description")}
        confirmText={t("adminJobs.reindex.cancelModal.confirmBtn")}
        cancelText={t("adminJobs.actions.cancel")}
        destructive
        status={cancelModalStatus}
        errorMessage={cancelModalError}
        successMessage={t("adminJobs.reindex.cancelModal.successMessage")}
        onConfirm={() => void executeCancelReindex()}
        onRetry={() => void executeCancelReindex()}
        onCancel={() => setCancelModalOpen(false)}
      />

      {/* Confirm Clear Stall Modal */}
      <ConfirmModal
        isOpen={stallModalOpen}
        title={t("adminJobs.stall.modal.title")}
        description={t("adminJobs.stall.modal.description")}
        confirmText={t("adminJobs.stall.modal.confirmBtn")}
        cancelText={t("adminJobs.actions.cancel")}
        destructive
        status={stallModalStatus}
        errorMessage={stallModalError}
        successMessage={t("adminJobs.stall.clearedSuccess")}
        onConfirm={() => void executeClearStall()}
        onRetry={() => void executeClearStall()}
        onCancel={() => setStallModalOpen(false)}
      />

      {/* Confirm Production Restore Modal */}
      <ConfirmModal
        isOpen={restoreModalOpen}
        title={t("adminJobs.restore.modal.title")}
        description={t("adminJobs.restore.modal.description", {
          backupId: pendingRestorePayload?.backupId ?? "",
        })}
        confirmText={t("adminJobs.restore.modal.confirmBtn")}
        cancelText={t("adminJobs.actions.cancel")}
        destructive
        status={restoreModalStatus}
        errorMessage={restoreModalError}
        successMessage={t("adminJobs.restore.modal.successMessage")}
        onConfirm={() => void executeProductionRestore()}
        onRetry={() => void executeProductionRestore()}
        onCancel={() => {
          setRestoreModalOpen(false);
          setPendingRestorePayload(null);
        }}
      />
    </div>
  );
}
