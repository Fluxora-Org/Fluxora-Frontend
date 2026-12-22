import {
  backendFetchJson,
  BackendFetchError,
  type BackendFetchOptions,
} from "./backendFetch";

export { BackendFetchError as AdminServiceError };

export interface AdminPauseFlags {
  streamCreation: boolean;
  ingestion: boolean;
}

export interface AdminReindexStatus {
  running?: boolean;
  status?: string;
  lastRunAt?: string | null;
  [key: string]: unknown;
}

export interface AdminStatusResponse {
  pauseFlags: AdminPauseFlags;
  reindex?: AdminReindexStatus | null;
}

export interface AdminPauseUpdatePayload {
  streamCreation?: boolean;
  ingestion?: boolean;
}

export interface AdminDeprecationItem {
  id?: string;
  route?: string;
  endpoint?: string;
  feature?: string;
  sunset?: string;
  sunsetAt?: string;
  replacement?: string;
  message?: string;
  [key: string]: unknown;
}

export type AdminDiagnosticsResponse = Record<string, unknown>;

export interface AdminDeprecationsResponse {
  deprecations: AdminDeprecationItem[];
}

function buildAdminHeaders(
  adminKey: string,
  extra?: Record<string, string>,
): Record<string, string> {
  return {
    Authorization: `Bearer ${adminKey}`,
    ...(extra ?? {}),
  };
}

function normalizePauseFlags(raw: unknown): AdminPauseFlags {
  if (!raw || typeof raw !== "object") {
    throw new BackendFetchError(
      "Admin pause response had an unexpected shape",
      "shape",
    );
  }
  const obj = raw as Record<string, unknown>;
  const source =
    obj.pauseFlags && typeof obj.pauseFlags === "object"
      ? (obj.pauseFlags as Record<string, unknown>)
      : obj;

  if (
    typeof source.streamCreation !== "boolean" ||
    typeof source.ingestion !== "boolean"
  ) {
    throw new BackendFetchError(
      "Admin pause flags must contain boolean streamCreation and ingestion fields",
      "shape",
    );
  }

  return {
    streamCreation: source.streamCreation,
    ingestion: source.ingestion,
  };
}

export function isAdminAuthError(error: unknown): boolean {
  return (
    error instanceof BackendFetchError &&
    error.kind === "http" &&
    (error.status === 401 || error.status === 403)
  );
}

export async function getAdminStatus(
  adminKey: string,
  options?: BackendFetchOptions,
): Promise<AdminStatusResponse> {
  const payload = await backendFetchJson<Record<string, unknown>>(
    "/api/admin/status",
    {
      method: "GET",
      headers: buildAdminHeaders(adminKey),
    },
    options,
  );

  const pauseFlags = normalizePauseFlags(payload);
  const reindex =
    payload && typeof payload === "object" && "reindex" in payload
      ? (payload.reindex as AdminReindexStatus | null)
      : undefined;

  return { pauseFlags, reindex };
}

export async function getAdminPause(
  adminKey: string,
  options?: BackendFetchOptions,
): Promise<AdminPauseFlags> {
  const payload = await backendFetchJson<unknown>(
    "/api/admin/pause",
    {
      method: "GET",
      headers: buildAdminHeaders(adminKey),
    },
    options,
  );

  return normalizePauseFlags(payload);
}

export async function updateAdminPause(
  adminKey: string,
  update: AdminPauseUpdatePayload,
  options?: BackendFetchOptions,
): Promise<AdminPauseFlags> {
  const hasStreamCreation = typeof update.streamCreation === "boolean";
  const hasIngestion = typeof update.ingestion === "boolean";

  if (!hasStreamCreation && !hasIngestion) {
    throw new BackendFetchError(
      "Pause update requires at least one boolean field: streamCreation or ingestion",
      "shape",
    );
  }

  const body: AdminPauseUpdatePayload = {};
  if (hasStreamCreation) body.streamCreation = update.streamCreation;
  if (hasIngestion) body.ingestion = update.ingestion;

  const payload = await backendFetchJson<unknown>(
    "/api/admin/pause",
    {
      method: "PUT",
      headers: buildAdminHeaders(adminKey, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(body),
    },
    options,
  );

  return normalizePauseFlags(payload);
}

export async function getAdminDiagnostics(
  adminKey: string,
  options?: BackendFetchOptions,
): Promise<AdminDiagnosticsResponse> {
  const payload = await backendFetchJson<unknown>(
    "/api/admin/diagnostics",
    {
      method: "GET",
      headers: buildAdminHeaders(adminKey),
    },
    options,
  );

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new BackendFetchError(
      "Admin diagnostics response must be an object",
      "shape",
    );
  }

  return payload as AdminDiagnosticsResponse;
}

export async function getAdminDeprecations(
  adminKey: string,
  options?: BackendFetchOptions,
): Promise<AdminDeprecationItem[]> {
  const payload = await backendFetchJson<unknown>(
    "/api/admin/deprecations",
    {
      method: "GET",
      headers: buildAdminHeaders(adminKey),
    },
    options,
  );

  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is AdminDeprecationItem =>
        Boolean(item) && typeof item === "object",
    );
  }

  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const list = record.deprecations ?? record.items;
    if (Array.isArray(list)) {
      return list.filter(
        (item): item is AdminDeprecationItem =>
          Boolean(item) && typeof item === "object",
      );
    }
  }

  return [];
}
