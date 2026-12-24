import { describe, expect, it } from "vitest";
import type { StreamRecord } from "../../data/streamRecords";
import {
  compareMonthlyRates,
  compareNumericIds,
  compareStreamDates,
  compareStreamNames,
  extractNumericIdSuffix,
  isMissingDate,
  sortStreams,
  type StreamSortMode,
} from "../streamSorting";

function makeStream(
  overrides: Partial<StreamRecord> & { id: string },
): StreamRecord {
  return {
    name: "Stream",
    recipientName: "Recipient",
    recipientAddress:
      "GBZXN7PIRZGNMHGA7MUUUF4GWPY5AYPV6LY4UV2GL6VJGIQRXFDNMADI",
    treasuryName: "Treasury",
    treasuryAddress: "GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37",
    asset: "USDC",
    status: "Active",
    monthlyRate: 100,
    depositAmount: 1000,
    streamedAmount: 0,
    withdrawableAmount: 0,
    remainingAmount: 1000,
    progress: 0,
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    summary: "",
    health: "Healthy",
    healthNote: "",
    auditNote: "",
    tags: [],
    timeline: [],
    ...overrides,
  };
}

describe("streamSorting", () => {
  describe("extractNumericIdSuffix", () => {
    it("extracts trailing numeric suffixes", () => {
      expect(extractNumericIdSuffix("STR-010")).toBe(10);
      expect(extractNumericIdSuffix("abc123def456")).toBe(456);
      expect(extractNumericIdSuffix("STR-000")).toBe(0);
    });

    it("returns null when there is no suffix or it is not finite", () => {
      expect(extractNumericIdSuffix("STR-")).toBeNull();
      expect(extractNumericIdSuffix("abc")).toBeNull();
      expect(extractNumericIdSuffix("")).toBeNull();
      expect(extractNumericIdSuffix(`STR-${"9".repeat(400)}`)).toBeNull();
    });
  });

  describe("compareNumericIds", () => {
    it("compares trailing numeric suffixes numerically", () => {
      expect(compareNumericIds("STR-2", "STR-10")).toBeLessThan(0);
      expect(compareNumericIds("STR-10", "STR-2")).toBeGreaterThan(0);
    });

    it("falls back to string comparison when suffixes are absent or equal", () => {
      expect(compareNumericIds("STR-2", "STR-2")).toBe(0);
      expect(compareNumericIds("STR-2", "beta")).toBe(
        "STR-2".localeCompare("beta"),
      );
      expect(compareNumericIds("beta", "STR-2")).toBe(
        "beta".localeCompare("STR-2"),
      );
      expect(compareNumericIds("alpha", "beta")).toBeLessThan(0);
    });
  });

  describe("compareMonthlyRates", () => {
    it("compares finite rates numerically", () => {
      expect(compareMonthlyRates(100, 200)).toBeLessThan(0);
      expect(compareMonthlyRates(200, 100)).toBeGreaterThan(0);
      expect(compareMonthlyRates(100, 100)).toBe(0);
    });

    it("treats missing or non-finite rates as the smallest value", () => {
      expect(compareMonthlyRates(100, undefined)).toBe(1);
      expect(compareMonthlyRates(undefined, 100)).toBe(-1);
      expect(compareMonthlyRates(100, NaN)).toBe(1);
      expect(compareMonthlyRates(NaN, 100)).toBe(-1);
      expect(compareMonthlyRates(Infinity, 100)).toBe(-1);
      expect(compareMonthlyRates(100, Infinity)).toBe(1);
      expect(compareMonthlyRates(undefined, undefined)).toBe(0);
      expect(compareMonthlyRates(NaN, Infinity)).toBe(0);
    });
  });

  describe("isMissingDate", () => {
    it("treats undefined, null, and empty strings as missing", () => {
      expect(isMissingDate(undefined)).toBe(true);
      expect(isMissingDate(null as unknown as string)).toBe(true);
      expect(isMissingDate("")).toBe(true);
      expect(isMissingDate("2026-01-01")).toBe(false);
    });
  });

  describe("compareStreamDates", () => {
    it("sorts missing dates last", () => {
      expect(compareStreamDates(undefined, undefined)).toBe(0);
      expect(compareStreamDates("", undefined)).toBe(0);
      expect(compareStreamDates(undefined, "2026-01-01")).toBe(1);
      expect(compareStreamDates("2026-01-01", "")).toBe(-1);
    });

    it("compares present ISO dates lexicographically", () => {
      expect(compareStreamDates("2026-01-01", "2026-02-01")).toBeLessThan(0);
      expect(compareStreamDates("2026-02-01", "2026-01-01")).toBeGreaterThan(0);
      expect(compareStreamDates("2026-01-01", "2026-01-01")).toBe(0);
    });
  });

  describe("compareStreamNames", () => {
    it("compares names case-insensitively and falls back to numeric ids", () => {
      const alpha = makeStream({ id: "STR-002", name: "Alpha" });
      const beta = makeStream({ id: "STR-001", name: "Beta" });
      expect(compareStreamNames(alpha, beta)).toBeLessThan(0);

      const alphaLower = makeStream({ id: "STR-010", name: "alpha" });
      expect(compareStreamNames(alpha, alphaLower)).toBeLessThan(0);
    });

    it("returns zero for identical names and ids", () => {
      const a = makeStream({ id: "STR-001", name: "Alpha" });
      const b = makeStream({ id: "STR-001", name: "Alpha" });
      expect(compareStreamNames(a, b)).toBe(0);
    });
  });

  describe("sortStreams", () => {
    it("sorts by name and breaks ties with numeric ids", () => {
      const streams = [
        makeStream({ id: "STR-010", name: "alpha" }),
        makeStream({ id: "STR-001", name: "Beta" }),
        makeStream({ id: "STR-002", name: "Alpha" }),
      ];
      const sorted = sortStreams(streams, "name");
      expect(sorted.map((s) => s.id)).toEqual([
        "STR-002",
        "STR-010",
        "STR-001",
      ]);
      expect(streams.map((s) => s.id)).toEqual([
        "STR-010",
        "STR-001",
        "STR-002",
      ]);
    });

    it("sorts by rate descending and ties by id then name", () => {
      const byRate = [
        makeStream({ id: "STR-001", name: "Low", monthlyRate: 100 }),
        makeStream({ id: "STR-002", name: "High", monthlyRate: 300 }),
        makeStream({ id: "STR-003", name: "Mid", monthlyRate: 200 }),
      ];
      expect(sortStreams(byRate, "rate").map((s) => s.id)).toEqual([
        "STR-002",
        "STR-003",
        "STR-001",
      ]);

      const sameRate = [
        makeStream({ id: "STR-002", name: "Two", monthlyRate: 100 }),
        makeStream({ id: "STR-010", name: "Ten", monthlyRate: 100 }),
      ];
      expect(sortStreams(sameRate, "rate").map((s) => s.id)).toEqual([
        "STR-010",
        "STR-002",
      ]);

      const sameRateAndId = [
        makeStream({ id: "STR-001", name: "Beta", monthlyRate: 100 }),
        makeStream({ id: "STR-001", name: "Alpha", monthlyRate: 100 }),
      ];
      expect(sortStreams(sameRateAndId, "rate").map((s) => s.name)).toEqual([
        "Alpha",
        "Beta",
      ]);
    });

    it("sorts recent streams newest first and keeps missing dates last", () => {
      const streams = [
        makeStream({ id: "STR-001", name: "Old", startDate: "2025-01-01" }),
        makeStream({ id: "STR-002", name: "Missing", startDate: "" }),
        makeStream({ id: "STR-003", name: "New", startDate: "2026-01-01" }),
      ];
      expect(sortStreams(streams, "recent").map((s) => s.id)).toEqual([
        "STR-003",
        "STR-001",
        "STR-002",
      ]);

      expect(
        sortStreams(
          [
            makeStream({ id: "STR-004", startDate: "" }),
            makeStream({ id: "STR-005", startDate: "2026-01-01" }),
          ],
          "recent",
        ).map((s) => s.id),
      ).toEqual(["STR-005", "STR-004"]);
    });

    it("breaks recent ties by numeric id and then names", () => {
      const sameStart = [
        makeStream({ id: "STR-002", name: "Two", startDate: "2026-01-01" }),
        makeStream({ id: "STR-010", name: "Ten", startDate: "2026-01-01" }),
      ];
      expect(sortStreams(sameStart, "recent").map((s) => s.id)).toEqual([
        "STR-010",
        "STR-002",
      ]);

      const sameStartAndId = [
        makeStream({ id: "STR-001", name: "Beta", startDate: "2026-01-01" }),
        makeStream({ id: "STR-001", name: "Alpha", startDate: "2026-01-01" }),
      ];
      expect(sortStreams(sameStartAndId, "recent").map((s) => s.name)).toEqual([
        "Alpha",
        "Beta",
      ]);

      const bothMissing = [
        makeStream({ id: "STR-002", name: "Two", startDate: "" }),
        makeStream({ id: "STR-001", name: "One", startDate: "" }),
      ];
      expect(sortStreams(bothMissing, "recent").map((s) => s.id)).toEqual([
        "STR-002",
        "STR-001",
      ]);
    });

    it("returns a new array and leaves the input untouched", () => {
      const streams = [
        makeStream({ id: "STR-001" }),
        makeStream({ id: "STR-002" }),
      ];
      const sorted = sortStreams(streams, "name");
      expect(sorted).not.toBe(streams);
      expect(streams.map((s) => s.id)).toEqual(["STR-001", "STR-002"]);
    });
  });
});

/**
 * Ordering rules the cases above leave open (issue #2299): sign symmetry,
 * -Infinity and whitespace edges, numeric-aware names, a mixed fixture with
 * exact expected orders per mode, and input-order independence.
 */
describe("streamSorting ordering rules (#2299)", () => {
  const ids = (streams: StreamRecord[]) => streams.map((s) => s.id);

  /** Deterministic permutations: reversed, rotated by two, interleaved. */
  function permutations<T>(items: T[]): T[][] {
    return [
      [...items].reverse(),
      [...items.slice(2), ...items.slice(0, 2)],
      [
        ...items.filter((_, i) => i % 2 === 1),
        ...items.filter((_, i) => i % 2 === 0),
      ],
    ];
  }

  it("ignores digits that are not at the end of the id", () => {
    expect(extractNumericIdSuffix("10-STR")).toBeNull();
    expect(extractNumericIdSuffix("v2-STR-7")).toBe(7);
  });

  it("orders ids numerically as an Array#sort comparator", () => {
    expect(["STR-10", "STR-2", "STR-1"].sort(compareNumericIds)).toEqual([
      "STR-1",
      "STR-2",
      "STR-10",
    ]);
  });

  it("stays non-zero and antisymmetric for equal suffixes with different prefixes", () => {
    expect(compareNumericIds("ABC-5", "XYZ-5")).not.toBe(0);
    expect(Math.sign(compareNumericIds("ABC-5", "XYZ-5"))).toBe(
      -Math.sign(compareNumericIds("XYZ-5", "ABC-5")),
    );
  });

  it("treats -Infinity like any other non-finite rate", () => {
    expect(compareMonthlyRates(0, -Infinity)).toBeGreaterThan(0);
    expect(compareMonthlyRates(-Infinity, 0)).toBeLessThan(0);
  });

  it("puts non-finite rates last in a descending sort", () => {
    const desc = [NaN, 3, undefined, 10, Infinity, 1].sort((a, b) =>
      compareMonthlyRates(b, a),
    );
    expect(desc.slice(0, 3)).toEqual([10, 3, 1]);
    expect(
      desc.slice(3).every((r) => r === undefined || !Number.isFinite(r)),
    ).toBe(true);
  });

  it("treats a whitespace-only date as present", () => {
    expect(isMissingDate(" ")).toBe(false);
  });

  it("compares names numeric-aware (Stream 2 before Stream 10)", () => {
    const two = makeStream({ id: "STR-9", name: "Stream 2" });
    const ten = makeStream({ id: "STR-1", name: "Stream 10" });
    expect(compareStreamNames(two, ten)).toBeLessThan(0);
  });

  it("breaks case-variant name ties by numeric id in both directions", () => {
    const a = makeStream({ id: "STR-10", name: "alpha" });
    const b = makeStream({ id: "STR-2", name: "Alpha" });
    expect(compareStreamNames(a, b)).toBeGreaterThan(0);
    expect(compareStreamNames(b, a)).toBeLessThan(0);
  });

  const fixture: StreamRecord[] = [
    makeStream({
      id: "STR-1",
      name: "Payroll",
      startDate: "2026-03-01",
      monthlyRate: 500,
    }),
    makeStream({
      id: "STR-2",
      name: "alpha",
      startDate: "2026-05-01",
      monthlyRate: 200,
    }),
    makeStream({
      id: "STR-10",
      name: "Alpha",
      startDate: "2026-05-01",
      monthlyRate: 200,
    }),
    makeStream({
      id: "STR-3",
      name: "Stream 10",
      startDate: "",
      monthlyRate: 900,
    }),
    makeStream({
      id: "STR-4",
      name: "Stream 2",
      startDate: "2026-01-15",
      monthlyRate: 50,
    }),
    makeStream({
      id: "STR-5",
      name: "Grants",
      startDate: undefined as unknown as string,
      monthlyRate: 500,
    }),
  ];

  it.each<[StreamSortMode, string[]]>([
    ["recent", ["STR-10", "STR-2", "STR-1", "STR-4", "STR-5", "STR-3"]],
    ["name", ["STR-2", "STR-10", "STR-5", "STR-1", "STR-4", "STR-3"]],
    ["rate", ["STR-3", "STR-5", "STR-1", "STR-10", "STR-2", "STR-4"]],
  ])('orders a mixed fixture exactly in "%s" mode', (mode, expected) => {
    expect(ids(sortStreams(fixture, mode))).toEqual(expected);
  });

  it("puts NaN, Infinity and missing rates last in rate mode", () => {
    const streams = [
      makeStream({ id: "STR-1", monthlyRate: NaN }),
      makeStream({ id: "STR-2", monthlyRate: 10 }),
      makeStream({ id: "STR-3", monthlyRate: undefined as unknown as number }),
      makeStream({ id: "STR-4", monthlyRate: Infinity }),
      makeStream({ id: "STR-5", monthlyRate: 0 }),
    ];
    const result = ids(sortStreams(streams, "rate"));
    expect(result.slice(0, 2)).toEqual(["STR-2", "STR-5"]);
    expect(result.slice(2)).toEqual(["STR-4", "STR-3", "STR-1"]);
  });

  const modes: StreamSortMode[] = ["recent", "name", "rate"];

  it.each(modes)('is independent of input order in "%s" mode', (mode) => {
    const expected = ids(sortStreams(fixture, mode));
    for (const shuffled of permutations(fixture)) {
      expect(ids(sortStreams(shuffled, mode))).toEqual(expected);
    }
  });

  it.each(modes)('does not mutate the input array in "%s" mode', (mode) => {
    const input = [...fixture];
    const before = ids(input);
    const result = sortStreams(input, mode);
    expect(result).not.toBe(input);
    expect(ids(input)).toEqual(before);
    expect(result).toHaveLength(input.length);
  });

  it("returns an empty array for empty input", () => {
    expect(sortStreams([], "recent")).toEqual([]);
  });
});
