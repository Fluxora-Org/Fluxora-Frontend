import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Lock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Shield,
} from "lucide-react";
import {
  ConfirmModal,
  type TransactionStatus,
} from "../components/common/ConfirmModal";
import { StreamExportPanel } from "../components/admin/StreamExportPanel";
import { useAdminSession } from "../context/AdminSessionContext";
import { useI18n } from "../i18n";
import {
  getAdminDeprecations,
  getAdminDiagnostics,
  getAdminStatus,
  isAdminAuthError,
  updateAdminPause,
  type AdminDeprecationItem,
  type AdminDiagnosticsResponse,
  type AdminPauseFlags,
  type AdminStatusResponse,
} from "../lib/api/adminService";

type PauseFlagKey = keyof AdminPauseFlags;

interface PendingToggle {
  flag: PauseFlagKey;
  nextValue: boolean;
}

/**
 * Formats any untrusted diagnostic value into a safe plain string for JSX text
 * rendering. Never produces HTML.
 */
function formatUntrustedValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export default function AdminConsole() {
  const { t } = useI18n();
  const { adminKey, lockReason, setAdminKey, lock } = useAdminSession();

  const [keyInput, setKeyInput] = useState("");
  const [statusData, setStatusData] = useState<AdminStatusResponse | null>(
    null,
  );
  const [diagnostics, setDiagnostics] =
    useState<AdminDiagnosticsResponse | null>(null);
  const [deprecations, setDeprecations] = useState<AdminDeprecationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingToggle, setPendingToggle] = useState<PendingToggle | null>(
    null,
  );
  const [toggleStatus, setToggleStatus] = useState<TransactionStatus>("idle");
  const [toggleError, setToggleError] = useState<string | null>(null);

  const handleAuthFailure = useCallback(
    (err: unknown) => {
      const detail =
        err instanceof Error && err.message ? err.message : undefined;
      const reason = detail
        ? t("admin.locked.authRejectedWithDetail", { detail })
        : t("admin.locked.authRejected");
      setPendingToggle(null);
      setToggleStatus("idle");
      setToggleError(null);
      setStatusData(null);
      setDiagnostics(null);
      setDeprecations([]);
      setError(null);
      lock(reason);
    },
    [lock, t],
  );

  const loadConsoleData = useCallback(
    async (key: string, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [statusRes, diagnosticsRes, deprecationsRes] = await Promise.all([
          getAdminStatus(key, { signal }),
          getAdminDiagnostics(key, { signal }),
          getAdminDeprecations(key, { signal }),
        ]);
        if (signal?.aborted) return;
        setStatusData(statusRes);
        setDiagnostics(diagnosticsRes);
        setDeprecations(deprecationsRes);
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (isAdminAuthError(err)) {
          handleAuthFailure(err);
          return;
        }
        setError(
          err instanceof Error && err.message
            ? err.message
            : t("admin.error.loadFailed"),
        );
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [handleAuthFailure, t],
  );

  useEffect(() => {
    if (!adminKey) {
      setStatusData(null);
      setDiagnostics(null);
      setDeprecations([]);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    void loadConsoleData(adminKey, controller.signal);
    return () => {
      controller.abort();
    };
  }, [adminKey, loadConsoleData]);

  const handleUnlockSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    setAdminKey(trimmed);
    setKeyInput("");
  };

  const handleManualLock = () => {
    setPendingToggle(null);
    setToggleStatus("idle");
    setToggleError(null);
    lock(t("admin.locked.manual"));
  };

  const openToggleModal = (flag: PauseFlagKey, nextValue: boolean) => {
    setPendingToggle({ flag, nextValue });
    setToggleStatus("idle");
    setToggleError(null);
  };

  const closeToggleModal = () => {
    if (toggleStatus === "pending") return;
    setPendingToggle(null);
    setToggleStatus("idle");
    setToggleError(null);
  };

  const executeToggle = async () => {
    if (!adminKey || !pendingToggle) return;
    setToggleStatus("pending");
    setToggleError(null);
    try {
      const updatedFlags = await updateAdminPause(adminKey, {
        [pendingToggle.flag]: pendingToggle.nextValue,
      });
      setStatusData((prev) =>
        prev
          ? { ...prev, pauseFlags: updatedFlags }
          : { pauseFlags: updatedFlags },
      );
      setToggleStatus("success");
    } catch (err) {
      if (isAdminAuthError(err)) {
        handleAuthFailure(err);
        return;
      }
      setToggleStatus("error");
      setToggleError(
        err instanceof Error && err.message
          ? err.message
          : t("admin.error.toggleFailed"),
      );
    }
  };

  if (!adminKey) {
    return (
      <section
        className="mx-auto max-w-lg px-4 py-10"
        aria-labelledby="admin-console-heading"
      >
        <div className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 shadow-sm space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-sunken)] border border-[var(--border-neutral)] text-[var(--text-vivid)]">
              <Shield size={22} aria-hidden="true" />
            </div>
            <div>
              <h1
                id="admin-console-heading"
                className="text-xl font-bold text-[var(--text-vivid)]"
              >
                {t("admin.title")}
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                {t("admin.locked.subtitle")}
              </p>
            </div>
          </div>

          {lockReason && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <AlertTriangle
                size={18}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>{lockReason}</span>
            </div>
          )}

          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="admin-api-key-input"
                className="block text-sm font-medium text-[var(--text-vivid)]"
              >
                {t("admin.locked.keyLabel")}
              </label>
              <input
                id="admin-api-key-input"
                type="password"
                name="adminApiKey"
                autoComplete="off"
                spellCheck={false}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder={t("admin.locked.keyPlaceholder")}
                required
                className="w-full rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-sm text-[var(--text-vivid)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              />
              <p className="text-xs text-[var(--text-muted)]">
                {t("admin.locked.memoryNotice")}
              </p>
            </div>

            <button
              type="submit"
              disabled={keyInput.trim().length === 0}
              className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent)]"
            >
              {t("admin.locked.unlockButton")}
            </button>
          </form>
        </div>
      </section>
    );
  }

  const pauseFlags = statusData?.pauseFlags;
  const diagnosticEntries = diagnostics ? Object.entries(diagnostics) : [];

  const modalCopy = pendingToggle
    ? pendingToggle.flag === "streamCreation"
      ? pendingToggle.nextValue
        ? {
            title: t("admin.pause.confirmPauseStreamCreationTitle"),
            description: t("admin.pause.confirmPauseStreamCreationDesc"),
            confirmText: t("admin.pause.pauseStreamCreation"),
            destructive: true,
          }
        : {
            title: t("admin.pause.confirmResumeStreamCreationTitle"),
            description: t("admin.pause.confirmResumeStreamCreationDesc"),
            confirmText: t("admin.pause.resumeStreamCreation"),
            destructive: false,
          }
      : pendingToggle.nextValue
        ? {
            title: t("admin.pause.confirmPauseIngestionTitle"),
            description: t("admin.pause.confirmPauseIngestionDesc"),
            confirmText: t("admin.pause.pauseIngestion"),
            destructive: true,
          }
        : {
            title: t("admin.pause.confirmResumeIngestionTitle"),
            description: t("admin.pause.confirmResumeIngestionDesc"),
            confirmText: t("admin.pause.resumeIngestion"),
            destructive: false,
          }
    : null;

  return (
    <section
      className="mx-auto max-w-5xl space-y-6 px-4 py-6"
      aria-labelledby="admin-console-heading"
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1
            id="admin-console-heading"
            className="text-2xl font-bold text-[var(--text-vivid)]"
          >
            {t("admin.title")}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {t("admin.subtitle")}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadConsoleData(adminKey)}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-3.5 py-2 text-sm font-medium text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)] disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <RefreshCw
              size={16}
              className={loading ? "animate-spin" : undefined}
              aria-hidden="true"
            />
            {t("admin.actions.refresh")}
          </button>

          <button
            type="button"
            onClick={handleManualLock}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-base)] px-3.5 py-2 text-sm font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Lock size={16} aria-hidden="true" />
            {t("admin.actions.lock")}
          </button>
        </div>
      </header>

      {loading && !statusData && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 text-sm text-[var(--text-secondary)]"
        >
          {t("admin.loading")}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadConsoleData(adminKey)}
            className="rounded-lg border border-red-400 px-3 py-1.5 text-xs font-semibold hover:bg-red-100 dark:hover:bg-red-900/40"
          >
            {t("admin.actions.retry")}
          </button>
        </div>
      )}

      {pauseFlags && (
        <div
          className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 space-y-4"
          aria-labelledby="admin-pause-heading"
        >
          <div>
            <h2
              id="admin-pause-heading"
              className="text-lg font-semibold text-[var(--text-vivid)]"
            >
              {t("admin.pause.heading")}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {t("admin.pause.description")}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {/* Stream Creation Flag */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] p-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-vivid)]">
                    {t("admin.pause.streamCreationLabel")}
                  </h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      pauseFlags.streamCreation
                        ? "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200"
                        : "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200"
                    }`}
                  >
                    {pauseFlags.streamCreation
                      ? t("admin.pause.statusPaused")
                      : t("admin.pause.statusActive")}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("admin.pause.streamCreationHelp")}
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  openToggleModal("streamCreation", !pauseFlags.streamCreation)
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-base)] px-3.5 py-2 text-sm font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {pauseFlags.streamCreation ? (
                  <>
                    <PlayCircle size={16} aria-hidden="true" />
                    {t("admin.pause.resumeStreamCreation")}
                  </>
                ) : (
                  <>
                    <PauseCircle size={16} aria-hidden="true" />
                    {t("admin.pause.pauseStreamCreation")}
                  </>
                )}
              </button>
            </div>

            {/* Ingestion Flag */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] p-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-vivid)]">
                    {t("admin.pause.ingestionLabel")}
                  </h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      pauseFlags.ingestion
                        ? "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200"
                        : "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200"
                    }`}
                  >
                    {pauseFlags.ingestion
                      ? t("admin.pause.statusPaused")
                      : t("admin.pause.statusActive")}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("admin.pause.ingestionHelp")}
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  openToggleModal("ingestion", !pauseFlags.ingestion)
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-base)] px-3.5 py-2 text-sm font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {pauseFlags.ingestion ? (
                  <>
                    <PlayCircle size={16} aria-hidden="true" />
                    {t("admin.pause.resumeIngestion")}
                  </>
                ) : (
                  <>
                    <PauseCircle size={16} aria-hidden="true" />
                    {t("admin.pause.pauseIngestion")}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {diagnostics && (
        <div
          className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 space-y-4"
          aria-labelledby="admin-diagnostics-heading"
        >
          <h2
            id="admin-diagnostics-heading"
            className="text-lg font-semibold text-[var(--text-vivid)]"
          >
            {t("admin.diagnostics.heading")}
          </h2>

          {diagnosticEntries.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">
              {t("admin.diagnostics.empty")}
            </p>
          ) : (
            <dl className="divide-y divide-[var(--border-neutral)] rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)]">
              {diagnosticEntries.map(([key, value]) => (
                <div
                  key={key}
                  className="grid gap-1 px-4 py-3 sm:grid-cols-3 sm:gap-4"
                >
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] break-all">
                    {key}
                  </dt>
                  <dd className="text-sm font-mono text-[var(--text-vivid)] sm:col-span-2 break-all">
                    {formatUntrustedValue(value)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {statusData && (
        <div
          className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 space-y-4"
          aria-labelledby="admin-deprecations-heading"
        >
          <h2
            id="admin-deprecations-heading"
            className="text-lg font-semibold text-[var(--text-vivid)]"
          >
            {t("admin.deprecations.heading")}
          </h2>

          {deprecations.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">
              {t("admin.deprecations.empty")}
            </p>
          ) : (
            <ul className="space-y-3">
              {deprecations.map((item, idx) => {
                const title = formatUntrustedValue(
                  item.endpoint ?? item.route ?? item.feature ?? item.id ?? `#${idx + 1}`,
                );
                const sunset = item.sunset ?? item.sunsetAt;
                return (
                  <li
                    key={`${title}-${idx}`}
                    className="rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] p-4 space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold font-mono text-[var(--text-vivid)] break-all">
                        {title}
                      </span>
                      {sunset && (
                        <span className="text-xs text-[var(--text-secondary)]">
                          {t("admin.deprecations.sunsetLabel", {
                            date: formatUntrustedValue(sunset),
                          })}
                        </span>
                      )}
                    </div>
                    {item.message && (
                      <p className="text-sm text-[var(--text-secondary)] break-words">
                        {formatUntrustedValue(item.message)}
                      </p>
                    )}
                    {item.replacement && (
                      <p className="text-xs font-mono text-[var(--text-muted)] break-all">
                        {t("admin.deprecations.replacementLabel", {
                          replacement: formatUntrustedValue(item.replacement),
                        })}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {!loading && <StreamExportPanel />}

      {modalCopy && (
        <ConfirmModal
          isOpen={Boolean(pendingToggle)}
          title={modalCopy.title}
          description={modalCopy.description}
          confirmText={modalCopy.confirmText}
          cancelText={t("admin.actions.cancel")}
          onConfirm={() => void executeToggle()}
          onCancel={closeToggleModal}
          onRetry={() => void executeToggle()}
          status={toggleStatus}
          errorMessage={toggleError ?? t("admin.error.toggleFailed")}
          successMessage={t("admin.pause.updateSuccess")}
          destructive={modalCopy.destructive}
        />
      )}
    </section>
  );
}
