import type { Stream } from "../components/recipient/RecipientStreams";
import type { StreamRecord } from "../data/streamRecords";

/**
 * Maps a domain `StreamRecord` into the `Stream` shape consumed by
 * `RecipientStreams`.
 *
 * - Uses `treasuryName` as `sender`.
 * - Preserves the exact decimal `depositAmountRaw` string when present,
 *   falling back to `String(record.depositAmount)`.
 * - Normalizes `status` to lower-case (`"active" | "paused" | "completed"`).
 */
export function toRecipientStream(record: StreamRecord): Stream {
  const exactAmount =
    record.depositAmountRaw !== undefined && record.depositAmountRaw.trim() !== ""
      ? record.depositAmountRaw.trim()
      : String(record.depositAmount);

  return {
    id: record.id,
    sender: record.treasuryName,
    amount: exactAmount,
    status: record.status.toLowerCase() as "active" | "paused" | "completed",
    progress: record.progress,
    rate: record.monthlyRate,
    startTime: record.startDate,
    withdrawableAmount: record.withdrawableAmount,
    streamedAmount: record.streamedAmount,
  };
}
