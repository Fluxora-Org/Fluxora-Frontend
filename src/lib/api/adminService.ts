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
export interface AdminApiKey {
  id: string;
  name: string;
  scopes?: string[];
  active?: boolean;
  createdAt?: string;
  rotatedAt?: string;
  [key: string]: unknown;
}

export interface AdminStatusResponse {
  pauseFlags: AdminPauseFlags;
  reindex?: AdminReindexStatus | null;
export interface AdminApiKeySecret {
  apiKey: AdminApiKey;
  secret: string;
}

export interface AdminPauseUpdatePayload {
  streamCreation?: boolean;
  ingestion?: boolean;
export class AdminServiceError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = "AdminServiceError";
    this.status = status;
    this.code = code;
  }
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
function getBaseUrl(): string {
  const raw = typeof import.meta.env.VITE_API_URL === "string"
    ? import.meta.env.VITE_API_URL.trim()
    : "";
  return (raw || "http://localhost:3000").replace(/\/$/, "");
}

export type AdminDiagnosticsResponse = Record<string, unknown>;

export interface AdminDeprecationsResponse {
  deprecations: AdminDeprecationItem[];
function joinUrl(path: string): string {
  return `${getBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

function buildAdminHeaders(
  adminKey: string,
  extra?: Record<string, string>,
): Record<string, string> {
async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function validateApiKey(value: unknown): AdminApiKey | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = optionalString(record.id);
  const name = optionalString(record.name);
  if (!id || !name) return null;

  const scopes = Array.isArray(record.scopes)
    ? record.scopes.filter((scope): scope is string => typeof scope === "string")
    : undefined;

  return {
    Authorization: `Bearer ${adminKey}`,
    ...(extra ?? {}),
    ...record,
    id,
    name,
    scopes,
    active: optionalBoolean(record.active),
    createdAt:
      optionalString(record.createdAt) ??
      optionalString(record.created_at),
    rotatedAt:
      optionalString(record.rotatedAt) ??
      optionalString(record.rotated_at) ??
      optionalString(record.updatedAt) ??
      optionalString(record.updated_at),
  };
}

function normalizePauseFlags(raw: unknown): AdminPauseFlags {
  if (!raw || typeof raw !== "object") {
    throw new BackendFetchError(
      "Admin pause response had an unexpected shape",
      "shape",
    );
function parseError(payload: unknown, status: number): AdminServiceError {
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : {};
  const code = optionalString(record.code);
  const message =
    optionalString(record.message) ??
    (status === 404 ? "API key not found" : "The API key request failed");
  return new AdminServiceError(message, status, code);
}

async function adminFetch(
  path: string,
  adminKey: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!adminKey.trim()) {
    throw new AdminServiceError("An admin API key is required", 401);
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
  let response: Response;
  try {
    response = await fetch(joinUrl(path), {
      ...init,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminKey}`,
        "x-admin-key": adminKey,
        "x-api-key": adminKey,
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    throw new AdminServiceError(
      error instanceof Error ? `Network request failed: ${error.message}` : "Network request failed",
    );
  }

  return {
    streamCreation: source.streamCreation,
    ingestion: source.ingestion,
  };
  if (!response.ok) {
    throw parseError(await readJson(response), response.status);
  }
  return response;
}

export function isAdminAuthError(error: unknown): boolean {
  return (
    error instanceof BackendFetchError &&
    error.kind === "http" &&
    (error.status === 401 || error.status === 403)
export async function listApiKeys(adminKey: string): Promise<AdminApiKey[]> {
  const response = await adminFetch("/api/admin/api-keys", adminKey);
  const payload = await readJson(response);
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : null;
  const values = Array.isArray(record?.apiKeys)
    ? record.apiKeys
    : Array.isArray(payload)
      ? payload
      : null;
  if (!values) {
    throw new AdminServiceError("The API key list response was invalid", 502);
  }
  const keys = values
    .map(validateApiKey)
    .filter((key): key is AdminApiKey => key !== null);
  if (keys.length !== values.length) {
    throw new AdminServiceError("The API key list response was invalid", 502);
  }
  return keys;
}

function parseSecretPayload(payload: unknown): AdminApiKeySecret {
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : null;
  const keyRecord =
    record?.apiKey && typeof record.apiKey === "object"
      ? record.apiKey
      : record;
  const key = validateApiKey(keyRecord);
  const secret =
    optionalString(record?.key) ??
    optionalString(record?.apiKey) ??
    optionalString(record?.secret) ??
    optionalString(record?.rawKey) ??
    optionalString(record?.raw_key) ??
    optionalString(record?.api_key) ??
    optionalString(record?.token);

  if (!key || !secret) {
    throw new AdminServiceError("The API key response was invalid", 502);
  }
  return { apiKey: key, secret };
}

export async function createApiKey(
  adminKey: string,
  name: string,
): Promise<AdminApiKeySecret> {
  const response = await adminFetch("/api/admin/api-keys", adminKey, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  return parseSecretPayload(await readJson(response));
}

export async function rotateApiKey(
  adminKey: string,
  id: string,
): Promise<AdminApiKeySecret> {
  const response = await adminFetch(
    `/api/admin/api-keys/${encodeURIComponent(id)}/rotate`,
    adminKey,
    { method: "POST" },
  );
  return parseSecretPayload(await readJson(response));
}

export async function revokeApiKey(adminKey: string, id: string): Promise<void> {
  await adminFetch(
    `/api/admin/api-keys/${encodeURIComponent(id)}`,
    adminKey,
    { method: "DELETE" },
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
export const getApiKeys = listApiKeys;
export const deleteApiKey = revokeApiKey;
