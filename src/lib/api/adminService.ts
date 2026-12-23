import {
  backendFetchJson,
  BackendFetchError,
  type BackendFetchOptions,
} from "./backendFetch";
import { config, validateContractId } from "../config";

export { BackendFetchError as AdminServiceError };
const DEFAULT_BASE_URL = "http://localhost:8787";
const DEFAULT_TIMEOUT_MS = 10_000;

export interface AdminPauseFlags {
  streamCreation: boolean;
  ingestion: boolean;
export const PRODUCTION_CONFIRM_PHRASE = "RESTORE PRODUCTION";

export type ReindexJobStatus =
  | "idle"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface ReindexJob {
  jobId?: string;
  status: ReindexJobStatus;
  contract_id?: string;
  ledger?: number;
  from_block?: number | null;
  to_block?: number | null;
  processed_blocks?: number;
  total_blocks?: number | null;
  progress?: number | null;
  started_at?: string | null;
  completed_at?: string | null;
  error?: string | null;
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
export interface StartReindexRequest {
  contract_id: string;
  ledger: number;
  from_block?: number;
  to_block?: number;
}

export interface AdminStatusResponse {
  pauseFlags: AdminPauseFlags;
  reindex?: AdminReindexStatus | null;
export interface AdminApiKeySecret {
  apiKey: AdminApiKey;
  secret: string;
export type StartReindexResult =
  | { conflict: false; job: ReindexJob }
  | { conflict: true; job: ReindexJob; message?: string };

export type RestoreEnvironment = "development" | "staging" | "production";

export type RestoreJobStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface RestoreJob {
  jobId: string;
  backupId: string;
  targetEnvironment: RestoreEnvironment;
  status: RestoreJobStatus;
  progress?: number | null;
  createdAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  error?: string | null;
}

export interface AdminPauseUpdatePayload {
  streamCreation?: boolean;
  ingestion?: boolean;
export interface StartRestoreRequest {
  backupId: string;
  targetEnvironment: RestoreEnvironment;
  confirmProduction: boolean;
}

export interface ClearStallResponse {
  cleared: boolean;
  message?: string;
}

export interface AdminRequestOptions {
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export class AdminServiceError extends Error {
  readonly kind: "network" | "http" | "shape" | "timeout" | "validation";
  readonly status?: number;
  readonly code?: string;
  readonly issues?: readonly string[];

  constructor(message: string, status?: number, code?: string) {
  constructor(
    message: string,
    kind: "network" | "http" | "shape" | "timeout" | "validation",
    status?: number,
    issues?: readonly string[],
  ) {
    super(message);
    this.name = "AdminServiceError";
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.issues = issues;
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
export interface ReindexFormInput {
  contract_id: string;
  ledger: string;
  from_block?: string;
  to_block?: string;
}

export type AdminDiagnosticsResponse = Record<string, unknown>;

export interface AdminDeprecationsResponse {
  deprecations: AdminDeprecationItem[];
function joinUrl(path: string): string {
  return `${getBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
export interface ReindexValidationErrors {
  contract_id?: string;
  ledger?: string;
  from_block?: string;
  to_block?: string;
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
export type ReindexValidationResult =
  | { valid: true; payload: StartReindexRequest }
  | { valid: false; errors: ReindexValidationErrors };

const NON_NEGATIVE_INT_RE = /^\d+$/;

function parseNonNegativeInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!NON_NEGATIVE_INT_RE.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
/**
 * Validates reindex form inputs against the backend schema:
 * `{ contract_id, ledger, from_block?, to_block? }`.
 */
export function validateReindexInput(
  input: ReindexFormInput,
): ReindexValidationResult {
  const errors: ReindexValidationErrors = {};

  const contractResult = validateContractId("contract_id", input.contract_id);
  let validContractId = "";
  if (typeof contractResult === "string") {
    validContractId = contractResult;
  } else {
    errors.contract_id = contractResult.message;
  }

  const ledgerTrimmed = input.ledger.trim();
  const parsedLedger = ledgerTrimmed
    ? parseNonNegativeInteger(ledgerTrimmed)
    : null;
  if (parsedLedger === null) {
    errors.ledger = "Ledger must be a non-negative integer.";
  }

  const fromTrimmed = input.from_block?.trim() ?? "";
  let parsedFrom: number | undefined;
  if (fromTrimmed !== "") {
    const val = parseNonNegativeInteger(fromTrimmed);
    if (val === null) {
      errors.from_block = "From block must be a non-negative integer.";
    } else {
      parsedFrom = val;
    }
  }

  const toTrimmed = input.to_block?.trim() ?? "";
  let parsedTo: number | undefined;
  if (toTrimmed !== "") {
    const val = parseNonNegativeInteger(toTrimmed);
    if (val === null) {
      errors.to_block = "To block must be a non-negative integer.";
    } else {
      parsedTo = val;
    }
  }

  if (
    parsedFrom !== undefined &&
    parsedTo !== undefined &&
    parsedFrom > parsedTo
  ) {
    errors.to_block = "To block must be greater than or equal to from block.";
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  const payload: StartReindexRequest = {
    contract_id: validContractId,
    ledger: parsedLedger as number,
  };
  if (parsedFrom !== undefined) payload.from_block = parsedFrom;
  if (parsedTo !== undefined) payload.to_block = parsedTo;

  return { valid: true, payload };
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
export interface RestoreFormInput {
  backupId: string;
  targetEnvironment: RestoreEnvironment;
  productionConfirmText: string;
}

export function validateApiKey(value: unknown): AdminApiKey | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const id = optionalString(record.id);
  const name = optionalString(record.name);
  if (!id || !name) return null;
export interface RestoreValidationErrors {
  backupId?: string;
  targetEnvironment?: string;
  productionConfirmText?: string;
}

  const scopes = Array.isArray(record.scopes)
    ? record.scopes.filter((scope): scope is string => typeof scope === "string")
    : undefined;
export type RestoreValidationResult =
  | { valid: true; payload: StartRestoreRequest }
  | { valid: false; errors: RestoreValidationErrors };

const VALID_ENVIRONMENTS: ReadonlySet<string> = new Set([
  "development",
  "staging",
  "production",
]);

/**
 * Validates restore form inputs against the backend schema:
 * `{ backupId, targetEnvironment, confirmProduction }`.
 */
export function validateRestoreInput(
  input: RestoreFormInput,
): RestoreValidationResult {
  const errors: RestoreValidationErrors = {};
  const backupId = input.backupId.trim();

  if (!backupId) {
    errors.backupId = "Backup ID is required.";
  }

  if (!VALID_ENVIRONMENTS.has(input.targetEnvironment)) {
    errors.targetEnvironment =
      "Target environment must be development, staging, or production.";
  }

  const isProduction = input.targetEnvironment === "production";
  if (
    isProduction &&
    input.productionConfirmText.trim() !== PRODUCTION_CONFIRM_PHRASE
  ) {
    errors.productionConfirmText = `Type "${PRODUCTION_CONFIRM_PHRASE}" to confirm a production restore.`;
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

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
    valid: true,
    payload: {
      backupId,
      targetEnvironment: input.targetEnvironment,
      confirmProduction: isProduction,
    },
  };
}

export function normalizePauseFlags(raw: unknown): AdminPauseFlags {
  if (!raw || typeof raw !== "object") {
    throw new BackendFetchError(
      "Admin pause response had an unexpected shape",
export function isTerminalReindexStatus(status: ReindexJobStatus): boolean {
  return (
    status === "idle" ||
    status === "completed" ||
    status === "failed" ||
    status === "cancelled"
  );
}

export function isTerminalRestoreStatus(status: RestoreJobStatus): boolean {
  return (
    status === "completed" || status === "failed" || status === "cancelled"
  );
}

const VALID_REINDEX_STATUSES: ReadonlySet<string> = new Set([
  "idle",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

const VALID_RESTORE_STATUSES: ReadonlySet<string> = new Set([
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalNumberOrNull(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return undefined;
}

function optionalStringOrNull(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "string") return value;
  return undefined;
}

export function validateReindexJobResponse(
  raw: unknown,
  path: string,
): ReindexJob {
  if (!isRecord(raw)) {
    throw new AdminServiceError(
      `Invalid response from ${path}: expected an object.`,
      "shape",
      undefined,
      ["Response body must be a JSON object."],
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

  const candidate = isRecord(raw.job) ? raw.job : raw;
  const status = candidate.status;
  if (typeof status !== "string" || !VALID_REINDEX_STATUSES.has(status)) {
    throw new AdminServiceError(
      `Invalid reindex job status from ${path}.`,
      "shape",
      undefined,
      [`Unexpected status: ${String(status)}`],
    );
  }

  return {
    jobId: typeof candidate.jobId === "string" ? candidate.jobId : undefined,
    status: status as ReindexJobStatus,
    contract_id:
      typeof candidate.contract_id === "string"
        ? candidate.contract_id
        : undefined,
    ledger:
      typeof candidate.ledger === "number" && Number.isFinite(candidate.ledger)
        ? candidate.ledger
        : undefined,
    from_block: optionalNumberOrNull(candidate.from_block),
    to_block: optionalNumberOrNull(candidate.to_block),
    processed_blocks:
      typeof candidate.processed_blocks === "number" &&
      Number.isFinite(candidate.processed_blocks)
        ? candidate.processed_blocks
        : undefined,
    total_blocks: optionalNumberOrNull(candidate.total_blocks),
    progress: optionalNumberOrNull(candidate.progress),
    started_at: optionalStringOrNull(candidate.started_at),
    completed_at: optionalStringOrNull(candidate.completed_at),
    error: optionalStringOrNull(candidate.error),
  };
}

export function parseAdminStatusPayload(
  payload: unknown,
): AdminStatusResponse {
  if (!isRecord(payload)) {
    throw new BackendFetchError(
      "Admin status response had an unexpected shape",
      "shape",
    );
  }

  const pauseFlags = normalizePauseFlags(payload);
  if (!isRecord(payload.reindex)) {
    throw new BackendFetchError(
      "Admin status response must contain a reindex object",
      "shape",
    );
  }

  return {
    pauseFlags,
    reindex: payload.reindex as AdminReindexStatus,
  };
}

export function validateRestoreJobResponse(
  raw: unknown,
  path: string,
): RestoreJob {
  if (!isRecord(raw)) {
    throw new AdminServiceError(
      `Invalid response from ${path}: expected an object.`,
      "shape",
      undefined,
      ["Response body must be a JSON object."],
    );
  }

  const candidate = isRecord(raw.job) ? raw.job : raw;
  const issues: string[] = [];

  const jobId = candidate.jobId ?? candidate.id;
  if (typeof jobId !== "string" || !jobId.trim()) {
    issues.push("Missing or invalid jobId.");
  }

  if (typeof candidate.backupId !== "string" || !candidate.backupId.trim()) {
    issues.push("Missing or invalid backupId.");
  }

  if (
    typeof candidate.targetEnvironment !== "string" ||
    !VALID_ENVIRONMENTS.has(candidate.targetEnvironment)
  ) {
    issues.push("Missing or invalid targetEnvironment.");
  }

  if (
    typeof candidate.status !== "string" ||
    !VALID_RESTORE_STATUSES.has(candidate.status)
  ) {
    issues.push(`Invalid restore status: ${String(candidate.status)}`);
  }

  if (issues.length > 0) {
    throw new AdminServiceError(
      `Invalid restore job payload from ${path}.`,
      "shape",
      undefined,
      issues,
    );
  }

  return {
    jobId: jobId as string,
    backupId: candidate.backupId as string,
    targetEnvironment: candidate.targetEnvironment as RestoreEnvironment,
    status: candidate.status as RestoreJobStatus,
    progress: optionalNumberOrNull(candidate.progress),
    createdAt: optionalStringOrNull(candidate.createdAt),
    startedAt: optionalStringOrNull(candidate.startedAt),
    completedAt: optionalStringOrNull(candidate.completedAt),
    error: optionalStringOrNull(candidate.error),
  };
}

export function validateRestoreJobListResponse(
  raw: unknown,
  path: string,
): RestoreJob[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.jobs)
      ? raw.jobs
      : null;

  if (!list) {
    throw new AdminServiceError(
      `Invalid restore job list from ${path}.`,
      "shape",
      undefined,
      ["Expected an array of restore jobs or { jobs: [...] }."],
    );
  }

  return list.map((item, idx) =>
    validateRestoreJobResponse(item, `${path}[${idx}]`),
  );
}

function resolveBaseUrl(override?: string): string {
  const raw = override ?? config.apiUrl ?? DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, "");
}

async function adminFetch(
  path: string,
  adminKey: string,
  init: RequestInit = {},
  init: RequestInit,
  options?: AdminRequestOptions,
): Promise<Response> {
  if (!adminKey.trim()) {
    throw new AdminServiceError("An admin API key is required", 401);
  const url = `${resolveBaseUrl(options?.baseUrl)}${path}`;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options?.signal) {
    if (options.signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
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
  const timer =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const headers = new Headers(init.headers);
    if (adminKey.trim()) {
      headers.set("X-Admin-Key", adminKey.trim());
    }
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    return await fetch(url, {
      ...init,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new AdminServiceError(
        `Request to ${path} timed out after ${timeoutMs}ms.`,
        "timeout",
      );
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new AdminServiceError(
      err instanceof Error ? err.message : `Network error calling ${path}.`,
      "network",
    );
  } finally {
    if (timer !== null) clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

async function parseJsonSafe(response: Response, path: string): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new AdminServiceError(
      `Invalid JSON response from ${path}.`,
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
      response.status,
      ["Response body is not valid JSON."],
    );
  }
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (isRecord(body)) {
    if (typeof body.error === "string" && body.error.trim()) return body.error;
    if (typeof body.message === "string" && body.message.trim()) {
      return body.message;
    }
  }
  return fallback;
}

export async function getReindexStatus(
  adminKey: string,
  options?: AdminRequestOptions,
): Promise<ReindexJob> {
  const path = "/api/admin/reindex";
  const response = await adminFetch(path, adminKey, { method: "GET" }, options);
  const body = await parseJsonSafe(response, path);

  if (!response.ok) {
    throw new AdminServiceError(
      error instanceof Error ? `Network request failed: ${error.message}` : "Network request failed",
      extractErrorMessage(body, `Failed to load reindex status (${response.status}).`),
      "http",
      response.status,
    );
  }

  return validateReindexJobResponse(body, path);
}

export async function startReindex(
  adminKey: string,
  payload: StartReindexRequest,
  options?: AdminRequestOptions,
): Promise<StartReindexResult> {
  const path = "/api/admin/reindex";
  const response = await adminFetch(
    path,
    adminKey,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    options,
  );
  const body = await parseJsonSafe(response, path);

  if (response.status === 409) {
    const job = validateReindexJobResponse(body, path);
    const message = isRecord(body) && typeof body.message === "string"
      ? body.message
      : undefined;
    return { conflict: true, job, message };
  }

  if (!response.ok) {
    throw new AdminServiceError(
      extractErrorMessage(body, `Failed to start reindex (${response.status}).`),
      "http",
      response.status,
    );
  }

  return {
    streamCreation: source.streamCreation,
    ingestion: source.ingestion,
    conflict: false,
    job: validateReindexJobResponse(body, path),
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
export async function cancelReindex(
  adminKey: string,
  options?: AdminRequestOptions,
): Promise<ReindexJob> {
  const path = "/api/admin/reindex";
  const response = await adminFetch(
    path,
    adminKey,
    { method: "DELETE" },
    options,
  );
  const body = await parseJsonSafe(response, path);

  if (!response.ok) {
    throw new AdminServiceError(
      extractErrorMessage(body, `Failed to cancel reindex (${response.status}).`),
      "http",
      response.status,
    );
  }
  const keys = values
    .map(validateApiKey)
    .filter((key): key is AdminApiKey => key !== null);
  if (keys.length !== values.length) {
    throw new AdminServiceError("The API key list response was invalid", 502);
  }
  return keys;

  return validateReindexJobResponse(body, path);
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
export async function clearIndexerStall(
  adminKey: string,
  options?: AdminRequestOptions,
): Promise<ClearStallResponse> {
  const path = "/api/admin/indexer/stall/clear";
  const response = await adminFetch(
    path,
    adminKey,
    { method: "POST" },
    options,
  );
  const body = await parseJsonSafe(response, path);

  if (!key || !secret) {
    throw new AdminServiceError("The API key response was invalid", 502);
  if (!response.ok) {
    throw new AdminServiceError(
      extractErrorMessage(body, `Failed to clear indexer stall (${response.status}).`),
      "http",
      response.status,
    );
  }
  return { apiKey: key, secret };

  if (!isRecord(body)) {
    throw new AdminServiceError(
      `Invalid response from ${path}: expected an object.`,
      "shape",
      response.status,
      ["Response body must be a JSON object."],
    );
  }

  return {
    cleared: typeof body.cleared === "boolean" ? body.cleared : true,
    message: typeof body.message === "string" ? body.message : undefined,
  };
}

export async function createApiKey(
export async function listRestoreJobs(
  adminKey: string,
  name: string,
): Promise<AdminApiKeySecret> {
  const response = await adminFetch("/api/admin/api-keys", adminKey, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  return parseSecretPayload(await readJson(response));
  options?: AdminRequestOptions,
): Promise<RestoreJob[]> {
  const path = "/api/admin/restore";
  const response = await adminFetch(path, adminKey, { method: "GET" }, options);
  const body = await parseJsonSafe(response, path);

  if (!response.ok) {
    throw new AdminServiceError(
      extractErrorMessage(body, `Failed to list restore jobs (${response.status}).`),
      "http",
      response.status,
    );
  }

  return validateRestoreJobListResponse(body, path);
}

export async function rotateApiKey(
export async function getRestoreJob(
  adminKey: string,
  id: string,
): Promise<AdminApiKeySecret> {
  const response = await adminFetch(
    `/api/admin/api-keys/${encodeURIComponent(id)}/rotate`,
    adminKey,
    { method: "POST" },
  );
  return parseSecretPayload(await readJson(response));
  jobId: string,
  options?: AdminRequestOptions,
): Promise<RestoreJob> {
  const encodedId = encodeURIComponent(jobId);
  const path = `/api/admin/restore/${encodedId}`;
  const response = await adminFetch(path, adminKey, { method: "GET" }, options);
  const body = await parseJsonSafe(response, path);

  if (!response.ok) {
    throw new AdminServiceError(
      extractErrorMessage(body, `Failed to fetch restore job (${response.status}).`),
      "http",
      response.status,
    );
  }

  return validateRestoreJobResponse(body, path);
}

export async function revokeApiKey(adminKey: string, id: string): Promise<void> {
  await adminFetch(
    `/api/admin/api-keys/${encodeURIComponent(id)}`,
export async function startRestoreJob(
  adminKey: string,
  payload: StartRestoreRequest,
  options?: AdminRequestOptions,
): Promise<RestoreJob> {
  const path = "/api/admin/restore";
  const response = await adminFetch(
    path,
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

  return parseAdminStatusPayload(payload);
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
  if (!response.ok) {
    throw new AdminServiceError(
      extractErrorMessage(body, `Failed to start restore job (${response.status}).`),
      "http",
      response.status,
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
  return validateRestoreJobResponse(body, path);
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
