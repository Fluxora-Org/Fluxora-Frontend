import { logger } from "../logger";
import { getTransactionStatus } from "../stellar/tx";
import { createStreamRecord, CreateStreamRecordError, getBackendSessionToken, type CreateStreamResult } from "./streamsService";
import {
  clearPendingStreamRegistration,
  loadPendingStreamRegistration,
  type PendingStreamRegistration,
} from "./pendingStreamRegistration";

export const STREAM_REGISTERED_EVENT = "fluxora:stream-registered";
const DEFAULT_INFLIGHT_RETRY_MS = 1500;
const MAX_INFLIGHT_RETRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function notifyStreamRegistered(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(STREAM_REGISTERED_EVENT));
  }
}

export type RegisterConfirmedStreamOutcome =
  | { status: "registered"; result: CreateStreamResult }
  | { status: "replayed"; result: CreateStreamResult }
  | { status: "queued"; reason: "idempotency_unavailable" | "network" }
  | { status: "conflict_mismatch"; error: CreateStreamRecordError };

let inFlight: Promise<RegisterConfirmedStreamOutcome | null> | null = null;
let flushInFlight: Promise<RegisterConfirmedStreamOutcome | null> | null = null;

/**
 * Registers a confirmed on-chain stream creation with the backend.
 * Reuses the pending registration's Idempotency-Key so retries/reloads are safe.
 */
export async function registerConfirmedStreamCreation(options?: {
  authToken?: string | null;
  pending?: PendingStreamRegistration | null;
  signal?: AbortSignal;
}): Promise<RegisterConfirmedStreamOutcome | null> {
  if (inFlight && !options?.pending) return inFlight;
  const work = doRegisterConfirmedStreamCreation(options).finally(() => {
    if (inFlight === work) inFlight = null;
  });
  if (!options?.pending) inFlight = work;
  return work;
}

async function doRegisterConfirmedStreamCreation(options?: {
  authToken?: string | null;
  pending?: PendingStreamRegistration | null;
  signal?: AbortSignal;
}): Promise<RegisterConfirmedStreamOutcome | null> {
  const pending = options?.pending ?? loadPendingStreamRegistration();
  if (!pending) return null;

  const authToken = options?.authToken ?? getBackendSessionToken();
  if (!authToken) {
    // No token available; keep pending record so it can be retried when auth is available.
    logger.warn("[stream-registration] Missing backend session token; keeping pending registration for retry.");
    return { status: "queued", reason: "network" };
  }

  for (let attempt = 0; attempt <= MAX_INFLIGHT_RETRIES; attempt++) {
    try {
      const result = await createStreamRecord(pending.payload, {
        idempotencyKey: pending.idempotencyKey,
        authToken,
        signal: options?.signal,
      });
      clearPendingStreamRegistration();
      notifyStreamRegistered();
      return { status: result.idempotencyReplayed ? "replayed" : "registered", result };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        throw error;
      }
      if (error instanceof CreateStreamRecordError) {
        if (error.errorKind === "conflict_inflight") {
          if (attempt < MAX_INFLIGHT_RETRIES) {
            await sleep(error.retryAfterMs ?? DEFAULT_INFLIGHT_RETRY_MS);
            continue;
          }
          // Keep for retry on next attempt/reload.
          return { status: "queued", reason: "network" };
        }
        if (error.errorKind === "conflict_mismatch") {
          logger.error("[stream-registration] Idempotency key reused with different payload; registration rejected.", error);
          clearPendingStreamRegistration();
          return { status: "conflict_mismatch", error };
        }
        if (error.errorKind === "idempotency_unavailable") {
          // Queue for retry: keep the pending record.
          logger.warn("[stream-registration] Backend idempotency store unavailable; queued for retry.");
          return { status: "queued", reason: "idempotency_unavailable" };
        }
        // Other HTTP errors: keep pending record for retry (safe due to idempotency key).
        logger.warn("[stream-registration] Registration failed; will retry later.", error);
        return { status: "queued", reason: "network" };
      }

      logger.warn("[stream-registration] Registration failed; will retry later.", error);
      return { status: "queued", reason: "network" };
    }
  }

  return { status: "queued", reason: "network" };
}

/**
 * Retries a pending backend registration after a reload or 503.
 * Only registers once the associated on-chain transaction is confirmed;
 * keeps the pending record if still pending or if the backend is unavailable.
 */
export async function flushPendingStreamRegistration(options?: {
  authToken?: string | null;
  signal?: AbortSignal;
}): Promise<RegisterConfirmedStreamOutcome | null> {
  if (flushInFlight) return flushInFlight;
  const work = doFlushPendingStreamRegistration(options).finally(() => {
    if (flushInFlight === work) flushInFlight = null;
  });
  flushInFlight = work;
  return work;
}

async function doFlushPendingStreamRegistration(options?: {
  authToken?: string | null;
  signal?: AbortSignal;
}): Promise<RegisterConfirmedStreamOutcome | null> {
  const pending = loadPendingStreamRegistration();
  // Without a txHash we cannot prove on-chain confirmation, so wait for the
  // submit pipeline to attach it before attempting registration.
  if (!pending?.txHash) return null;
  try {
    const status = await getTransactionStatus(pending.txHash);
    if (status !== "confirmed") return null;
  } catch {
    return null;
  }
  return registerConfirmedStreamCreation(options);
}
