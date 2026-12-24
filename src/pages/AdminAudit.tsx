import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useBackendSession } from "../components/wallet-connect/BackendSessionProvider";
import {
  exportAudit,
  getAuditEntries,
  type AuditEntry,
  type AuditFilters,
} from "../lib/api/auditService";

const PAGE_SIZE = 25;
const filterKeys = [
  "actor",
  "actionType",
  "resourceType",
  "resourceId",
  "dateFrom",
  "dateTo",
] as const;

export default function AdminAudit() {
  const session = useBackendSession();
  const [params, setParams] = useSearchParams();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const offset = Number(params.get("offset") ?? 0) || 0;
  const filters = useMemo<AuditFilters>(() => {
    const next: AuditFilters = { limit: PAGE_SIZE, offset };
    for (const key of filterKeys) {
      const value = params.get(key);
      if (value) next[key] = value;
    }
    return next;
  }, [offset, params]);

  const load = useCallback(() => {
    if (!session.token) return;
    setError(null);
    void getAuditEntries(session.token, filters)
      .then((page) => {
        setEntries(page.entries ?? []);
        setTotal(page.total ?? page.entries?.length ?? 0);
      })
      .catch(setError);
  }, [filters, session.token]);
  useEffect(() => {
    load();
  }, [load]);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set("offset", "0");
    setParams(next);
  };
  const download = async (format: "csv" | "ndjson") => {
    if (!session.token) return;
    const blob = await exportAudit(session.token, format, filters);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `fluxora-audit.${format}`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  if (!session.token || session.status === "loading")
    return (
      <main>
        <h1>Audit log</h1>
        <p>Authenticating operator session…</p>
      </main>
    );
  if (session.status === "error" || session.role !== "operator")
    return (
      <main>
        <h1>Audit log</h1>
        <p role="alert">
          You are not authorized to read the audit log. An operator session with
          audit:read is required.
        </p>
      </main>
    );
  if (error && (error as { status?: number }).status === 403)
    return (
      <main>
        <h1>Audit log</h1>
        <p role="alert">Forbidden: your session does not have audit:read.</p>
      </main>
    );
  if (error)
    return (
      <main>
        <h1>Audit log</h1>
        <p role="alert">Unable to load the audit log.</p>
      </main>
    );

  return (
    <main className="page-shell" aria-labelledby="audit-heading">
      <h1 id="audit-heading">Audit log</h1>
      <div role="search" aria-label="Audit filters">
        {filterKeys.map((key) => (
          <label key={key}>
            {key}
            <input
              value={params.get(key) ?? ""}
              onChange={(event) => setFilter(key, event.target.value)}
            />
          </label>
        ))}
      </div>
      <p aria-live="polite">
        Showing {entries.length} entries, starting at {offset + 1}.
      </p>
      <button type="button" onClick={() => void download("csv")}>
        Export CSV
      </button>{" "}
      <button type="button" onClick={() => void download("ndjson")}>
        Export NDJSON
      </button>
      <table>
        <caption>Audit events</caption>
        <thead>
          <tr>
            <th>Time</th>
            <th>Actor</th>
            <th>Action</th>
            <th>Resource</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td>{entry.timestamp}</td>
              <td>{entry.actor ?? "—"}</td>
              <td>{entry.actionType ?? "—"}</td>
              <td>
                {entry.resourceType ?? "—"} {entry.resourceId ?? ""}
              </td>
              <td>
                <pre>{JSON.stringify(entry.meta ?? {})}</pre>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        disabled={offset === 0}
        onClick={() =>
          setParams(
            new URLSearchParams([
              ...params,
              ["offset", String(Math.max(0, offset - PAGE_SIZE))],
            ]),
          )
        }
      >
        Previous
      </button>{" "}
      <button
        type="button"
        disabled={
          offset + entries.length >= total || entries.length < PAGE_SIZE
        }
        onClick={() =>
          setParams(
            new URLSearchParams([
              ...params,
              ["offset", String(offset + PAGE_SIZE)],
            ]),
          )
        }
      >
        Next
      </button>
    </main>
  );
}
