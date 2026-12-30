import type { StreamRecord } from "../../data/streamRecords";
import {
  ACCEPT_VERSION_HEADER,
  inspectApiResponseHeaders,
  REQUESTED_API_VERSION,
} from "../apiVersion";
import { parseErrorEnvelope } from "./apiError";
import { getBackendBaseUrl, joinBackendUrl } from "./backendFetch";
import { adaptBackendStream, type BackendStream } from "./backendStream";
import { getSessionToken } from "./session";

export const STREAMS_EXPORT_PATH = "/api/streams/export";

/** Maximum single NDJSON line length (1 MiB of UTF-16 code units) to bound memory. */
export const MAX_NDJSON_LINE_LENGTH = 1_048_576;

export type StreamsExportErrorKind =
  | "forbidden"
  | "unauthorized"
  | "http"
  | "network"
  | "malformed"
  | "unsupported";

export interface StreamsExportErrorOptions {
  status?: number;
  code?: string;
  requestId?: string;
  lastCursor?: string | null;
  lineNumber?: number;
  issues?: readonly string[];
  recordsProcessed?: number;
}

export class StreamsExportError extends Error {
  readonly kind: StreamsExportErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly lastCursor: string | null;
  readonly lineNumber?: number;
  readonly issues?: readonly string[];
  readonly recordsProcessed?: number;

  constructor(
    message: string,
    kind: StreamsExportErrorKind,
    options: StreamsExportErrorOptions = {},
  ) {
    super(message);
    this.name = "StreamsExportError";
    this.kind = kind;
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.lastCursor = options.lastCursor ?? null;
    this.lineNumber = options.lineNumber;
    this.issues = options.issues;
    this.recordsProcessed = options.recordsProcessed;
  }
}

export type StreamExportAuth =
  | { type: "jwt"; token: string }
  | { type: "apiKey"; apiKey: string };

export interface ExportedRecordMeta {
  /** Validated backend wire stream object. */
  raw: BackendStream;
  /** Original trimmed JSON line for NDJSON passthrough. */
  rawLine: string;
  /** 1-based non-empty line index within this export response. */
  lineNumber: number;
}

export interface MalformedExportLine {
  kind: "malformed";
  rawLine: string;
  lineNumber: number;
  reason: string;
  issues: readonly string[];
}

export type ParsedExportLine =
  | {
      kind: "record";
      record: StreamRecord;
      raw: BackendStream;
      rawLine: string;
      lineNumber: number;
    }
  | {
      kind: "cursor";
      cursor: string | null;
      rawLine: string;
      lineNumber: number;
    }
  | MalformedExportLine;

export interface ExportAllStreamsOptions {
  /** Invoked for every validated stream record in arrival order. */
  onRecord: (record: StreamRecord, meta: ExportedRecordMeta) => void;
  /** Invoked whenever the backend emits a `{ "resumption_cursor": "..." }` line. */
  onCursor?: (cursor: string) => void;
  /** Optional hook invoked when a malformed line is encountered. */
  onMalformedLine?: (line: MalformedExportLine) => void;
  /**
   * Whether a malformed NDJSON line should abort the export (`"throw"`, default)
   * or be reported to `onMalformedLine` and skipped (`"skip"`).
   */
  malformedStrategy?: "throw" | "skip";
  /** External AbortSignal for clean cancellation. */
  signal?: AbortSignal;
  /** Cursor from a previous interrupted or cancelled export (`resume_from`). */
  resumeFrom?: string | null;
  /** Explicit operator JWT or session API key; defaults to in-memory session JWT. */
  auth?: StreamExportAuth | null;
  /** Optional override for the backend base URL. */
  baseUrl?: string;
  /** Optional fetch implementation override (useful for unit tests). */
  fetchImpl?: typeof fetch;
}

export interface ExportAllStreamsResult {
  recordCount: number;
  lastCursor: string | null;
  malformedCount: number;
  completed: true;
}

/**
 * Stateful streaming NDJSON line splitter that handles arbitrary byte-chunk
 * boundaries, multi-byte UTF-8 sequences split across chunks, `\n` and `\r\n`
 * terminators, blank lines, and final lines without a trailing newline.
 */
export class NdjsonLineSplitter {
  private readonly decoder = new TextDecoder("utf-8");
  private readonly maxLineLength: number;
  private buffer = "";

  constructor(maxLineLength = MAX_NDJSON_LINE_LENGTH) {
    this.maxLineLength = Math.max(1, Math.floor(maxLineLength));
  }

  push(chunk: Uint8Array | string): string[] {
    const text =
      typeof chunk === "string"
        ? chunk
        : this.decoder.decode(chunk, { stream: true });
    if (!text) return [];
    this.buffer += text;
    const lines = this.drainCompleteLines();
    if (this.buffer.length > this.maxLineLength) {
      this.buffer = "";
      throw new StreamsExportError(
        `NDJSON line exceeded maximum length of ${this.maxLineLength} characters.`,
        "malformed",
        { issues: [`line length exceeded ${this.maxLineLength} characters`] },
      );
    }
    return lines;
  }

  flush(): string[] {
    const tail = this.decoder.decode();
    if (tail) {
      this.buffer += tail;
    }
    const lines = this.drainCompleteLines();
    let remainder = this.buffer;
    this.buffer = "";
    if (remainder.endsWith("\r")) {
      remainder = remainder.slice(0, -1);
    }
    if (remainder.trim().length > 0) {
      if (remainder.length > this.maxLineLength) {
        throw new StreamsExportError(
          `NDJSON line exceeded maximum length of ${this.maxLineLength} characters.`,
          "malformed",
          { issues: [`line length exceeded ${this.maxLineLength} characters`] },
        );
      }
      lines.push(remainder);
    }
    return lines;
  }

  private drainCompleteLines(): string[] {
    const lines: string[] = [];
    let start = 0;
    let newlineIdx = this.buffer.indexOf("\n", start);
    while (newlineIdx !== -1) {
      let end = newlineIdx;
      if (end > start && this.buffer.charCodeAt(end - 1) === 13) {
        end -= 1;
      }
      const line = this.buffer.slice(start, end);
      if (line.trim().length > 0) {
        if (line.length > this.maxLineLength) {
          this.buffer = "";
          throw new StreamsExportError(
            `NDJSON line exceeded maximum length of ${this.maxLineLength} characters.`,
            "malformed",
            { issues: [`line length exceeded ${this.maxLineLength} characters`] },
          );
        }
        lines.push(line);
      }
      start = newlineIdx + 1;
      newlineIdx = this.buffer.indexOf("\n", start);
    }
    if (start > 0) {
      this.buffer = this.buffer.slice(start);
    }
    return lines;
  }
}

/**
 * Classifies and validates a single non-empty NDJSON line from
 * `GET /api/streams/export`.
 *
 * - `{ "resumption_cursor": "..." }` (or `null`) -> `kind: "cursor"`
 * - Valid backend `Stream` object (validated via `adaptBackendStream`) -> `kind: "record"`
 * - Unparseable JSON, non-object JSON, invalid cursor, or schema violation -> `kind: "malformed"`
 */
export function parseExportNdjsonLine(
  rawLine: string,
  lineNumber: number,
): ParsedExportLine {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawLine);
  } catch (err) {
    return {
      kind: "malformed",
      rawLine,
      lineNumber,
      reason: "Invalid JSON",
      issues: [
        err instanceof Error ? `JSON parse error: ${err.message}` : "Invalid JSON",
      ],
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      kind: "malformed",
      rawLine,
      lineNumber,
      reason: "Expected JSON object",
      issues: [
        `line ${lineNumber}: expected a JSON object, received ${
          parsed === null ? "null" : Array.isArray(parsed) ? "array" : typeof parsed
        }`,
      ],
    };
  }

  const obj = parsed as Record<string, unknown>;

  if ("resumption_cursor" in obj) {
    const cursorValue = obj.resumption_cursor;
    if (cursorValue === null) {
      return {
        kind: "cursor",
        cursor: null,
        rawLine,
        lineNumber,
      };
    }
    if (typeof cursorValue === "string" && cursorValue.trim().length > 0) {
      return {
        kind: "cursor",
        cursor: cursorValue.trim(),
        rawLine,
        lineNumber,
      };
    }
    return {
      kind: "malformed",
      rawLine,
      lineNumber,
      reason: "Invalid resumption_cursor",
      issues: [
        `line ${lineNumber}: resumption_cursor must be a non-empty string or null`,
      ],
    };
  }

  const adapted = adaptBackendStream(obj, `line[${lineNumber}]`);
  if (!adapted.ok) {
    return {
      kind: "malformed",
      rawLine,
      lineNumber,
      reason: "Invalid stream record",
      issues: adapted.issues,
    };
  }

  return {
    kind: "record",
    record: adapted.record,
    raw: obj as unknown as BackendStream,
    rawLine,
    lineNumber,
  };
}

/**
 * Pure helper that parses an iterable of byte or string chunks into
 * classified {@link ParsedExportLine} entries. Ideal for property testing
 * arbitrary chunk boundaries without network mocks.
 */
export function parseExportNdjsonChunks(
  chunks: Iterable<Uint8Array | string>,
  maxLineLength = MAX_NDJSON_LINE_LENGTH,
): ParsedExportLine[] {
  const splitter = new NdjsonLineSplitter(maxLineLength);
  const results: ParsedExportLine[] = [];
  let lineNumber = 0;

  const consume = (lines: string[]) => {
    for (const rawLine of lines) {
      lineNumber += 1;
      results.push(parseExportNdjsonLine(rawLine, lineNumber));
    }
  };

  for (const chunk of chunks) {
    consume(splitter.push(chunk));
  }
  consume(splitter.flush());

  return results;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function createAbortError(): DOMException {
  return new DOMException("Stream export aborted", "AbortError");
}

function buildExportPath(resumeFrom?: string | null): string {
  const trimmed = typeof resumeFrom === "string" ? resumeFrom.trim() : "";
  if (!trimmed) return STREAMS_EXPORT_PATH;
  const params = new URLSearchParams({ resume_from: trimmed });
  return `${STREAMS_EXPORT_PATH}?${params.toString()}`;
}

function buildExportHeaders(
  auth?: StreamExportAuth | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/x-ndjson",
    [ACCEPT_VERSION_HEADER]: REQUESTED_API_VERSION,
  };

  if (auth?.type === "apiKey") {
    const key = auth.apiKey.trim();
    if (key) {
      headers["X-API-Key"] = key;
    }
    return headers;
  }

  if (auth?.type === "jwt") {
    const token = auth.token.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  const sessionToken = getSessionToken();
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  return headers;
}

/**
 * Streams every stream record from `GET /api/streams/export` as NDJSON using a
 * `ReadableStream` reader, separating stream data records from
 * `{ "resumption_cursor": "..." }` lines and validating every record through
 * the backend `Stream` adapter (`adaptBackendStream`).
 */
export async function exportAllStreams(
  options: ExportAllStreamsOptions,
): Promise<ExportAllStreamsResult> {
  const {
    onRecord,
    onCursor,
    onMalformedLine,
    malformedStrategy = "throw",
    signal,
    resumeFrom,
    auth,
    baseUrl,
    fetchImpl = fetch,
  } = options;

  let lastCursor: string | null =
    typeof resumeFrom === "string" && resumeFrom.trim().length > 0
      ? resumeFrom.trim()
      : null;

  if (signal?.aborted) {
    throw createAbortError();
  }

  const path = buildExportPath(lastCursor);
  const url = joinBackendUrl(baseUrl ?? getBackendBaseUrl(), path);
  const headers = buildExportHeaders(auth);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers,
      signal,
    });
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw createAbortError();
    }
    throw new StreamsExportError(
      error instanceof Error
        ? `Stream export request failed: ${error.message}`
        : "Stream export request failed due to a network error.",
      "network",
      { lastCursor, recordsProcessed: 0 },
    );
  }

  inspectApiResponseHeaders(path, response);

  if (!response.ok) {
    const envelope = await parseErrorEnvelope(response);
    if (response.status === 403) {
      const detail = envelope.message ? ` (${envelope.message})` : "";
      throw new StreamsExportError(
        `Access denied (403): full stream export is forbidden for scoped or non-operator callers and requires an operator JWT or an API key with the streams:read permission.${detail}`,
        "forbidden",
        {
          status: 403,
          code: envelope.code ?? "FORBIDDEN",
          requestId: envelope.requestId,
          lastCursor,
          recordsProcessed: 0,
        },
      );
    }

    if (response.status === 401) {
      throw new StreamsExportError(
        envelope.message ??
          "Authentication required (401): provide a valid operator JWT or an API key with streams:read permission.",
        "unauthorized",
        {
          status: 401,
          code: envelope.code ?? "UNAUTHORIZED",
          requestId: envelope.requestId,
          lastCursor,
          recordsProcessed: 0,
        },
      );
    }

    throw new StreamsExportError(
      envelope.message ??
        `Stream export failed with HTTP ${response.status} ${response.statusText}`.trim(),
      "http",
      {
        status: response.status,
        code: envelope.code,
        requestId: envelope.requestId,
        lastCursor,
        recordsProcessed: 0,
      },
    );
  }

  if (!response.body || typeof response.body.getReader !== "function") {
    throw new StreamsExportError(
      "Streaming response body is unavailable in this environment.",
      "unsupported",
      { lastCursor, recordsProcessed: 0 },
    );
  }

  const reader = response.body.getReader();
  const splitter = new NdjsonLineSplitter();
  let recordCount = 0;
  let malformedCount = 0;
  let lineNumber = 0;
  let finishedCleanly = false;

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });

  const processLines = (lines: string[]) => {
    for (const rawLine of lines) {
      if (signal?.aborted) {
        throw createAbortError();
      }
      lineNumber += 1;
      const parsed = parseExportNdjsonLine(rawLine, lineNumber);

      if (parsed.kind === "cursor") {
        if (parsed.cursor !== null) {
          lastCursor = parsed.cursor;
          onCursor?.(parsed.cursor);
        }
        continue;
      }

      if (parsed.kind === "record") {
        recordCount += 1;
        onRecord(parsed.record, {
          raw: parsed.raw,
          rawLine: parsed.rawLine,
          lineNumber: parsed.lineNumber,
        });
        continue;
      }

      malformedCount += 1;
      onMalformedLine?.(parsed);
      if (malformedStrategy !== "skip") {
        throw new StreamsExportError(
          `Malformed NDJSON export line ${parsed.lineNumber}: ${parsed.reason} (${parsed.issues.join("; ")})`,
          "malformed",
          {
            lastCursor,
            lineNumber: parsed.lineNumber,
            issues: parsed.issues,
            recordsProcessed: recordCount,
          },
        );
      }
    }
  };

  const readNextWithAbort = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    if (!signal) {
      return reader.read();
    }
    if (signal.aborted) {
      return Promise.reject(createAbortError());
    }
    return new Promise<ReadableStreamReadResult<Uint8Array>>(
      (resolve, reject) => {
        let settled = false;
        const onSignalAbort = () => {
          if (settled) return;
          settled = true;
          void reader.cancel().catch(() => {});
          reject(createAbortError());
        };
        signal.addEventListener("abort", onSignalAbort, { once: true });
        reader.read().then(
          (result) => {
            if (settled) return;
            settled = true;
            signal.removeEventListener("abort", onSignalAbort);
            resolve(result);
          },
          (error: unknown) => {
            if (settled) return;
            settled = true;
            signal.removeEventListener("abort", onSignalAbort);
            reject(error);
          },
        );
      },
    );
  };

  try {
    while (true) {
      if (signal?.aborted) {
        throw createAbortError();
      }

      let chunkResult: ReadableStreamReadResult<Uint8Array>;
      try {
        chunkResult = await readNextWithAbort();
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) {
          throw createAbortError();
        }
        throw new StreamsExportError(
          error instanceof Error
            ? `Stream interrupted while reading export data: ${error.message}`
            : "Stream interrupted while reading export data.",
          "network",
          { lastCursor, recordsProcessed: recordCount },
        );
      }

      if (signal?.aborted) {
        throw createAbortError();
      }

      if (chunkResult.done) {
        processLines(splitter.flush());
        break;
      }

      if (chunkResult.value && chunkResult.value.byteLength > 0) {
        processLines(splitter.push(chunkResult.value));
      }
    }

    finishedCleanly = true;
    return {
      recordCount,
      lastCursor,
      malformedCount,
      completed: true,
    };
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw createAbortError();
    }
    if (error instanceof StreamsExportError) {
      throw error;
    }
    throw new StreamsExportError(
      error instanceof Error
        ? `Stream export failed: ${error.message}`
        : "Stream export failed unexpectedly.",
      "network",
      { lastCursor, recordsProcessed: recordCount },
    );
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (!finishedCleanly) {
      void reader.cancel().catch(() => {});
    }
    try {
      reader.releaseLock();
    } catch {
      // Lock may already be released after cancel.
    }
  }
}
