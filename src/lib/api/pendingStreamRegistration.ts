/**
 * Persists a pending backend registration for a confirmed on-chain stream creation.
 *
 * The record is kept until the backend confirms registration (or returns an idempotent replay).
 * This makes reloads/retries safe because the same Idempotency-Key is reused.
 */
import type { CreateStreamInput } from "./streamsService";

const STORAGE_KEY = "fluxora_pending_stream_registration";

export interface PendingStreamRegistration {
  idempotencyKey: string;
  payload: CreateStreamInput;
  txHash: string | null;
  createdAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function savePendingStreamRegistration(record: PendingStreamRegistration): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // sessionStorage may be unavailable
  }
}

export function loadPendingStreamRegistration(): PendingStreamRegistration | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return null;
    if (typeof parsed.idempotencyKey !== "string" || !parsed.idempotencyKey) return null;
    if (!isRecord(parsed.payload)) return null;
    const p = parsed.payload as Record<string, unknown>;
    if (
      typeof p.sender !== "string" ||
      typeof p.recipient !== "string" ||
      typeof p.depositAmount !== "string" ||
      typeof p.ratePerSecond !== "string" ||
      typeof p.startTime !== "number" ||
      typeof p.endTime !== "number"
    ) {
      return null;
    }
    return {
      idempotencyKey: parsed.idempotencyKey,
      payload: {
        sender: p.sender,
        recipient: p.recipient,
        depositAmount: p.depositAmount,
        ratePerSecond: p.ratePerSecond,
        startTime: p.startTime,
        endTime: p.endTime,
      },
      txHash: typeof parsed.txHash === "string" ? parsed.txHash : null,
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearPendingStreamRegistration(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // no-op
  }
}

export function updatePendingStreamRegistrationTxHash(txHash: string): void {
  const current = loadPendingStreamRegistration();
  if (!current) return;
  savePendingStreamRegistration({ ...current, txHash });
}
