import type { StreamHealth, StreamRecord, StreamStatus } from "../../data/streamRecords";
import {
  compareAmountStrings,
  formatAmountString,
  isValidAmountString,
  multiplyAmountStrings,
  parseAmountString,
} from "../amountPrecision";
import { isValidStellarAddress } from "../stellar";

/**
 * Exact number of seconds in a 30-day month, represented as a decimal string
 * so `ratePerSecond -> monthlyRate` can be computed with bigint arithmetic via
 * {@link multiplyAmountStrings} without floating-point rounding.
 */
const SECONDS_PER_MONTH = "2592000";

/**
 * Backend wire status values emitted by `Fluxora-Backend/src/serialization/stream.ts`.
 */
export type BackendStreamStatus = "active" | "paused" | "completed" | "cancelled";

/**
 * Wire shape of a single stream returned by `GET /api/streams` and
 * `GET /api/streams/:id`.
 */
export interface BackendStream {
  id: string;
  sender: string;
  recipient: string;
  depositAmount: string;
  streamedAmount: string;
  remainingAmount: string;
  ratePerSecond: string;
  startTime: number;
  endTime: number;
  status: BackendStreamStatus;
}

/**
 * Metadata envelope returned alongside backend responses.
 */
export interface BackendResponseMeta {
  timestamp?: string;
  requestId?: string;
}

/**
 * Result of parsing a backend `{ success, data, meta }` envelope.
 */
export interface ParsedBackendEnvelope<T> {
  data: T;
  meta: BackendResponseMeta;
}

/**
 * Paginated streams response returned by {@link getStreamsPage}.
 */
export interface StreamsPage {
  streams: StreamRecord[];
  hasMore: boolean;
  nextCursor: string | null;
  total?: number;
  requestId?: string;
}

/**
 * Explicit defaults for {@link StreamRecord} fields that the backend `Stream`
 * wire shape does not currently provide. Keeping these defaults in the adapter
 * (rather than `normalizeStreamRecord`) makes the backend-to-UI contract
 * explicit and keeps mock/seed normalization untouched.
 */
export const BACKEND_STREAM_DEFAULTS = {
  asset: "USDC",
  withdrawableAmount: 0,
  summary: "",
  timeline: [] as StreamRecord["timeline"],
} as const;

const VALID_BACKEND_STATUSES: readonly BackendStreamStatus[] = [
  "active",
  "paused",
  "completed",
  "cancelled",
];

/**
 * Maps a backend lowercase status to the UI {@link StreamStatus}.
 *
 * **Cancelled handling decision**: `StreamStatus` across the UI currently
 * models `"Active" | "Paused" | "Completed"`. Rather than silently coercing
 * `"cancelled"` to `"Active"` (or expanding `StreamStatus` across unrelated UI
 * components in this PR), `"cancelled"` is explicitly mapped to `"Completed"`
 * (a terminal, non-accruing state) with `health: "Settled"`, a `"Cancelled"`
 * tag, and explicit cancellation notes. Cancelled streams are therefore never
 * rendered as `"Active"` anywhere in the UI.
 */
function mapBackendStatus(status: BackendStreamStatus): {
  status: StreamStatus;
  health: StreamHealth;
  healthNote: string;
  auditNote: string;
  tags: string[];
} {
  switch (status) {
    case "active":
      return {
        status: "Active",
        health: "Healthy",
        healthNote: "",
        auditNote: "",
        tags: [],
      };
    case "paused":
      return {
        status: "Paused",
        health: "Attention",
        healthNote: "",
        auditNote: "",
        tags: [],
      };
    case "completed":
      return {
        status: "Completed",
        health: "Settled",
        healthNote: "",
        auditNote: "",
        tags: [],
      };
    case "cancelled":
      return {
        status: "Completed",
        health: "Settled",
        healthNote: "This stream was cancelled.",
        auditNote: "Stream cancelled on-chain.",
        tags: ["Cancelled"],
      };
  }
}

function abbreviateAddress(address: string): string {
  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

/**
 * Convert a validated decimal amount string to a display `number` through
 * {@link formatAmountString} so no floating-point arithmetic is performed.
 */
function toDisplayNumber(decimalString: string): number {
  return Number(formatAmountString(decimalString, 2));
}

/**
 * Compute integer progress percentage `[0, 100]` from two validated decimal
 * amount strings using pure `bigint` arithmetic.
 */
function computeProgressPercent(streamed: string, deposit: string): number {
  const canonicalDeposit = parseAmountString(deposit);
  const canonicalStreamed = parseAmountString(streamed);
  if (canonicalDeposit === "" || canonicalDeposit === "0") {
    return 0;
  }
  if (canonicalStreamed === "" || canonicalStreamed === "0") {
    return 0;
  }

  const [depInt = "0", depFrac = ""] = canonicalDeposit.split(".");
  const [strInt = "0", strFrac = ""] = canonicalStreamed.split(".");
  const scale = Math.max(depFrac.length, strFrac.length);

  const depScaled = BigInt(depInt + depFrac.padEnd(scale, "0"));
  const strScaled = BigInt(strInt + strFrac.padEnd(scale, "0"));

  if (depScaled <= 0n) return 0;
  const pct = (strScaled * 100n) / depScaled;
  if (pct <= 0n) return 0;
  if (pct >= 100n) return 100;
  return Number(pct);
}

function describeValue(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value;
}

function isValidUnixSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Validate a backend `{ success, data, meta }` envelope and extract `data`
 * along with `meta` (preserving `meta.requestId` for error reporting).
 */
export function parseBackendEnvelope(
  payload: unknown,
): { ok: true; value: ParsedBackendEnvelope<unknown> } | { ok: false; issues: string[] } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      ok: false,
      issues: [`expected envelope object, received ${describeValue(payload)}`],
    };
  }

  const source = payload as Record<string, unknown>;
  const issues: string[] = [];

  if (source.success !== true) {
    issues.push(
      `envelope 'success' must be true, received ${describeValue(source.success)}`,
    );
  }
  if (!("data" in source) || source.data === undefined) {
    issues.push("envelope missing 'data' field");
  }

  const meta: BackendResponseMeta = {};
  if (source.meta !== undefined) {
    if (!source.meta || typeof source.meta !== "object" || Array.isArray(source.meta)) {
      issues.push(
        `envelope 'meta' must be an object when present, received ${describeValue(source.meta)}`,
      );
    } else {
      const rawMeta = source.meta as Record<string, unknown>;
      if (rawMeta.timestamp !== undefined) {
        if (typeof rawMeta.timestamp === "string") {
          meta.timestamp = rawMeta.timestamp;
        } else {
          issues.push("envelope 'meta.timestamp' must be a string when present");
        }
      }
      if (rawMeta.requestId !== undefined) {
        if (typeof rawMeta.requestId === "string") {
          meta.requestId = rawMeta.requestId;
        } else {
          issues.push("envelope 'meta.requestId' must be a string when present");
        }
      }
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      data: source.data,
      meta,
    },
  };
}

/**
 * Validate a single backend `Stream` wire object and adapt it to a canonical
 * {@link StreamRecord}. Returns `{ ok: false, issues }` with all field-level
 * schema violations when invalid.
 */
export function adaptBackendStream(
  raw: unknown,
  prefix = "",
): { ok: true; record: StreamRecord } | { ok: false; issues: string[] } {
  const field = (name: string) => (prefix ? `${prefix}.${name}` : name);

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      issues: [
        `${prefix || "stream"} must be an object, received ${describeValue(raw)}`,
      ],
    };
  }

  const source = raw as Record<string, unknown>;
  const issues: string[] = [];

  if (typeof source.id !== "string" || source.id.trim() === "") {
    issues.push(`${field("id")} must be a non-empty string`);
  }

  if (typeof source.sender !== "string" || !isValidStellarAddress(source.sender)) {
    issues.push(`${field("sender")} must be a valid Stellar address`);
  }

  if (
    typeof source.recipient !== "string" ||
    !isValidStellarAddress(source.recipient)
  ) {
    issues.push(`${field("recipient")} must be a valid Stellar address`);
  }

  const depositValid =
    typeof source.depositAmount === "string" &&
    isValidAmountString(source.depositAmount);
  if (!depositValid) {
    issues.push(`${field("depositAmount")} must be a valid decimal string`);
  }

  const streamedValid =
    typeof source.streamedAmount === "string" &&
    isValidAmountString(source.streamedAmount);
  if (!streamedValid) {
    issues.push(`${field("streamedAmount")} must be a valid decimal string`);
  }

  const remainingValid =
    typeof source.remainingAmount === "string" &&
    isValidAmountString(source.remainingAmount);
  if (!remainingValid) {
    issues.push(`${field("remainingAmount")} must be a valid decimal string`);
  }

  const rateValid =
    typeof source.ratePerSecond === "string" &&
    isValidAmountString(source.ratePerSecond);
  if (!rateValid) {
    issues.push(`${field("ratePerSecond")} must be a valid decimal string`);
  }

  if (depositValid && streamedValid) {
    if (
      compareAmountStrings(
        source.streamedAmount as string,
        source.depositAmount as string,
      ) > 0
    ) {
      issues.push(
        `${field("streamedAmount")} cannot exceed depositAmount`,
      );
    }
  }

  if (depositValid && remainingValid) {
    if (
      compareAmountStrings(
        source.remainingAmount as string,
        source.depositAmount as string,
      ) > 0
    ) {
      issues.push(
        `${field("remainingAmount")} cannot exceed depositAmount`,
      );
    }
  }

  const startValid = isValidUnixSeconds(source.startTime);
  if (!startValid) {
    issues.push(`${field("startTime")} must be a non-negative Unix timestamp in seconds`);
  }

  const endValid = isValidUnixSeconds(source.endTime);
  if (!endValid) {
    issues.push(`${field("endTime")} must be a non-negative Unix timestamp in seconds`);
  }

  if (startValid && endValid && (source.endTime as number) < (source.startTime as number)) {
    issues.push(`${field("endTime")} must be >= startTime`);
  }

  const statusValid =
    typeof source.status === "string" &&
    (VALID_BACKEND_STATUSES as readonly string[]).includes(source.status);
  if (!statusValid) {
    issues.push(
      `${field("status")} must be one of ${VALID_BACKEND_STATUSES.join("|")}, received ${describeValue(source.status) === "string" ? `'${source.status}'` : describeValue(source.status)}`,
    );
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const id = (source.id as string).trim();
  const sender = source.sender as string;
  const recipient = source.recipient as string;
  const depositAmountRaw = (source.depositAmount as string).trim();
  const streamedAmountRaw = (source.streamedAmount as string).trim();
  const remainingAmountRaw = (source.remainingAmount as string).trim();
  const ratePerSecondRaw = (source.ratePerSecond as string).trim();
  const startTime = source.startTime as number;
  const endTime = source.endTime as number;
  const backendStatus = source.status as BackendStreamStatus;

  const monthlyRateStr = multiplyAmountStrings(
    ratePerSecondRaw,
    SECONDS_PER_MONTH,
    2,
  );
  const statusMapping = mapBackendStatus(backendStatus);

  const record: StreamRecord = {
    id,
    depositAmountRaw,
    name: `Stream ${id}`,
    recipientName: abbreviateAddress(recipient),
    recipientAddress: recipient,
    treasuryName: abbreviateAddress(sender),
    treasuryAddress: sender,
    asset: BACKEND_STREAM_DEFAULTS.asset,
    status: statusMapping.status,
    monthlyRate: Number(monthlyRateStr),
    depositAmount: toDisplayNumber(depositAmountRaw),
    streamedAmount: toDisplayNumber(streamedAmountRaw),
    withdrawableAmount: BACKEND_STREAM_DEFAULTS.withdrawableAmount,
    remainingAmount: toDisplayNumber(remainingAmountRaw),
    progress: computeProgressPercent(streamedAmountRaw, depositAmountRaw),
    startDate: new Date(startTime * 1000).toISOString(),
    endDate: new Date(endTime * 1000).toISOString(),
    summary: BACKEND_STREAM_DEFAULTS.summary,
    health: statusMapping.health,
    healthNote: statusMapping.healthNote,
    auditNote: statusMapping.auditNote,
    tags: statusMapping.tags,
    timeline: [...BACKEND_STREAM_DEFAULTS.timeline],
  };

  return { ok: true, record };
}

/**
 * Validate and adapt the `data` payload of `GET /api/streams`:
 * `{ streams: BackendStream[], has_more: boolean, next_cursor: string | null, total?: number }`.
 */
export function adaptBackendStreamsPage(
  data: unknown,
  meta: BackendResponseMeta,
): { ok: true; page: StreamsPage } | { ok: false; issues: string[] } {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return {
      ok: false,
      issues: [`data must be an object, received ${describeValue(data)}`],
    };
  }

  const source = data as Record<string, unknown>;
  const issues: string[] = [];

  if (!Array.isArray(source.streams)) {
    issues.push(
      `data.streams must be an array, received ${describeValue(source.streams)}`,
    );
  }
  if (typeof source.has_more !== "boolean") {
    issues.push(
      `data.has_more must be a boolean, received ${describeValue(source.has_more)}`,
    );
  }
  if (source.next_cursor !== null && typeof source.next_cursor !== "string") {
    issues.push(
      `data.next_cursor must be a string or null, received ${describeValue(source.next_cursor)}`,
    );
  }
  if (
    source.total !== undefined &&
    (typeof source.total !== "number" ||
      !Number.isInteger(source.total) ||
      source.total < 0)
  ) {
    issues.push("data.total must be a non-negative integer when present");
  }

  const streams: StreamRecord[] = [];
  if (Array.isArray(source.streams)) {
    source.streams.forEach((entry, index) => {
      const adapted = adaptBackendStream(entry, `streams[${index}]`);
      if (adapted.ok) {
        streams.push(adapted.record);
      } else {
        issues.push(...adapted.issues);
      }
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    page: {
      streams,
      hasMore: source.has_more as boolean,
      nextCursor: source.next_cursor as string | null,
      total: source.total as number | undefined,
      requestId: meta.requestId,
    },
  };
}

/**
 * Validate and adapt the `data` payload of `GET /api/streams/:id`:
 * `{ stream: BackendStream }`.
 */
export function adaptBackendStreamDetail(
  data: unknown,
): { ok: true; record: StreamRecord } | { ok: false; issues: string[] } {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return {
      ok: false,
      issues: [`data must be an object, received ${describeValue(data)}`],
    };
  }

  const source = data as Record<string, unknown>;
  if (!("stream" in source)) {
    return {
      ok: false,
      issues: ["data missing 'stream' field"],
    };
  }

  return adaptBackendStream(source.stream, "stream");
}
