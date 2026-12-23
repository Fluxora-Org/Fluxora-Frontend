import {
  backendFetchJson,
  getBackendBaseUrl,
  joinBackendUrl,
} from "./backendFetch";

export interface AuditFilters {
  actor?: string;
  actionType?: string;
  resourceType?: string;
  resourceId?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor?: string;
  actionType?: string;
  resourceType?: string;
  resourceId?: string;
  meta?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AuditPage {
  entries: AuditEntry[];
  total?: number;
  limit?: number;
  offset?: number;
}

function query(filters: AuditFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const result = params.toString();
  return result ? `?${result}` : "";
}

export function getAuditEntries(
  token: string,
  filters: AuditFilters,
  signal?: AbortSignal,
): Promise<AuditPage> {
  return backendFetchJson<AuditPage>(`/api/audit${query(filters)}`, {
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function exportAudit(
  token: string,
  format: "csv" | "ndjson",
  filters: AuditFilters,
): Promise<Blob> {
  const response = await fetch(
    joinBackendUrl(
      getBackendBaseUrl(),
      `/api/audit/export${query({ ...filters, format } as AuditFilters & { format: string })}`,
    ),
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: format === "csv" ? "text/csv" : "application/x-ndjson",
      },
    },
  );
  if (!response.ok) throw new Error(`Audit export failed (${response.status})`);
  return response.blob();
}
