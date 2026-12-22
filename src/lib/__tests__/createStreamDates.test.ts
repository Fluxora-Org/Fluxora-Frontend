import { describe, expect, it } from "vitest";
import {
  computeStreamEndDate,
  formatLocalDateTime,
  isBeforeLocalDateTime,
  isDateTimeInPast,
  parseLocalDateTime,
  validateCliffBeforeEnd,
} from "../createStreamDates";

const NOW = new Date("2026-06-20T12:00:00");

describe("create stream date helpers", () => {
  it("parses local datetime strings and rejects empty or invalid values", () => {
    expect(parseLocalDateTime("2026-06-20T12:30")?.getTime()).toBe(
      new Date("2026-06-20T12:30").getTime(),
    );
    expect(parseLocalDateTime("")).toBeNull();
    expect(parseLocalDateTime("not-a-date")).toBeNull();
  });

  it("treats absent, invalid, and before-now values as past", () => {
    expect(isDateTimeInPast("", NOW)).toBe(true);
    expect(isDateTimeInPast("not-a-date", NOW)).toBe(true);
    expect(isDateTimeInPast("2026-06-20T11:59", NOW)).toBe(true);
    expect(isDateTimeInPast("2026-06-20T12:00", NOW)).toBe(false);
    expect(isDateTimeInPast("2026-06-20T12:01", NOW)).toBe(false);
  });

  it("compares start and cliff datetimes with the same local representation", () => {
    expect(isBeforeLocalDateTime("2026-06-20T13:00", "2026-06-20T14:00")).toBe(
      true,
    );
    expect(isBeforeLocalDateTime("2026-06-20T14:00", "2026-06-20T14:00")).toBe(
      false,
    );
    expect(isBeforeLocalDateTime("2026-06-20T15:00", "2026-06-20T14:00")).toBe(
      false,
    );
  });

  it("formats invalid review values as a stable fallback", () => {
    expect(formatLocalDateTime("not-a-date")).toBe("-");
  });

  it("formats a valid datetime with explicit Intl.DateTimeFormat options (not bare toLocaleString)", () => {
    const result = formatLocalDateTime("2026-06-20T12:30");
    // Should produce a locale-aware string with date and time components
    expect(result).toContain("2026");
    expect(result).toMatch(/\d/); // contains digits
    expect(result).not.toBe("-");
    // Must include a time component (hour:minute)
    expect(result).toMatch(/12/);
    // Should NOT match the raw ISO input — it must be locale-formatted
    expect(result).not.toBe("2026-06-20T12:30");
  });

  it("uses createDateTimeFormat so the format is explicit, not implementation-defined", () => {
    // The result should be the same regardless of browser/engine locale defaults
    // because we pass explicit year/month/day/hour/minute options.
    const result = formatLocalDateTime("2026-07-04T09:15");
    expect(result).toContain("2026");
    expect(result).toMatch(/7\/|07\.|07-/); // July in some locale format
    expect(result).toMatch(/15/); // minutes preserved
  });
});

describe("computeStreamEndDate and validateCliffBeforeEnd", () => {
  const START = new Date("2026-06-20T12:00:00Z");
  const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

  it("computes the end date from start and duration in months", () => {
    const end = computeStreamEndDate(START, 2);
    expect(end?.getTime()).toBe(START.getTime() + 2 * MONTH_MS);
  });

  it("returns null for invalid start dates or durations", () => {
    expect(computeStreamEndDate(new Date(NaN), 2)).toBeNull();
    expect(computeStreamEndDate("2026-06-20" as unknown as Date, 2)).toBeNull();
    expect(computeStreamEndDate(START, 0)).toBeNull();
    expect(computeStreamEndDate(START, -1)).toBeNull();
    expect(computeStreamEndDate(START, Infinity)).toBeNull();
    expect(computeStreamEndDate(START, NaN)).toBeNull();
  });

  it("validates cliff dates against the end date", () => {
    const end = computeStreamEndDate(START, 1)!;
    expect(validateCliffBeforeEnd(new Date(NaN), end)).toBe("Cliff date is invalid.");
    expect(validateCliffBeforeEnd("bad" as unknown as Date, end)).toBe(
      "Cliff date is invalid.",
    );
    expect(validateCliffBeforeEnd(START, new Date(NaN))).toBe(
      "Stream end date is invalid.",
    );
    expect(validateCliffBeforeEnd(START, "bad" as unknown as Date)).toBe(
      "Stream end date is invalid.",
    );
    expect(validateCliffBeforeEnd(new Date(end.getTime() + 1), end)).toBe(
      "Cliff date must be on or before the stream end date.",
    );
    expect(validateCliffBeforeEnd(START, end)).toBeNull();
    expect(validateCliffBeforeEnd(end, end)).toBeNull();
  });

  it("treats an invalid datetime on either side as out of order", () => {
    expect(isBeforeLocalDateTime("not-a-date", "2026-06-20T14:00")).toBe(true);
    expect(isBeforeLocalDateTime("2026-06-20T13:00", "not-a-date")).toBe(true);
    expect(isBeforeLocalDateTime("not-a-date", "not-a-date")).toBe(true);
  });
});
