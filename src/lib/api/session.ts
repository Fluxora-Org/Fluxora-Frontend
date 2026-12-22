/**
 * Backend session management for the connected wallet.
 *
 * The session token is kept strictly in module memory (never localStorage or
 * sessionStorage) per docs/BROWSER_STORAGE_SECURITY.md. Every lifecycle change
 * that invalidates a token (disconnect, account switch, network change) clears
 * this state and aborts in-flight requests through a rotated AbortController.
 */

export type SessionRole = "viewer" | "operator";

export type BackendSessionStatus =
  | "idle"
  | "loading"
  | "authenticated"
  | "error"
  | "locked_out";

export type SessionErrorKind =
  | "network"
  | "http"
  | "invalid_request"
  | "invalid_response"
  | "lockout";

export interface SessionErrorInfo {
  kind: SessionErrorKind;
  message: string;
  status?: number;
  code?: string;
  retryAfterSeconds?: number;
}

export class SessionError extends Error {
  readonly kind: SessionErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    kind: SessionErrorKind,
    status?: number,
    code?: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "SessionError";
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  get info(): SessionErrorInfo {
    return {
      kind: this.kind,
      message: this.message,
      status: this.status,
      code: this.code,
      retryAfterSeconds: this.retryAfterSeconds,
    };
  }
}

export interface SessionUser {
  address: string;
  role: SessionRole;
}

export interface SessionResponse {
  token: string;
  user: SessionUser;
}

export interface CreateSessionOptions {
  address?: string;
  role?: SessionRole;
  idToken?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

export interface BackendSessionState {
  status: BackendSessionStatus;
  token: string | null;
  /** Role the backend actually granted. */
  role: SessionRole | null;
  /** Role requested when creating the session (viewer unless explicitly set). */
  requestedRole: SessionRole;
  address: string | null;
  expiresAt: number | null;
  error: SessionErrorInfo | null;
  retryAfterSeconds: number | null;
}

export const SESSION_REFRESH_LEAD_MS = 30_000;

const DEFAULT_BASE_URL = "http://localhost:8787";

function createInitialState(): BackendSessionState {
  return {
    status: "idle",
    token: null,
    role: null,
    requestedRole: "viewer",
    address: null,
    expiresAt: null,
    error: null,
    retryAfterSeconds: null,
  };
}

let state: BackendSessionState = createInitialState();
const listeners = new Set<() => void>();

let sessionAbortController = new AbortController();
let pendingRequestController: AbortController | null = null;
let latestRequestId = 0;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

function setState(next: BackendSessionState): void {
  state = next;
  notify();
}

function clearRefreshTimer(): void {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

/**
 * Cancels all requests linked to the current session and starts a fresh
 * controller for subsequent requests. Aborted requests carry the old token and
 * must never outlive the session that issued them.
 */
function rotateSessionAbortController(): void {
  const previous = sessionAbortController;
  sessionAbortController = new AbortController();
  if (!previous.signal.aborted) {
    previous.abort();
  }
}

export function getSessionAbortSignal(): AbortSignal {
  return sessionAbortController.signal;
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSessionState(): BackendSessionState {
  return state;
}

export const getSession = getSessionState;

export function getSessionToken(): string | null {
  return state.token;
}

export function getSessionRole(): SessionRole | null {
  return state.role;
}

/**
 * Clears the in-memory session and aborts every in-flight request that used
 * its token. Called on disconnect, account switch, network change, or 401.
 */
export function clearSession(): void {
  latestRequestId += 1;
  clearRefreshTimer();
  if (pendingRequestController) {
    pendingRequestController.abort();
    pendingRequestController = null;
  }
  rotateSessionAbortController();
  setState(createInitialState());
}

/** Backwards-friendly alias for callers that reset state between tests. */
export const resetSession = clearSession;

/** Alias for callers that refer to discarding the session on disconnect. */
export const clearBackendSession = clearSession;

function normalizeRole(role: unknown): SessionRole | null {
  return role === "operator" || role === "viewer" ? role : null;
}

function getBaseUrl(override?: string): string {
  if (typeof override === "string" && override.trim() !== "") {
    return override.trim().replace(/\/+$/, "");
  }
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const raw = typeof env.VITE_API_URL === "string" ? env.VITE_API_URL.trim() : "";
  return (raw.length > 0 ? raw : DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function getSessionEndpoint(baseUrl?: string): string {
  return `${getBaseUrl(baseUrl)}/api/auth/session`;
}

/**
 * Decodes the `exp` claim (seconds since epoch) from a JWT without verifying
 * its signature. Only used to schedule a proactive refresh before expiry.
 */
export function decodeJwtExp(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const payload = JSON.parse(json) as { exp?: unknown };
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
      return payload.exp;
    }
    if (typeof payload.exp === "string" && payload.exp.trim() !== "") {
      const parsed = Number(payload.exp);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function decodeJwtExpirationMs(token: string): number | null {
  const exp = decodeJwtExp(token);
  return exp === null ? null : exp * 1000;
}

function getRefreshDelayMs(expiresAt: number, now = Date.now()): number | null {
  const remaining = expiresAt - now;
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  if (remaining > SESSION_REFRESH_LEAD_MS) {
    return remaining - SESSION_REFRESH_LEAD_MS;
  }
  return remaining / 2;
}

function scheduleRefresh(requestId: number): void {
  clearRefreshTimer();
  if (state.status !== "authenticated" || !state.token || state.expiresAt === null) {
    return;
  }
  const expiresAt = state.expiresAt;

  // Browsers clamp setTimeout delays above a signed 32-bit int to run
  // immediately; re-arm in chunks for far-future tokens instead.
  const MAX_TIMER_DELAY_MS = 2_147_483_647;
  const arm = () => {
    refreshTimer = null;
    if (requestId !== latestRequestId) return;
    if (
      state.status !== "authenticated" ||
      !state.token ||
      state.expiresAt !== expiresAt
    ) {
      return;
    }
    const delay = getRefreshDelayMs(expiresAt);
    if (delay === null || delay <= 0) return;
    if (delay > MAX_TIMER_DELAY_MS) {
      refreshTimer = setTimeout(arm, MAX_TIMER_DELAY_MS);
      return;
    }
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (requestId !== latestRequestId) return;
      if (state.status !== "authenticated" || !state.token) return;
      void refreshSession().catch(() => {
        // Failure state is recorded by refreshSession; never loop retries here.
      });
    }, delay);
  };
  arm();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function unwrapSessionPayload(body: unknown): Record<string, unknown> | null {
  if (!isRecord(body)) return null;
  if (isRecord(body.data) && ("token" in body.data || "user" in body.data)) {
    return body.data;
  }
  return body;
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (!isRecord(body)) return fallback;
  if (isRecord(body.error)) {
    if (typeof body.error.message === "string" && body.error.message.trim() !== "") {
      return body.error.message;
    }
  }
  if (typeof body.message === "string" && body.message.trim() !== "") {
    return body.message;
  }
  if (typeof body.error === "string" && body.error.trim() !== "") {
    return body.error;
  }
  return fallback;
}

function extractErrorCode(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  if (isRecord(body.error) && typeof body.error.code === "string") {
    return body.error.code;
  }
  return typeof body.code === "string" ? body.code : undefined;
}

function parseRetryAfterSeconds(response: Response, body: unknown): number | undefined {
  const headers = response.headers as
    | (Headers & { get?: (name: string) => string | null })
    | Record<string, string>
    | undefined;
  let header: string | null | undefined;
  if (headers && typeof (headers as Headers).get === "function") {
    header = (headers as Headers).get("Retry-After");
  } else if (headers) {
    const record = headers as Record<string, string>;
    header = record["Retry-After"] ?? record["retry-after"];
  }
  if (typeof header === "string" && header.trim() !== "") {
    const numeric = Number(header.trim());
    if (Number.isFinite(numeric) && numeric >= 0) {
      return numeric;
    }
    const dateMs = Date.parse(header);
    if (Number.isFinite(dateMs)) {
      return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
    }
  }

  if (isRecord(body)) {
    if (typeof body.retryAfterSeconds === "number") return body.retryAfterSeconds;
    if (typeof body.retryAfter === "number") return body.retryAfter;
    if (isRecord(body.data) && typeof body.data.retryAfterSeconds === "number") {
      return body.data.retryAfterSeconds;
    }
    if (isRecord(body.error)) {
      if (typeof body.error.retryAfterSeconds === "number") {
        return body.error.retryAfterSeconds;
      }
      if (typeof body.error.retryAfter === "number") {
        return body.error.retryAfter;
      }
      if (isRecord(body.error.details) && typeof body.error.details.retryAfterSeconds === "number") {
        return body.error.details.retryAfterSeconds;
      }
    }
  }
  return undefined;
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    if (typeof response.json !== "function") return null;
    return await response.json();
  } catch {
    return null;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function waitWithAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

interface SessionRequestInput {
  address?: string;
  role: SessionRole;
  idToken?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

function failSession(error: SessionError): never {
  clearRefreshTimer();
  rotateSessionAbortController();
  setState({
    ...state,
    status: error.kind === "lockout" ? "locked_out" : "error",
    token: null,
    role: null,
    expiresAt: null,
    error: error.info,
    retryAfterSeconds: error.retryAfterSeconds ?? null,
  });
  throw error;
}

async function performSessionRequest(
  input: SessionRequestInput,
  options: { preserveTokenUntilSettled: boolean },
): Promise<SessionResponse> {
  const address = typeof input.address === "string" ? input.address.trim() : "";
  const idToken = typeof input.idToken === "string" ? input.idToken.trim() : "";
  const role = normalizeRole(input.role) ?? "viewer";

  if (address === "" && idToken === "") {
    const error = new SessionError(
      "A wallet address is required to establish a backend session",
      "invalid_request",
      400,
    );
    failSession(error);
  }

  if (input.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  clearRefreshTimer();
  if (pendingRequestController) {
    pendingRequestController.abort();
  }
  const requestController = new AbortController();
  pendingRequestController = requestController;
  const requestId = ++latestRequestId;

  const onCallerAbort = () => requestController.abort();
  input.signal?.addEventListener("abort", onCallerAbort, { once: true });

  if (!options.preserveTokenUntilSettled) {
    if (state.token !== null) {
      rotateSessionAbortController();
    }
    setState({
      status: "loading",
      token: null,
      role: null,
      requestedRole: role,
      address: address || null,
      expiresAt: null,
      error: null,
      retryAfterSeconds: null,
    });
  } else {
    setState({
      ...state,
      requestedRole: role,
      error: null,
      retryAfterSeconds: null,
    });
  }

  const isStale = () =>
    requestId !== latestRequestId || requestController.signal.aborted;

  const payload: Record<string, string> = {};
  if (address !== "") payload.address = address;
  if (role) payload.role = role;
  if (idToken !== "") payload.idToken = idToken;

  const fetchImpl = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await waitWithAbort(
      fetchImpl(getSessionEndpoint(input.baseUrl), {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: requestController.signal,
      }),
      requestController.signal,
    );
  } catch (error) {
    input.signal?.removeEventListener("abort", onCallerAbort);
    if (isStale() || input.signal?.aborted || isAbortError(error)) {
      if (pendingRequestController === requestController) {
        pendingRequestController = null;
      }
      throw new DOMException("Aborted", "AbortError");
    }
    if (pendingRequestController === requestController) {
      pendingRequestController = null;
    }
    const message =
      error instanceof Error
        ? `Backend session request failed: ${error.message}`
        : "Backend session request failed";
    failSession(new SessionError(message, "network"));
  }

  input.signal?.removeEventListener("abort", onCallerAbort);
  if (pendingRequestController === requestController) {
    pendingRequestController = null;
  }

  if (isStale()) {
    throw new DOMException("Aborted", "AbortError");
  }

  const isOk =
    typeof response.ok === "boolean"
      ? response.ok
      : response.status >= 200 && response.status < 300;

  if (!isOk) {
    const body = await readJsonSafely(response);
    if (isStale()) {
      throw new DOMException("Aborted", "AbortError");
    }
    const fallback = `Backend session request failed with status ${response.status}`;
    const message = extractErrorMessage(body, fallback);
    const code = extractErrorCode(body);

    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(response, body);
      failSession(
        new SessionError(
          message,
          "lockout",
          response.status,
          code ?? "TOO_MANY_REQUESTS",
          retryAfterSeconds,
        ),
      );
    }

    const normalized = message.toLowerCase();
    const kind: SessionErrorKind =
      response.status === 400 ||
      response.status === 401 ||
      response.status === 403 ||
      response.status === 422 ||
      normalized.includes("invalid session request")
        ? "invalid_request"
        : "http";
    failSession(new SessionError(message, kind, response.status, code));
  }

  const body = await readJsonSafely(response);
  if (isStale()) {
    throw new DOMException("Aborted", "AbortError");
  }

  const data = unwrapSessionPayload(body);
  const token = data && typeof data.token === "string" ? data.token : null;
  const user = data && isRecord(data.user) ? data.user : null;

  if (!token || token.trim() === "") {
    failSession(
      new SessionError(
        "Backend session response did not include a token",
        "invalid_response",
        response.status,
      ),
    );
  }

  const userAddress =
    user && typeof user.address === "string" && user.address.trim() !== ""
      ? user.address
      : address;
  const grantedRole =
    (user ? normalizeRole(user.role) : null) ?? role;

  const result: SessionResponse = {
    token,
    user: { address: userAddress, role: grantedRole },
  };

  const expiresAt = decodeJwtExpirationMs(token);
  setState({
    status: "authenticated",
    token: result.token,
    role: result.user.role,
    requestedRole: role,
    address: result.user.address || null,
    expiresAt,
    error: null,
    retryAfterSeconds: null,
  });
  scheduleRefresh(requestId);
  return result;
}

/**
 * Creates a backend session for the connected wallet via POST /api/auth/session.
 * The requested role defaults to `viewer`; the returned state exposes the role
 * the backend actually granted.
 */
export function createSession(
  options: CreateSessionOptions,
): Promise<SessionResponse> {
  const role = normalizeRole(options.role) ?? "viewer";
  return performSessionRequest(
    {
      address: options.address,
      role,
      idToken: options.idToken,
      signal: options.signal,
      fetchImpl: options.fetchImpl,
      baseUrl: options.baseUrl,
    },
    { preserveTokenUntilSettled: false },
  );
}

export const establishSession = createSession;

/**
 * Refreshes the active session using the current address and requested role.
 * Keeps the current token available until the new one arrives.
 */
export function refreshSession(
  options: Partial<CreateSessionOptions> = {},
): Promise<SessionResponse> {
  const address = options.address ?? state.address ?? undefined;
  const role =
    normalizeRole(options.role) ?? state.requestedRole ?? "viewer";
  return performSessionRequest(
    {
      address,
      role,
      idToken: options.idToken,
      signal: options.signal,
      fetchImpl: options.fetchImpl,
      baseUrl: options.baseUrl,
    },
    { preserveTokenUntilSettled: true },
  );
}

export type SessionState = BackendSessionState;
export type SessionStatus = BackendSessionStatus;

export const createBackendSession = createSession;
export const refreshBackendSession = refreshSession;
export const getBackendSession = getSessionState;
export const getBackendSessionToken = getSessionToken;
export const getSessionSnapshot = getSessionState;
