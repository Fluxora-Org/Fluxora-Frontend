import { describe, expect, it } from "vitest";
import { validateStreamRecord } from "../../../data/streamRecords";
import {
  adaptBackendStream,
  adaptBackendStreamDetail,
  adaptBackendStreamsPage,
  parseBackendEnvelope,
  type BackendStream,
} from "../backendStream";

const SENDER_ADDRESS =
  "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT";
const RECIPIENT_ADDRESS =
  "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P";

const BACKEND_STREAM_FIXTURE: BackendStream = {
  id: "stream-001",
  sender: SENDER_ADDRESS,
  recipient: RECIPIENT_ADDRESS,
  depositAmount: "48000.1250000",
  streamedAmount: "19200.0500000",
  remainingAmount: "28800.0750000",
  ratePerSecond: "0.001",
  startTime: 1768435200, // 2026-01-15T00:00:00.000Z
  endTime: 1792022400, // 2026-10-15T00:00:00.000Z
  status: "active",
};

describe("parseBackendEnvelope", () => {
  it("parses a valid backend envelope and preserves meta.requestId", () => {
    const result = parseBackendEnvelope({
      success: true,
      data: { streams: [] },
      meta: {
        timestamp: "2026-04-01T12:00:00.000Z",
        requestId: "req-abc-123",
      },
    });

    expect(result).toEqual({
      ok: true,
      value: {
        data: { streams: [] },
        meta: {
          timestamp: "2026-04-01T12:00:00.000Z",
          requestId: "req-abc-123",
        },
      },
    });
  });

  it("rejects envelopes where success is not true or data is missing", () => {
    const result = parseBackendEnvelope({
      success: false,
      meta: { requestId: 42 },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues).toEqual(
        expect.arrayContaining([
          expect.stringContaining("success"),
          expect.stringContaining("data"),
          expect.stringContaining("meta.requestId"),
        ]),
      );
    }
  });
});

describe("adaptBackendStream", () => {
  it("maps a valid backend Stream to a canonical StreamRecord", () => {
    const result = adaptBackendStream(BACKEND_STREAM_FIXTURE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { record } = result;
    expect(record.id).toBe("stream-001");
    expect(record.treasuryAddress).toBe(SENDER_ADDRESS);
    expect(record.recipientAddress).toBe(RECIPIENT_ADDRESS);
    expect(record.depositAmountRaw).toBe("48000.1250000");
    expect(record.depositAmount).toBe(48000.13);
    expect(record.streamedAmount).toBe(19200.05);
    expect(record.remainingAmount).toBe(28800.08);
    // 0.001 * 2,592,000 = 2592.00
    expect(record.monthlyRate).toBe(2592);
    expect(record.progress).toBe(40);
    expect(record.status).toBe("Active");
    expect(record.health).toBe("Healthy");
    expect(record.startDate).toBe("2026-01-15T00:00:00.000Z");
    expect(record.endDate).toBe("2026-10-15T00:00:00.000Z");
    expect(record.asset).toBe("USDC");
    expect(record.withdrawableAmount).toBe(0);
    expect(record.timeline).toEqual([]);
    expect(validateStreamRecord(record)).toEqual([]);
  });

  it("maps paused and completed statuses accurately", () => {
    const paused = adaptBackendStream({
      ...BACKEND_STREAM_FIXTURE,
      status: "paused",
    });
    expect(paused.ok && paused.record.status).toBe("Paused");
    expect(paused.ok && paused.record.health).toBe("Attention");

    const completed = adaptBackendStream({
      ...BACKEND_STREAM_FIXTURE,
      status: "completed",
    });
    expect(completed.ok && completed.record.status).toBe("Completed");
    expect(completed.ok && completed.record.health).toBe("Settled");
  });

  it("never maps cancelled streams to Active", () => {
    const cancelled = adaptBackendStream({
      ...BACKEND_STREAM_FIXTURE,
      status: "cancelled",
    });
    expect(cancelled.ok).toBe(true);
    if (!cancelled.ok) return;

    expect(cancelled.record.status).not.toBe("Active");
    expect(cancelled.record.status).toBe("Completed");
    expect(cancelled.record.health).toBe("Settled");
    expect(cancelled.record.tags).toContain("Cancelled");
    expect(validateStreamRecord(cancelled.record)).toEqual([]);
  });

  it("rejects unknown statuses instead of silently coercing to Active", () => {
    const result = adaptBackendStream({
      ...BACKEND_STREAM_FIXTURE,
      status: "unknown_status",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues).toEqual([
        expect.stringContaining("status"),
      ]);
    }
  });

  it("reports all field-level issues for malformed Stream payloads", () => {
    const result = adaptBackendStream({
      id: "",
      sender: "not-a-stellar-address",
      recipient: "also-invalid",
      depositAmount: "100",
      streamedAmount: "200",
      remainingAmount: "-5",
      ratePerSecond: "1e-5",
      startTime: 2000,
      endTime: 1000,
      status: "broken",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.length).toBeGreaterThanOrEqual(8);
      expect(result.issues.join("\n")).toContain("id");
      expect(result.issues.join("\n")).toContain("sender");
      expect(result.issues.join("\n")).toContain("recipient");
      expect(result.issues.join("\n")).toContain("streamedAmount");
      expect(result.issues.join("\n")).toContain("remainingAmount");
      expect(result.issues.join("\n")).toContain("ratePerSecond");
      expect(result.issues.join("\n")).toContain("endTime");
      expect(result.issues.join("\n")).toContain("status");
    }
  });
});

describe("adaptBackendStreamsPage & adaptBackendStreamDetail", () => {
  it("adapts a paginated streams response and preserves cursor and requestId", () => {
    const result = adaptBackendStreamsPage(
      {
        streams: [BACKEND_STREAM_FIXTURE],
        has_more: true,
        next_cursor: "cursor_xyz",
        total: 42,
      },
      { requestId: "req-page-1" },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.page.streams).toHaveLength(1);
    expect(result.page.hasMore).toBe(true);
    expect(result.page.nextCursor).toBe("cursor_xyz");
    expect(result.page.total).toBe(42);
    expect(result.page.requestId).toBe("req-page-1");
  });

  it("adapts a { stream } detail response", () => {
    const result = adaptBackendStreamDetail({
      stream: BACKEND_STREAM_FIXTURE,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.record.id).toBe("stream-001");
    }
  });

  it("rejects detail payloads missing the stream property", () => {
    const result = adaptBackendStreamDetail({});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues).toEqual(["data missing 'stream' field"]);
    }
  });
});
