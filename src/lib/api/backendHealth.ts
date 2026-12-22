import { getOnlineStatus } from "../../hooks/useOnlineStatus";

export type BackendHealthPhase = "starting" | "degraded" | "shutting_down" | "ok" | "unknown";
export type BackendHealthState =
  | { status: "ok" }
  | { status: "degraded"; message?: string }
  | { status: "unavailable"; phase: "starting" | "shutting_down" | "unknown"; message?: string };

export interface BackendDeploymentInfo {
  version?: string;
  commit?: string;
  environment?: string;
}

const DEFAULT_BASE_URL = "http://localhost:8787";
const HEALTH_TIMEOUT_MS = 5000;

function readBaseUrl(): string | null {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const useMocks = env.VITE_USE_MOCKS === "true" || env.VITE_USE_MOCKS === "1";
  if (useMocks) return null;
  const rawBase = typeof env.VITE_API_URL === "string" ? env.VITE_API_URL.trim() : "";
  return rawBase.length > 0 ? rawBase.replace(/\/$/, "") : DEFAULT_BASE_URL;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function pickString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

export function normalizeHealthPayload(
  statusCode: number,
  payload: unknown,
): BackendHealthState {
  if (!isRecord(payload)) {
    return statusCode === 503
      ? { status: "unavailable", phase: "unknown" }
      : { status: "ok" };
  }

  // readiness guard / shutdown non-envelope body
  if (payload.status === "unavailable") {
    const phaseRaw = pickString(payload.phase);
    const phase =
      phaseRaw === "starting" || phaseRaw === "shutting_down" ? phaseRaw : "unknown";
    return { status: "unavailable", phase, message: pickString(payload.message) };
  }

  const status = pickString(payload.status);
  if (status === "degraded") {
    return { status: "degraded", message: pickString(payload.message) };
  }
  if (status === "ok" || status === "healthy") {
    return { status: "ok" };
  }
  if (status === "starting") {
    return { status: "unavailable", phase: "starting", message: pickString(payload.message) };
  }
  if (statusCode === 503) {
    const phaseRaw = pickString(payload.phase);
    const phase =
      phaseRaw === "starting" || phaseRaw === "shutting_down" ? phaseRaw : "unknown";
    return { status: "unavailable", phase, message: pickString(payload.message) };
  }
  return { status: "ok" };
}

export function normalizeDeploymentPayload(payload: unknown): BackendDeploymentInfo | null {
  if (!isRecord(payload)) return null;
  const source = isRecord(payload.data) ? payload.data : payload;
  const version = pickString(source.version);
  const commit = pickString(source.commit) ?? pickString(source.gitSha) ?? pickString(source.sha);
  const environment = pickString(source.environment) ?? pickString(source.env);
  if (!version && !commit && !environment) return null;
  return { version, commit, environment };
}

async function fetchJsonLoose(url: string, signal: AbortSignal): Promise<{ status: number; body: unknown }> {
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  const text = await res.text().catch(() => "");
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, body };
}

export async function getBackendHealth(signal?: AbortSignal): Promise<BackendHealthState> {
  const baseUrl = readBaseUrl();
  if (!baseUrl) return { status: "ok" };
  if (!getOnlineStatus()) return { status: "unavailable", phase: "unknown", message: "offline" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new DOMException("Aborted", "AbortError");
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const { status, body } = await fetchJsonLoose(`${baseUrl}/health`, controller.signal);
    return normalizeHealthPayload(status, body);
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      throw err instanceof DOMException ? err : new DOMException("Aborted", "AbortError");
    }
    return { status: "unavailable", phase: "unknown" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function getBackendDeployment(signal?: AbortSignal): Promise<BackendDeploymentInfo | null> {
  const baseUrl = readBaseUrl();
  if (!baseUrl || !getOnlineStatus()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      return null;
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const { status, body } = await fetchJsonLoose(`${baseUrl}/health/deployment`, controller.signal);
    if (status < 200 || status >= 300) return null;
    return normalizeDeploymentPayload(body);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export function isBackendUnavailable(state: BackendHealthState): boolean {
  return state.status === "unavailable";
}

export function backendHealthPollMs(state: BackendHealthState): number {
  return state.status === "ok" ? 30000 : 5000;
}
