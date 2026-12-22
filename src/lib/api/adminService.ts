export interface AdminApiKey {
  id: string;
  name: string;
  scopes?: string[];
  active?: boolean;
  createdAt?: string;
  rotatedAt?: string;
  [key: string]: unknown;
}

export interface AdminApiKeySecret {
  apiKey: AdminApiKey;
  secret: string;
}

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

function getBaseUrl(): string {
  const raw = typeof import.meta.env.VITE_API_URL === "string"
    ? import.meta.env.VITE_API_URL.trim()
    : "";
  return (raw || "http://localhost:3000").replace(/\/$/, "");
}

function joinUrl(path: string): string {
  return `${getBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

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

  if (!response.ok) {
    throw parseError(await readJson(response), response.status);
  }
  return response;
}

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

export const getApiKeys = listApiKeys;
export const deleteApiKey = revokeApiKey;
