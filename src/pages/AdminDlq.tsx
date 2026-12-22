import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Eye,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmModal, type TransactionStatus } from "../components/common/ConfirmModal";
import { Pagination } from "../components/Pagination";
import { useI18n } from "../i18n";
import {
  deleteDlqEntry,
  DlqServiceError,
  getDlqEntry,
  listDlqEntries,
  purgeDlqEntries,
  replayDlqEntry,
  resumeDlqConsumer,
  type DlqEntry,
} from "../lib/api/dlqService";

const PAYLOAD_TRUNCATE_LIMIT = 500;
const DEFAULT_PAGE_SIZE = 20;

export function formatPayloadSafe(
  payload: unknown,
  expanded: boolean,
): { text: string; isTruncated: boolean } {
  let raw: string;
  if (typeof payload === "string") {
    raw = payload;
  } else {
    try {
      raw = JSON.stringify(payload, null, 2) ?? "";
    } catch {
      raw = String(payload);
    }
  }
  if (!expanded && raw.length > PAYLOAD_TRUNCATE_LIMIT) {
    return {
      text: `${raw.slice(0, PAYLOAD_TRUNCATE_LIMIT)}…`,
      isTruncated: true,
    };
  }
  return { text: raw, isTruncated: false };
}

type ModalAction =
  | { type: "replay"; entry: DlqEntry }
  | { type: "delete"; entry: DlqEntry }
  | { type: "resume"; topic: string }
  | null;

export default function AdminDlq() {
  const { t } = useI18n();

  const [entries, setEntries] = useState<DlqEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [suspendedTopics, setSuspendedTopics] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_PAGE_SIZE);

  // Filter inputs & applied filters
  const [topicInput, setTopicInput] = useState("");
  const [tenantInput, setTenantInput] = useState("");
  const [appliedTopic, setAppliedTopic] = useState("");
  const [appliedTenant, setAppliedTenant] = useState("");

  // Load states
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<
    | { kind: "unauthorized" | "forbidden" | "generic"; message: string }
    | null
  >(null);

  // Polite live-region announcement
  const [announcement, setAnnouncement] = useState("");

  // 409 CONSUMER_SUSPENDED banner state
  const [suspendedPromptTopic, setSuspendedPromptTopic] = useState<string | null>(
    null,
  );

  // Detail drawer state
  const [inspectedEntry, setInspectedEntry] = useState<DlqEntry | null>(null);
  const [payloadExpanded, setPayloadExpanded] = useState(false);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);

  // ConfirmModal state for replay / delete / resume
  const [modalAction, setModalAction] = useState<ModalAction>(null);
  const [modalStatus, setModalStatus] = useState<TransactionStatus>("idle");
  const [modalError, setModalError] = useState<string | undefined>(undefined);

  // Purge modal state (requires typing topic name or count)
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [purgeInput, setPurgeInput] = useState("");
  const [purgePending, setPurgePending] = useState(false);
  const [purgeError, setPurgeError] = useState<string | null>(null);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    setErrorState(null);
    try {
      const offset = (page - 1) * limit;
      const res = await listDlqEntries({
        limit,
        offset,
        topic: appliedTopic || undefined,
        tenantId: appliedTenant || undefined,
      });
      setEntries(res.entries);
      setTotal(res.total);
      setSuspendedTopics(res.suspendedTopics);
    } catch (err) {
      if (err instanceof DlqServiceError) {
        if (err.kind === "unauthorized") {
          setErrorState({ kind: "unauthorized", message: err.message });
        } else if (err.kind === "forbidden") {
          setErrorState({ kind: "forbidden", message: err.message });
        } else {
          setErrorState({ kind: "generic", message: err.message });
        }
      } else {
        setErrorState({
          kind: "generic",
          message: err instanceof Error ? err.message : "Unknown error",
        });
      }
    } finally {
      setLoading(false);
    }
  }, [page, limit, appliedTopic, appliedTenant]);

  useEffect(() => {
    void fetchEntries();
  }, [fetchEntries]);

  // Close drawer on Escape
  useEffect(() => {
    if (!inspectedEntry) return;
    drawerCloseRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setInspectedEntry(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectedEntry]);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedTopic(topicInput.trim());
    setAppliedTenant(tenantInput.trim());
  };

  const handleClearFilters = () => {
    setTopicInput("");
    setTenantInput("");
    setAppliedTopic("");
    setAppliedTenant("");
    setPage(1);
  };

  const handleInspect = async (entry: DlqEntry) => {
    setPayloadExpanded(false);
    setInspectedEntry(entry);
    try {
      const full = await getDlqEntry(entry.id);
      setInspectedEntry(full);
    } catch {
      // Keep the row entry already loaded if detail fetch fails
    }
  };

  const closeModal = () => {
    setModalAction(null);
    setModalStatus("idle");
    setModalError(undefined);
  };

  const handleModalConfirm = async () => {
    if (!modalAction) return;

    if (modalAction.type === "delete") {
      const target = modalAction.entry;
      const previousEntries = entries;
      const previousTotal = total;

      // Optimistic removal
      setEntries((prev) => prev.filter((item) => item.id !== target.id));
      setTotal((prev) => Math.max(0, prev - 1));
      if (inspectedEntry?.id === target.id) {
        setInspectedEntry(null);
      }
      closeModal();

      try {
        await deleteDlqEntry(target.id);
        setAnnouncement(t("dlq.status.deleted", { id: target.id }));
      } catch {
        // Rollback on failure
        setEntries(previousEntries);
        setTotal(previousTotal);
        setAnnouncement(t("dlq.status.deleteFailed", { id: target.id }));
      }
      return;
    }

    setModalStatus("pending");
    setModalError(undefined);

    if (modalAction.type === "replay") {
      const target = modalAction.entry;
      try {
        await replayDlqEntry(target.id);
        setEntries((prev) => prev.filter((item) => item.id !== target.id));
        setTotal((prev) => Math.max(0, prev - 1));
        setAnnouncement(t("dlq.status.replayed", { id: target.id }));
        closeModal();
      } catch (err) {
        if (err instanceof DlqServiceError && err.kind === "consumer_suspended") {
          setSuspendedPromptTopic(target.topic);
          setSuspendedTopics((prev) =>
            prev.includes(target.topic) ? prev : [...prev, target.topic],
          );
          setAnnouncement(
            t("dlq.status.replaySuspended", {
              id: target.id,
              topic: target.topic,
            }),
          );
          closeModal();
        } else {
          setModalStatus("error");
          setModalError(
            err instanceof Error ? err.message : "Failed to replay entry.",
          );
        }
      }
      return;
    }

    if (modalAction.type === "resume") {
      const { topic } = modalAction;
      try {
        await resumeDlqConsumer(topic);
        setSuspendedTopics((prev) => prev.filter((item) => item !== topic));
        if (suspendedPromptTopic === topic) {
          setSuspendedPromptTopic(null);
        }
        setAnnouncement(t("dlq.status.resumed", { topic }));
        closeModal();
      } catch (err) {
        setModalStatus("error");
        setModalError(
          err instanceof Error ? err.message : t("dlq.status.resumeFailed", { topic }),
        );
        setAnnouncement(t("dlq.status.resumeFailed", { topic }));
      }
    }
  };

  const expectedPurgeToken = appliedTopic || String(total);
  const canConfirmPurge =
    purgeInput.trim() !== "" && purgeInput.trim() === expectedPurgeToken;

  const handlePurgeConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirmPurge || purgePending) return;
    setPurgePending(true);
    setPurgeError(null);
    try {
      const result = await purgeDlqEntries({
        topic: appliedTopic || undefined,
        tenantId: appliedTenant || undefined,
      });
      const purgedCount = result.purged ?? total;
      setPurgeOpen(false);
      setPurgeInput("");
      setAnnouncement(t("dlq.status.purged", { count: purgedCount }));
      setPage(1);
      await fetchEntries();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t("dlq.status.purgeFailed");
      setPurgeError(msg);
      setAnnouncement(t("dlq.status.purgeFailed"));
    } finally {
      setPurgePending(false);
    }
  };

  const suspendedSet = new Set(suspendedTopics);

  const modalProps = (() => {
    if (!modalAction) return null;
    if (modalAction.type === "replay") {
      return {
        title: t("dlq.modal.replayTitle"),
        description: t("dlq.modal.replayDesc", {
          id: modalAction.entry.id,
          topic: modalAction.entry.topic,
        }),
        confirmText: t("dlq.modal.replayConfirm"),
        destructive: false,
      };
    }
    if (modalAction.type === "delete") {
      return {
        title: t("dlq.modal.deleteTitle"),
        description: t("dlq.modal.deleteDesc", {
          id: modalAction.entry.id,
          topic: modalAction.entry.topic,
        }),
        confirmText: t("dlq.modal.deleteConfirm"),
        destructive: true,
      };
    }
    return {
      title: t("dlq.modal.resumeTitle"),
      description: t("dlq.modal.resumeDesc", { topic: modalAction.topic }),
      confirmText: t("dlq.modal.resumeConfirm"),
      destructive: false,
    };
  })();

  const formattedPayload = inspectedEntry
    ? formatPayloadSafe(inspectedEntry.payload, payloadExpanded)
    : null;

  return (
    <main
      id="main-content"
      className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6"
    >
      {/* Polite live region for action announcements */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="dlq-live-status"
        className="sr-only"
      >
        {announcement}
      </div>

      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-vivid)]">
            {t("dlq.title")}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t("dlq.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void fetchEntries()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-base)] px-4 py-2 text-sm font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)]"
          >
            <RefreshCw size={16} aria-hidden="true" />
            {t("dlq.actions.refresh")}
          </button>
          <button
            type="button"
            onClick={() => {
              setPurgeInput("");
              setPurgeError(null);
              setPurgeOpen(true);
            }}
            disabled={loading || total === 0 || errorState !== null}
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 size={16} aria-hidden="true" />
            {t("dlq.actions.purge")}
          </button>
        </div>
      </div>

      {/* 409 CONSUMER_SUSPENDED banner */}
      {suspendedPromptTopic && (
        <div
          role="alert"
          data-testid="dlq-suspended-banner"
          className="flex flex-col gap-3 rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold">
                {t("dlq.suspendedBanner.title", { topic: suspendedPromptTopic })}
              </h2>
              <p className="mt-1 text-sm">
                {t("dlq.suspendedBanner.desc")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setModalAction({ type: "resume", topic: suspendedPromptTopic })
            }
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-amber-700 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-800"
          >
            <Play size={16} aria-hidden="true" />
            {t("dlq.actions.resumeConsumer")}
          </button>
        </div>
      )}

      {/* Filters */}
      <form
        onSubmit={handleApplyFilters}
        className="flex flex-wrap items-end gap-4 rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-4"
      >
        <div className="flex flex-col gap-1 min-w-[200px] flex-1">
          <label
            htmlFor="dlq-filter-topic"
            className="text-xs font-semibold text-[var(--text-secondary)]"
          >
            {t("dlq.filters.topicLabel")}
          </label>
          <input
            id="dlq-filter-topic"
            type="text"
            value={topicInput}
            onChange={(e) => setTopicInput(e.target.value)}
            placeholder={t("dlq.filters.topicPlaceholder")}
            className="rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-3 py-2 text-sm text-[var(--text-vivid)]"
          />
        </div>
        <div className="flex flex-col gap-1 min-w-[200px] flex-1">
          <label
            htmlFor="dlq-filter-tenant"
            className="text-xs font-semibold text-[var(--text-secondary)]"
          >
            {t("dlq.filters.tenantLabel")}
          </label>
          <input
            id="dlq-filter-tenant"
            type="text"
            value={tenantInput}
            onChange={(e) => setTenantInput(e.target.value)}
            placeholder={t("dlq.filters.tenantPlaceholder")}
            className="rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-3 py-2 text-sm text-[var(--text-vivid)]"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            {t("dlq.filters.apply")}
          </button>
          <button
            type="button"
            onClick={handleClearFilters}
            className="rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-4 py-2 text-sm font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)]"
          >
            {t("dlq.filters.clear")}
          </button>
        </div>
      </form>

      {/* Error states: distinct 401 / 403 / generic */}
      {errorState?.kind === "unauthorized" && (
        <section
          role="alert"
          data-testid="dlq-error-401"
          className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-950"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert size={20} aria-hidden="true" />
            <h2 className="text-base font-bold">
              {t("dlq.error.unauthorizedTitle")}
            </h2>
          </div>
          <p className="mt-2 text-sm">{t("dlq.error.unauthorizedDesc")}</p>
        </section>
      )}

      {errorState?.kind === "forbidden" && (
        <section
          role="alert"
          data-testid="dlq-error-403"
          className="rounded-xl border border-red-300 bg-red-50 p-6 text-red-950"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert size={20} aria-hidden="true" />
            <h2 className="text-base font-bold">
              {t("dlq.error.forbiddenTitle")}
            </h2>
          </div>
          <p className="mt-2 text-sm">{t("dlq.error.forbiddenDesc")}</p>
        </section>
      )}

      {errorState?.kind === "generic" && (
        <section
          role="alert"
          data-testid="dlq-error-generic"
          className="rounded-xl border border-red-300 bg-red-50 p-6 text-red-950"
        >
          <h2 className="text-base font-bold">{t("dlq.error.genericTitle")}</h2>
          <p className="mt-1 text-sm">{errorState.message}</p>
          <button
            type="button"
            onClick={() => void fetchEntries()}
            className="mt-3 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800"
          >
            {t("dlq.error.retry")}
          </button>
        </section>
      )}

      {/* Table */}
      {!errorState && (
        <div className="overflow-x-auto rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-base)]">
          {loading ? (
            <p className="p-8 text-center text-sm text-[var(--text-secondary)]">
              {t("dlq.loading")}
            </p>
          ) : entries.length === 0 ? (
            <p className="p-8 text-center text-sm text-[var(--text-secondary)]">
              {t("dlq.empty")}
            </p>
          ) : (
            <table
              aria-label={t("dlq.table.ariaLabel")}
              className="w-full border-collapse text-left text-sm"
            >
              <thead>
                <tr className="border-b border-[var(--border-neutral)] bg-[var(--surface-sunken)] text-xs uppercase text-[var(--text-secondary)]">
                  <th scope="col" className="px-4 py-3">
                    {t("dlq.table.id")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("dlq.table.topic")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("dlq.table.tenant")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("dlq.table.error")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("dlq.table.attempts")}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t("dlq.table.createdAt")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    {t("dlq.table.actions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-neutral)]">
                {entries.map((entry) => {
                  const isSuspended = suspendedSet.has(entry.topic);
                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-[var(--surface-elevated)]"
                    >
                      <td className="px-4 py-3 font-mono text-xs text-[var(--text-vivid)]">
                        {entry.id}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-vivid)]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{entry.topic}</span>
                          {isSuspended && (
                            <span
                              data-testid={`suspended-badge-${entry.id}`}
                              className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"
                            >
                              {t("dlq.badge.suspended")}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {entry.tenantId ?? "—"}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-[var(--text-secondary)]">
                        {entry.error || "—"}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-vivid)]">
                        {entry.attempts}
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                        {entry.createdAt || "—"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleInspect(entry)}
                            aria-label={`${t("dlq.actions.inspect")} ${entry.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-neutral)] px-2.5 py-1 text-xs font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-sunken)]"
                          >
                            <Eye size={14} aria-hidden="true" />
                            {t("dlq.actions.inspect")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setModalAction({ type: "replay", entry })
                            }
                            aria-label={`${t("dlq.actions.replay")} ${entry.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-neutral)] px-2.5 py-1 text-xs font-semibold text-[var(--text-vivid)] hover:bg-[var(--surface-sunken)]"
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                            {t("dlq.actions.replay")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setModalAction({ type: "delete", entry })
                            }
                            aria-label={`${t("dlq.actions.delete")} ${entry.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-300 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            {t("dlq.actions.delete")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Pagination */}
      {!errorState && total > 0 && (
        <Pagination
          totalItems={total}
          itemsPerPage={limit}
          currentPage={page}
          onPageChange={setPage}
          onItemsPerPageChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
        />
      )}

      {/* Detail Drawer */}
      {inspectedEntry && formattedPayload && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dlq-drawer-title"
          data-testid="dlq-detail-drawer"
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
        >
          <div className="flex h-full w-full max-w-xl flex-col bg-[var(--surface-base)] p-6 shadow-2xl overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[var(--border-neutral)] pb-4">
              <h2
                id="dlq-drawer-title"
                className="text-lg font-bold text-[var(--text-vivid)]"
              >
                {t("dlq.drawer.title")}
              </h2>
              <button
                ref={drawerCloseRef}
                type="button"
                onClick={() => setInspectedEntry(null)}
                aria-label={t("dlq.drawer.close")}
                className="rounded-lg p-2 text-[var(--text-secondary)] hover:text-[var(--text-vivid)]"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("dlq.table.id")}
                </dt>
                <dd className="font-mono text-[var(--text-vivid)]">
                  {inspectedEntry.id}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("dlq.table.topic")}
                </dt>
                <dd className="text-[var(--text-vivid)]">
                  {inspectedEntry.topic}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("dlq.table.tenant")}
                </dt>
                <dd className="text-[var(--text-vivid)]">
                  {inspectedEntry.tenantId ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("dlq.table.attempts")}
                </dt>
                <dd className="text-[var(--text-vivid)]">
                  {inspectedEntry.attempts}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs font-semibold text-[var(--text-secondary)]">
                  {t("dlq.table.error")}
                </dt>
                <dd className="text-[var(--text-vivid)]">
                  {inspectedEntry.error || "—"}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex-1 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  {t("dlq.drawer.payloadLabel")}
                </h3>
                {(formattedPayload.isTruncated || payloadExpanded) && (
                  <button
                    type="button"
                    onClick={() => setPayloadExpanded((prev) => !prev)}
                    className="text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    {payloadExpanded
                      ? t("dlq.drawer.showLess")
                      : t("dlq.drawer.showMore")}
                  </button>
                )}
              </div>
              {formattedPayload.isTruncated && (
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("dlq.drawer.truncatedNotice", {
                    limit: PAYLOAD_TRUNCATE_LIMIT,
                  })}
                </p>
              )}
              <pre
                data-testid="dlq-drawer-payload"
                className="max-h-96 overflow-auto rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] p-4 text-xs font-mono text-[var(--text-vivid)] whitespace-pre-wrap break-all"
              >
                <code>{formattedPayload.text}</code>
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* ConfirmModal for Replay / Delete / Resume */}
      {modalProps && (
        <ConfirmModal
          isOpen={modalAction !== null}
          title={modalProps.title}
          description={modalProps.description}
          confirmText={modalProps.confirmText}
          cancelText={t("dlq.modal.cancel")}
          destructive={modalProps.destructive}
          status={modalStatus}
          errorMessage={modalError}
          onConfirm={() => void handleModalConfirm()}
          onRetry={() => void handleModalConfirm()}
          onCancel={closeModal}
        />
      )}

      {/* Purge Confirmation Modal (requires typing topic name or count) */}
      {purgeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dlq-purge-title"
          aria-describedby="dlq-purge-desc"
          data-testid="dlq-purge-modal"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handlePurgeConfirm}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border-neutral)] bg-[var(--surface-base)] p-6 shadow-2xl"
          >
            <h2
              id="dlq-purge-title"
              className="text-lg font-bold text-[var(--text-vivid)]"
            >
              {t("dlq.modal.purgeTitle")}
            </h2>
            <p
              id="dlq-purge-desc"
              className="text-sm text-[var(--text-secondary)]"
            >
              {t("dlq.modal.purgeDesc", {
                count: total,
                expected: expectedPurgeToken,
              })}
            </p>
            <div className="space-y-1">
              <label
                htmlFor="dlq-purge-confirm-input"
                className="block text-xs font-semibold text-[var(--text-vivid)]"
              >
                {t("dlq.modal.purgeInputLabel", {
                  expected: expectedPurgeToken,
                })}
              </label>
              <input
                id="dlq-purge-confirm-input"
                type="text"
                value={purgeInput}
                onChange={(e) => setPurgeInput(e.target.value)}
                autoComplete="off"
                className="w-full rounded-lg border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-3 py-2 text-sm text-[var(--text-vivid)]"
              />
            </div>
            {purgeError && (
              <p role="alert" className="text-sm text-red-600">
                {purgeError}
              </p>
            )}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={!canConfirmPurge || purgePending}
                className="flex-1 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("dlq.modal.purgeConfirm")}
              </button>
              <button
                type="button"
                onClick={() => setPurgeOpen(false)}
                disabled={purgePending}
                className="rounded-xl border border-[var(--border-neutral)] bg-[var(--surface-sunken)] px-4 py-2.5 text-sm font-semibold text-[var(--text-vivid)]"
              >
                {t("dlq.modal.cancel")}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
