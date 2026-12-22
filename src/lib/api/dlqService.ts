import { getBrowserStorage, readBrowserStorage } from "../browserStorage";
import { config } from "../config";

const DEFAULT_BASE_URL = "http://localhost:8787";
export const SESSION_JWT_STORAGE_KEY = "fluxora_session_jwt";

export interface DlqEntry {
  id: string;
  topic: string;
  tenantId: string | null;
  error: string;
  attempts: number;
  payload: unknown;
  createdAt: string;
  lastAttemptAt?: string | null;
}

export interface DlqListResponse {
  entries: DlqEntry[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  suspendedTopics: string[];
}

export interface DlqListParams {
  limit?: number;
  offset?: number;
  topic?: string;
  tenantId?: string;
}

export interface DlqRequestOptions {
  token?: string | null;
  signal?: AbortSignal;
  baseUrl?: string;
}

export type DlqErrorKind =
  | "unauthorized"
  | "forbidden"
  | "consumer_suspended"
  | "http"
  | "network"
  | "shape";

export class DlqServiceError extends Error {
  readonly kind: DlqErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly issues?: readonly string[];

  constructor(
    message: string,
    kind: DlqErrorKind,
    options?: {
      status?: number;
      code?: string;
      issues?: readonly string[];
    },
  ) {
    super(message);
    this.name = "DlqServiceError";
    this.kind = kind;
    this.status = options?.status;
    this.code = options?.code;
    this.issues = options?.issues;
  }
}

export function getSessionJwt(): string | null {
  const fromSession = readBrowserStorage(
    SESSION_JWT_STORAGE_KEY,
    getBrowserStorage("sessionStorage"),
  );
  if (fromSession?.trim()) return fromSession.trim();
  const fromLocal = readBrowserStorage(
    SESSION_JWT_STORAGE_KEY,
    getBrowserStorage("localStorage"),
  );
  return fromLocal?.trim() || null;
}

function resolveBaseUrl(override?: string): string {
  const raw = override ?? config.apiUrl ?? DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateDlqEntry(raw: unknown, path = "entry"): DlqEntry {
  if (!isRecord(raw)) {
    throw new DlqServiceError(
      `Invalid DLQ entry at ${path}: expected an object.`,
      "shape",
      { issues: [`${path}: expected object`] },
    );
  }

  const issues: string[] = [];

  if (typeof raw.id !== "string" || raw.id.trim() === "") {
    issues.push(`${path}.id: expected non-empty string`);
  }
  if (typeof raw.topic !== "string" || raw.topic.trim() === "") {
    issues.push(`${path}.topic: expected non-empty string`);
  }
  if (
    raw.tenantId !== undefined &&
    raw.tenantId !== null &&
    typeof raw.tenantId !== "string"
  ) {
    issues.push(`${path}.tenantId: expected string or null`);
  }
  if (raw.error !== undefined && typeof raw.error !== "string") {
    issues.push(`${path}.error: expected string`);
  }
  if (
    raw.attempts !== undefined &&
    (typeof raw.attempts !== "number" || !Number.isFinite(raw.attempts) || raw.attempts < 0)
  ) {
    issues.push(`${path}.attempts: expected non-negative number`);
  }
  if (
    raw.createdAt !== undefined &&
    typeof raw.createdAt !== "string"
  ) {
    issues.push(`${path}.createdAt: expected ISO date string`);
  }
  if (
    raw.lastAttemptAt !== undefined &&
    raw.lastAttemptAt !== null &&
    typeof raw.lastAttemptAt !== "string"
  ) {
    issues.push(`${path}.lastAttemptAt: expected string or null`);
  }

  if (issues.length > 0) {
    throw new DlqServiceError(
      `Invalid DLQ entry at ${path}: ${issues.join("; ")}`,
      "shape",
      { issues },
    );
  }

  return {
    id: (raw.id as string).trim(),
    topic: (raw.topic as string).trim(),
    tenantId: typeof raw.tenantId === "string" ? raw.tenantId : null,
    error: typeof raw.error === "string" ? raw.error : "",
    attempts: typeof raw.attempts === "number" ? raw.attempts : 0,
    payload: raw.payload ?? null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    lastAttemptAt:
      typeof raw.lastAttemptAt === "string" ? raw.lastAttemptAt : null,
  };
}

export function validateDlqListResponse(raw: unknown): DlqListResponse {
  if (!isRecord(raw)) {
    throw new DlqServiceError(
      "Invalid DLQ list response: expected an object.",
      "shape",
      { issues: ["root: expected object"] },
    );
  }

  const issues: string[] = [];
  if (!Array.isArray(raw.entries)) {
    issues.push("entries: expected array");
  }
  if (typeof raw.total !== "number" || !Number.isFinite(raw.total) || raw.total < 0) {
    issues.push("total: expected non-negative number");
  }
  if (typeof raw.limit !== "number" || !Number.isFinite(raw.limit) || raw.limit <= 0) {
    issues.push("limit: expected positive number");
  }
  if (typeof raw.offset !== "number" || !Number.isFinite(raw.offset) || raw.offset < 0) {
    issues.push("offset: expected non-negative number");
  }
  if (typeof raw.has_more !== "boolean") {
    issues.push("has_more: expected boolean");
  }
  if (
    !Array.isArray(raw.suspendedTopics) ||
    !raw.suspendedTopics.every((item) => typeof item === "string")
  ) {
    issues.push("suspendedTopics: expected string array");
  }

  if (issues.length > 0) {
    throw new DlqServiceError(
      `Invalid DLQ list response: ${issues.join("; ")}`,
      "shape",
      { issues },
    );
  }

  const entries = (raw.entries as unknown[]).map((entry, idx) =>
    validateDlqEntry(entry, `entries[${idx}]`),
  );

  return {
    entries,
    total: raw.total as number,
    limit: raw.limit as number,
    offset: raw.offset as number,
    has_more: raw.has_more as boolean,
    suspendedTopics: raw.suspendedTopics as string[],
  };
}

async function parseJsonSafe(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function dlqFetch(
  path: string,
  init: RequestInit,
  options?: DlqRequestOptions,
): Promise<Response> {
  const url = `${resolveBaseUrl(options?.baseUrl)}${path}`;
  const token = options?.token !== undefined ? options.token : getSessionJwt();
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      signal: options?.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new DlqServiceError(
      err instanceof Error ? err.message : "Network error while contacting DLQ API.",
      "network",
    );
  }

  if (!response.ok) {
    const body = await parseJsonSafe(response);
    const bodyRecord = isRecord(body) ? body : null;
    const code =
      typeof bodyRecord?.code === "string"
        ? bodyRecord.code
        : typeof bodyRecord?.error === "string"
          ? bodyRecord.error
          : undefined;
    const message =
      typeof bodyRecord?.message === "string"
        ? bodyRecord.message
        : `DLQ request failed with status ${response.status}`;

    if (response.status === 401) {
      throw new DlqServiceError(message, "unauthorized", {
        status: 401,
        code,
      });
    }
    if (response.status === 403) {
      throw new DlqServiceError(message, "forbidden", {
        status: 403,
        code,
      });
    }
    if (response.status === 409 && code === "CONSUMER_SUSPENDED") {
      throw new DlqServiceError(message, "consumer_suspended", {
        status: 409,
        code: "CONSUMER_SUSPENDED",
      });
    }
    throw new DlqServiceError(message, "http", {
      status: response.status,
      code,
    });
  }

  return response;
}

export async function listDlqEntries(
  params: DlqListParams = {},
  options?: DlqRequestOptions,
): Promise<DlqListResponse> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  if (params.topic?.trim()) query.set("topic", params.topic.trim());
  if (params.tenantId?.trim()) query.set("tenantId", params.tenantId.trim());

  const qs = query.toString();
  const response = await dlqFetch(
    `/admin/dlq${qs ? `?${qs}` : ""}`,
    { method: "GET" },
    options,
  );
  const json = await parseJsonSafe(response);
  return validateDlqListResponse(json);
}

export async function getDlqEntry(
  id: string,
  options?: DlqRequestOptions,
): Promise<DlqEntry> {
  const response = await dlqFetch(
    `/admin/dlq/${encodeURIComponent(id)}`,
    { method: "GET" },
    options,
  );
  const json = await parseJsonSafe(response);
  const rawEntry = isRecord(json) && "entry" in json ? json.entry : json;
  return validateDlqEntry(rawEntry, "entry");
}

export async function replayDlqEntry(
  id: string,
  options?: DlqRequestOptions,
): Promise<void> {
  await dlqFetch(
    `/admin/dlq/${encodeURIComponent(id)}/replay`,
    { method: "POST" },
    options,
  );
}

export async function resumeDlqConsumer(
  topic: string,
  options?: DlqRequestOptions,
): Promise<void> {
  await dlqFetch(
    `/admin/dlq/consumers/${encodeURIComponent(topic)}/resume`,
    { method: "POST" },
    options,
  );
}

export async function deleteDlqEntry(
  id: string,
  options?: DlqRequestOptions,
): Promise<void> {
  await dlqFetch(
    `/admin/dlq/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    options,
  );
}

export async function purgeDlqEntries(
  params: { topic?: string; tenantId?: string } = {},
  options?: DlqRequestOptions,
): Promise<{ purged?: number }> {
  const query = new URLSearchParams();
  if (params.topic?.trim()) query.set("topic", params.topic.trim());
  if (params.tenantId?.trim()) query.set("tenantId", params.tenantId.trim());

  const qs = query.toString();
  const response = await dlqFetch(
    `/admin/dlq${qs ? `?${qs}` : ""}`,
    { method: "DELETE" },
    options,
  );
  const json = await parseJsonSafe(response);
  if (isRecord(json) && typeof json.purged === "number") {
    return { purged: json.purged };
  }
  return {};
}
