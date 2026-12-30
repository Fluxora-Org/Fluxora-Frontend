import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  Download,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
} from "lucide-react";
import { useI18n } from "../../i18n";
import { getSessionState, subscribeSession } from "../../lib/api/session";
import {
  exportAllStreams,
  StreamsExportError,
  type StreamExportAuth,
  type StreamsExportErrorKind,
} from "../../lib/api/streamsExport";
import { triggerBlobDownload } from "../../utils/csvEscape";
import {
  StreamExportAssembler,
  type StreamExportFormat,
} from "../../utils/streamExportAssembler";

type ExportStatus = "idle" | "exporting" | "cancelled" | "error" | "completed";
type AuthMode = "jwt" | "apiKey";

interface ExportErrorState {
  kind: StreamsExportErrorKind | "generic";
  message: string;
  requestId?: string;
}

function formatCursorPreview(cursor: string): string {
  if (cursor.length <= 28) return cursor;
  return `${cursor.slice(0, 14)}…${cursor.slice(-10)}`;
}

export function StreamExportPanel() {
  const { t } = useI18n();
  const session = useSyncExternalStore(
    subscribeSession,
    getSessionState,
    getSessionState,
  );

  const [format, setFormat] = useState<StreamExportFormat>("ndjson");
  const [authMode, setAuthMode] = useState<AuthMode>(() =>
    session.token && session.role === "operator" ? "jwt" : "apiKey",
  );
  // Session-only in-memory API key; never written to localStorage/sessionStorage.
  const [apiKeyInput, setApiKeyInput] = useState("");

  const [status, setStatus] = useState<ExportStatus>("idle");
  const [recordCount, setRecordCount] = useState(0);
  const [pagesCommitted, setPagesCommitted] = useState(0);
  const [lastCursor, setLastCursor] = useState<string | null>(null);
  const [error, setError] = useState<ExportErrorState | null>(null);
  const [downloadFileName, setDownloadFileName] = useState<string | null>(null);

  const assemblerRef = useRef<StreamExportAssembler | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastCursorRef = useRef<string | null>(null);
  const completedBlobRef = useRef<Blob | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const resolveAuth = (): StreamExportAuth | null => {
    if (authMode === "apiKey") {
      const trimmed = apiKeyInput.trim();
      return trimmed ? { type: "apiKey", apiKey: trimmed } : null;
    }
    return session.token ? { type: "jwt", token: session.token } : null;
  };

  const hasCredential =
    authMode === "apiKey"
      ? apiKeyInput.trim().length > 0
      : Boolean(session.token);

  const canResume =
    (status === "error" || status === "cancelled") &&
    lastCursor !== null &&
    hasCredential;

  const resetProgressState = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    assemblerRef.current = null;
    completedBlobRef.current = null;
    lastCursorRef.current = null;
    setStatus("idle");
    setRecordCount(0);
    setPagesCommitted(0);
    setLastCursor(null);
    setError(null);
    setDownloadFileName(null);
  };

  const handleFormatChange = (nextFormat: StreamExportFormat) => {
    if (status === "exporting" || nextFormat === format) return;
    resetProgressState();
    setFormat(nextFormat);
  };

  const runExport = async (resume: boolean) => {
    const auth = resolveAuth();
    if (!auth) return;

    let assembler: StreamExportAssembler;
    if (resume && assemblerRef.current && assemblerRef.current.format === format) {
      assembler = assemblerRef.current;
    } else {
      assembler = new StreamExportAssembler({ format });
      assemblerRef.current = assembler;
      completedBlobRef.current = null;
      lastCursorRef.current = null;
      setLastCursor(null);
      setRecordCount(0);
      setPagesCommitted(0);
      setDownloadFileName(null);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setStatus("exporting");
    setError(null);

    const resumeCursor = resume ? lastCursorRef.current : null;

    try {
      await exportAllStreams({
        auth,
        resumeFrom: resumeCursor,
        signal: controller.signal,
        onRecord: (record, meta) => {
          assembler.appendRecord(record, meta.raw, meta.rawLine);
          setRecordCount(assembler.getRecordCount());
        },
        onCursor: (cursor) => {
          assembler.commitCheckpoint();
          lastCursorRef.current = cursor;
          setLastCursor(cursor);
          setPagesCommitted((prev) => prev + 1);
        },
      });

      const blob = assembler.toBlob();
      completedBlobRef.current = blob;
      const fileName = `fluxora-streams-export-${Date.now()}.${assembler.getFileExtension()}`;
      setDownloadFileName(fileName);
      setRecordCount(assembler.getRecordCount());
      setStatus("completed");
      triggerBlobDownload(blob, fileName);
    } catch (err) {
      assembler.rollbackUncommitted();
      setRecordCount(assembler.getRecordCount());

      if (
        controller.signal.aborted ||
        ((err instanceof DOMException || err instanceof Error) &&
          err.name === "AbortError")
      ) {
        setStatus("cancelled");
        return;
      }

      if (err instanceof StreamsExportError) {
        if (err.lastCursor && !lastCursorRef.current) {
          lastCursorRef.current = err.lastCursor;
          setLastCursor(err.lastCursor);
        }
        setError({
          kind: err.kind,
          message: err.message,
          requestId: err.requestId,
        });
      } else {
        setError({
          kind: "generic",
          message:
            err instanceof Error && err.message
              ? err.message
              : t("admin.export.errorGeneric"),
        });
      }
      setStatus("error");
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleDownloadAgain = () => {
    if (!completedBlobRef.current || !downloadFileName) return;
    triggerBlobDownload(completedBlobRef.current, downloadFileName);
  };

  const statusMessage = (() => {
    switch (status) {
      case "exporting":
        return t("admin.export.statusExporting", {
          count: recordCount,
          pages: pagesCommitted,
        });
      case "cancelled":
        return lastCursor
          ? t("admin.export.statusCancelled", { count: recordCount })
          : t("admin.export.statusCancelledNoCursor");
      case "error":
        return t("admin.export.statusError", { count: recordCount });
      case "completed":
        return t("admin.export.statusCompleted", {
          count: recordCount,
          fileName: downloadFileName ?? "",
        });
      default:
        return t("admin.export.statusIdle");
    }
  })();

  const isExporting = status === "exporting";

  return (
    <div
      className="rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 space-y-5"
      aria-labelledby="admin-stream-export-heading"
    >
      <div>
        <h2
          id="admin-stream-export-heading"
          className="text-lg font-semibold text-[var(--text-vivid)]"
        >
          {t("admin.export.heading")}
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          {t("admin.export.description")}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Format selection */}
        <fieldset className="space-y-2.5 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            {t("admin.export.formatLegend")}
          </legend>

          <label className="flex items-start gap-2.5 text-sm text-[var(--text-vivid)] cursor-pointer">
            <input
              type="radio"
              name="stream-export-format"
              value="ndjson"
              checked={format === "ndjson"}
              disabled={isExporting}
              onChange={() => handleFormatChange("ndjson")}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">
                {t("admin.export.formatNdjson")}
              </span>
              <span className="block text-xs text-[var(--text-secondary)]">
                {t("admin.export.formatNdjsonHelp")}
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-[var(--text-vivid)] cursor-pointer">
            <input
              type="radio"
              name="stream-export-format"
              value="csv"
              checked={format === "csv"}
              disabled={isExporting}
              onChange={() => handleFormatChange("csv")}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">
                {t("admin.export.formatCsv")}
              </span>
              <span className="block text-xs text-[var(--text-secondary)]">
                {t("admin.export.formatCsvHelp")}
              </span>
            </span>
          </label>
        </fieldset>

        {/* Auth selection */}
        <fieldset className="space-y-2.5 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            {t("admin.export.authLegend")}
          </legend>

          <label className="flex items-start gap-2.5 text-sm text-[var(--text-vivid)] cursor-pointer">
            <input
              type="radio"
              name="stream-export-auth"
              value="jwt"
              checked={authMode === "jwt"}
              disabled={isExporting}
              onChange={() => setAuthMode("jwt")}
              className="mt-1"
            />
            <span>
              <span className="block font-medium">
                {t("admin.export.authJwt")}
              </span>
              <span className="block text-xs text-[var(--text-secondary)]">
                {session.token
                  ? session.role === "operator"
                    ? t("admin.export.authJwtReady")
                    : t("admin.export.authJwtNonOperator", {
                        role: session.role ?? "viewer",
                      })
                  : t("admin.export.authJwtMissing")}
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-sm text-[var(--text-vivid)] cursor-pointer">
            <input
              type="radio"
              name="stream-export-auth"
              value="apiKey"
              checked={authMode === "apiKey"}
              disabled={isExporting}
              onChange={() => setAuthMode("apiKey")}
              className="mt-1"
            />
            <span className="block font-medium">
              {t("admin.export.authApiKey")}
            </span>
          </label>

          {authMode === "apiKey" && (
            <div className="space-y-1 pl-6 pt-1">
              <label
                htmlFor="stream-export-api-key"
                className="block text-xs font-medium text-[var(--text-vivid)]"
              >
                {t("admin.export.apiKeyLabel")}
              </label>
              <input
                id="stream-export-api-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                disabled={isExporting}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={t("admin.export.apiKeyPlaceholder")}
                className="w-full rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-base)] px-3 py-2 text-sm text-[var(--text-vivid)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              />
              <p className="text-xs text-[var(--text-muted)]">
                {t("admin.export.apiKeyMemoryNotice")}
              </p>
            </div>
          )}
        </fieldset>
      </div>

      {/* Live progress status */}
      <div
        role="status"
        aria-live="polite"
        aria-label={t("admin.export.heading")}
        className="rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-4 py-3 text-sm text-[var(--text-vivid)] space-y-1"
      >
        <p className="font-medium">{statusMessage}</p>
        {lastCursor && (
          <p className="text-xs font-mono text-[var(--text-secondary)] break-all">
            {t("admin.export.cursorLabel", {
              cursor: formatCursorPreview(lastCursor),
            })}
          </p>
        )}
      </div>

      {/* Error / 403 explanation */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200"
        >
          {error.kind === "forbidden" ? (
            <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <div className="space-y-1">
            {error.kind === "forbidden" && (
              <>
                <p className="font-semibold">
                  {t("admin.export.forbiddenTitle")}
                </p>
                <p>{t("admin.export.forbiddenExplanation")}</p>
              </>
            )}
            <p className={error.kind === "forbidden" ? "text-xs opacity-90" : ""}>
              {error.message}
            </p>
            {error.requestId && (
              <p className="text-xs font-mono opacity-80">
                Request ID: {error.requestId}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => void runExport(false)}
          disabled={isExporting || !hasCredential}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent)]"
        >
          <Play size={16} aria-hidden="true" />
          {t("admin.export.startButton")}
        </button>

        {isExporting && (
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex items-center gap-2 rounded-xl border border-red-400 bg-[var(--surface-base)] px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Square size={16} aria-hidden="true" />
            {t("admin.export.cancelButton")}
          </button>
        )}

        {canResume && (
          <button
            type="button"
            onClick={() => void runExport(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-elevated)] px-4 py-2 text-sm font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-sunken)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <RotateCcw size={16} aria-hidden="true" />
            {t("admin.export.resumeButton")}
          </button>
        )}

        {status === "completed" && completedBlobRef.current && (
          <button
            type="button"
            onClick={handleDownloadAgain}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-4 py-2 text-sm font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Download size={16} aria-hidden="true" />
            {t("admin.export.downloadAgainButton")}
          </button>
        )}

        {status !== "idle" && !isExporting && (
          <button
            type="button"
            onClick={resetProgressState}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-base)] px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-vivid)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {t("admin.export.resetButton")}
          </button>
        )}
      </div>
    </div>
  );
}
