import type { StreamRecord } from "../data/streamRecords";
import type { BackendStream } from "../lib/api/backendStream";
import { formatCsvRow } from "./csvEscape";

export type StreamExportFormat = "ndjson" | "csv";

export const STREAM_EXPORT_CSV_HEADERS = [
  "id",
  "sender",
  "recipient",
  "depositAmount",
  "streamedAmount",
  "remainingAmount",
  "ratePerSecond",
  "startTime",
  "endTime",
  "status",
] as const;

export const DEFAULT_CHUNK_MAX_LINES = 100;
export const DEFAULT_CHUNK_MAX_CHARS = 32_768;

export interface StreamExportAssemblerOptions {
  format: StreamExportFormat;
  /** Flush pending lines into a BlobPart after this many lines. */
  maxLinesPerPart?: number;
  /** Flush pending lines into a BlobPart once buffered characters reach this threshold. */
  maxCharsPerPart?: number;
}

/**
 * Formats a validated backend stream (or canonical StreamRecord fallback) as a
 * formula-injection-safe CSV row.
 */
export function formatStreamExportCsvRow(
  record: StreamRecord,
  raw?: BackendStream,
): string {
  if (raw) {
    return formatCsvRow([
      raw.id,
      raw.sender,
      raw.recipient,
      raw.depositAmount,
      raw.streamedAmount,
      raw.remainingAmount,
      raw.ratePerSecond,
      new Date(raw.startTime * 1000).toISOString(),
      new Date((raw.endTime || raw.startTime) * 1000).toISOString(),
      raw.status,
    ]);
  }

  return formatCsvRow([
    record.id,
    record.treasuryAddress,
    record.recipientAddress,
    record.depositAmountRaw ?? String(record.depositAmount),
    String(record.streamedAmount),
    String(record.remainingAmount),
    String(record.monthlyRate),
    record.startDate,
    record.endDate,
    record.status,
  ]);
}

/**
 * Incrementally assembles NDJSON or CSV export output into bounded `BlobPart`
 * chunks (`Uint8Array`) instead of concatenating one giant JavaScript string.
 *
 * Supports page-level checkpointing (`commitCheckpoint` / `rollbackUncommitted`)
 * so resuming after a mid-page network error or cancellation does not duplicate
 * records from the interrupted page.
 */
export class StreamExportAssembler {
  readonly format: StreamExportFormat;
  private readonly maxLinesPerPart: number;
  private readonly maxCharsPerPart: number;
  private readonly encoder = new TextEncoder();

  private readonly parts: BlobPart[] = [];
  private pendingLines: string[] = [];
  private pendingChars = 0;

  private headerWritten = false;
  private recordCount = 0;
  private committedPartCount = 0;
  private committedRecordCount = 0;

  constructor(options: StreamExportAssemblerOptions) {
    this.format = options.format;
    this.maxLinesPerPart = Math.max(
      1,
      Math.floor(options.maxLinesPerPart ?? DEFAULT_CHUNK_MAX_LINES),
    );
    this.maxCharsPerPart = Math.max(
      1,
      Math.floor(options.maxCharsPerPart ?? DEFAULT_CHUNK_MAX_CHARS),
    );

    if (this.format === "csv") {
      this.ensureCsvHeaderCommitted();
    }
  }

  private ensureCsvHeaderCommitted(): void {
    if (this.headerWritten || this.format !== "csv") return;
    const headerLine = `${formatCsvRow(STREAM_EXPORT_CSV_HEADERS)}\n`;
    this.parts.push(this.encoder.encode(headerLine));
    this.committedPartCount = this.parts.length;
    this.headerWritten = true;
  }

  /**
   * Appends a single validated record. For NDJSON passthrough, `rawLine` is
   * preserved verbatim (with normalized trailing newline); for CSV, cells are
   * escaped against formula injection.
   */
  appendRecord(
    record: StreamRecord,
    raw?: BackendStream,
    rawLine?: string,
  ): void {
    let line: string;
    if (this.format === "ndjson") {
      const normalized =
        typeof rawLine === "string" && rawLine.trim().length > 0
          ? rawLine.replace(/\r?\n$/, "")
          : JSON.stringify(raw ?? record);
      line = `${normalized}\n`;
    } else {
      this.ensureCsvHeaderCommitted();
      line = `${formatStreamExportCsvRow(record, raw)}\n`;
    }

    this.pendingLines.push(line);
    this.pendingChars += line.length;
    this.recordCount += 1;

    if (
      this.pendingLines.length >= this.maxLinesPerPart ||
      this.pendingChars >= this.maxCharsPerPart
    ) {
      this.flush();
    }
  }

  /** Flushes any buffered lines into a new bounded `Uint8Array` BlobPart. */
  flush(): void {
    if (this.pendingLines.length === 0) return;
    const chunkText = this.pendingLines.join("");
    this.parts.push(this.encoder.encode(chunkText));
    this.pendingLines = [];
    this.pendingChars = 0;
  }

  /**
   * Marks all records appended so far as committed up to the latest backend
   * `resumption_cursor` boundary.
   */
  commitCheckpoint(): void {
    this.flush();
    this.committedPartCount = this.parts.length;
    this.committedRecordCount = this.recordCount;
  }

  /**
   * Discards any records received since the last `commitCheckpoint()` call so
   * a resumed export can replay the interrupted page without duplicating rows.
   * Returns the number of uncommitted records discarded.
   */
  rollbackUncommitted(): number {
    const discarded = this.recordCount - this.committedRecordCount;
    this.pendingLines = [];
    this.pendingChars = 0;
    this.parts.length = this.committedPartCount;
    this.recordCount = this.committedRecordCount;
    return discarded;
  }

  getRecordCount(): number {
    return this.recordCount;
  }

  getCommittedRecordCount(): number {
    return this.committedRecordCount;
  }

  /** Number of flushed Blob parts currently held (for memory-bound verification). */
  getPartCount(): number {
    return this.parts.length;
  }

  /** Read-only view of the underlying Blob parts array. */
  getParts(): readonly BlobPart[] {
    return this.parts;
  }

  getMimeType(): string {
    return this.format === "csv"
      ? "text/csv;charset=utf-8;"
      : "application/x-ndjson;charset=utf-8;";
  }

  getFileExtension(): "csv" | "ndjson" {
    return this.format;
  }

  /** Flushes remaining lines and returns the final downloadable Blob. */
  toBlob(): Blob {
    this.flush();
    return new Blob(this.parts, { type: this.getMimeType() });
  }
}
