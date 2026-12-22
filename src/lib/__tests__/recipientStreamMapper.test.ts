import { describe, expect, it } from "vitest";
import type { StreamRecord } from "../../data/streamRecords";
import { toRecipientStream } from "../recipientStreamMapper";

function makeStreamRecord(overrides: Partial<StreamRecord> = {}): StreamRecord {
  return {
    id: "STR-101",
    name: "Core Protocol Grant",
    recipientName: "Alice M.",
    recipientAddress:
      "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    treasuryName: "Protocol Growth Treasury",
    treasuryAddress:
      "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT",
    asset: "USDC",
    status: "Active",
    monthlyRate: 5000,
    depositAmount: 48000,
    streamedAmount: 19250,
    withdrawableAmount: 4200,
    remainingAmount: 28750,
    progress: 40,
    startDate: "2026-01-15",
    endDate: "2026-10-15",
    summary: "Core grant stream for protocol engineering.",
    health: "Healthy",
    healthNote: "",
    auditNote: "",
    tags: [],
    timeline: [],
    ...overrides,
  };
}

describe("toRecipientStream", () => {
  it("maps treasuryName to sender, lower-cases status, and formats depositAmount", () => {
    const record = makeStreamRecord();

    expect(toRecipientStream(record)).toEqual({
      id: "STR-101",
      sender: "Protocol Growth Treasury",
      amount: "48000",
      status: "active",
      progress: 40,
      rate: 5000,
      startTime: "2026-01-15",
      withdrawableAmount: 4200,
      streamedAmount: 19250,
    });
  });

  it("prefers exact decimal depositAmountRaw when present", () => {
    const record = makeStreamRecord({
      depositAmount: 1234.5678901,
      depositAmountRaw: "1234.5678901",
    });

    const mapped = toRecipientStream(record);
    expect(mapped.amount).toBe("1234.5678901");
  });

  it("falls back to depositAmount when depositAmountRaw is blank", () => {
    const record = makeStreamRecord({
      depositAmount: 9500.25,
      depositAmountRaw: "   ",
    });

    const mapped = toRecipientStream(record);
    expect(mapped.amount).toBe("9500.25");
  });

  it.each([
    ["Active", "active"],
    ["Paused", "paused"],
    ["Completed", "completed"],
  ] as const)("maps status %s to %s", (status, expected) => {
    const record = makeStreamRecord({ status });
    expect(toRecipientStream(record).status).toBe(expected);
  });
});
