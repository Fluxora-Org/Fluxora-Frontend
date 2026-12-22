/**
 * Tests for src/lib/formatters.ts
 *
 * The formatters resolve the user's locale from `navigator.language` with a
 * safe fallback to `"en-US"`. In the Node/jsdom test environment the default
 * locale is "en-US", which means exact formatted strings are stable here.
 * The important thing these tests assert is:
 *   • the correct number of decimal digits
 *   • correct suffix/prefix placement
 *   • safe fallback for invalid inputs
 *   • graceful handling of non-default / unusual locale strings
 *
 * Issue: #388 Localize number, currency, and date formatting via the browser locale
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import {
  resolveLocale,
  setFormattingLocale,
  getFormattingLocale,
  createDateTimeFormat,
  formatUsdc,
  formatUsdcPerMonth,
  formatNumber,
  formatAssetAmount,
  formatLocalDate,
  formatTokenAmount,
  assertSafeInteger,
} from "../formatters";

// ─── formatUsdc ──────────────────────────────────────────────────────────────

describe("formatUsdc", () => {
  it("formats a fractional amount with exactly 2 decimal places", () => {
    const result = formatUsdc(1234.56);
    expect(result).toMatch(/1[,.]?234[.,]56 USDC/);
    expect(result).toMatch(/ USDC$/);
  });

  it("formats an integer with two trailing zeros", () => {
    const result = formatUsdc(1000);
    expect(result).toMatch(/1[,.]?000[.,]00 USDC/);
  });

  it("formats zero as 0.00 USDC", () => {
    expect(formatUsdc(0)).toMatch(/0[.,]00 USDC/);
  });

  it("formats large amounts (grouping present)", () => {
    const result = formatUsdc(1_000_000.99);
    expect(result).toMatch(/ USDC$/);
    // Numeric value round-trips — grouping separators vary by locale but value is preserved
    const numeric = parseFloat(result.replace(/[^\d.]/g, ""));
    expect(numeric).toBeCloseTo(1_000_000.99, 1);
  });

  it("returns safe placeholder for NaN", () => {
    expect(formatUsdc(NaN)).toBe("— USDC");
  });

  it("returns safe placeholder for negative values", () => {
    expect(formatUsdc(-50)).toBe("— USDC");
  });

  it("returns safe placeholder for Infinity", () => {
    expect(formatUsdc(Infinity)).toBe("— USDC");
  });

  it("returns safe placeholder for -Infinity", () => {
    expect(formatUsdc(-Infinity)).toBe("— USDC");
  });
});

// ─── formatUsdcPerMonth ──────────────────────────────────────────────────────

describe("formatUsdcPerMonth", () => {
  it("appends / mo suffix after the USDC amount", () => {
    const result = formatUsdcPerMonth(5000);
    expect(result).toContain("USDC");
    expect(result).toMatch(/\/ mo$/);
  });

  it("passes through the safe placeholder for invalid values", () => {
    expect(formatUsdcPerMonth(NaN)).toBe("— USDC / mo");
    expect(formatUsdcPerMonth(-1)).toBe("— USDC / mo");
  });

  it("includes two decimal places for the amount", () => {
    const result = formatUsdcPerMonth(500);
    expect(result).toMatch(/500[.,]00 USDC \/ mo/);
  });
});

// ─── formatNumber ────────────────────────────────────────────────────────────

describe("formatNumber", () => {
  it("formats an integer with no decimal places by default", () => {
    // The default is 0 fraction digits; just check the value round-trips
    const result = formatNumber(48500);
    const numeric = parseInt(result.replace(/\D/g, ""), 10);
    expect(numeric).toBe(48500);
  });

  it("respects a custom maxFractionDigits", () => {
    const result = formatNumber(1234.5678, 2);
    // At most 2 fraction digits, the value should be preserved to 2 places
    expect(result).toMatch(/1[,.]?234[.,]57|1[,.]?234[.,]57/);
  });

  it("formats zero", () => {
    expect(formatNumber(0)).toMatch(/^0$/);
  });

  it("returns a string (not undefined / null)", () => {
    expect(typeof formatNumber(100)).toBe("string");
  });
});

// ─── formatAssetAmount ───────────────────────────────────────────────────────

describe("formatAssetAmount", () => {
  it("formats amount with asset ticker", () => {
    const result = formatAssetAmount(5000, "USDC");
    expect(result).toContain("USDC");
    const numeric = parseInt(result.replace(/\D/g, ""), 10);
    expect(numeric).toBe(5000);
  });

  it("appends a suffix when provided", () => {
    const result = formatAssetAmount(5000, "USDC", "/mo");
    expect(result).toMatch(/USDC\/mo$/);
  });

  it("produces no extra space when asset is empty string", () => {
    const result = formatAssetAmount(100, "");
    expect(result).not.toContain("  ");
  });

  // Regression: without maxFractionDigits the default of 0 would silently round
  // fractional amounts to whole numbers, giving callers a misleading figure.
  it("preserves fractional precision when maxFractionDigits is specified", () => {
    const result = formatAssetAmount(1234.567, "XLM", "", 2);
    expect(result).toContain("XLM");
    // Value must NOT have been silently rounded to a whole number
    expect(result).not.toMatch(/^1[,.]?234 XLM$/);
    // Two decimal places: locale-agnostic check on the numeric portion
    const numericPart = result.replace(/[^\d.,]/g, "");
    const parsed = parseFloat(numericPart.replace(",", ""));
    expect(parsed).toBeCloseTo(1234.57, 1);
  });

  it("still rounds to whole number by default (backward-compatible)", () => {
    const result = formatAssetAmount(1234.9, "XLM");
    // Default maxFractionDigits = 0: should round to nearest integer
    const numericPart = result.replace(/[^\d]/g, "");
    expect(parseInt(numericPart, 10)).toBe(1235);
  });
});

// ─── assertSafeInteger ───────────────────────────────────────────────────────

describe("assertSafeInteger", () => {
  it("does not throw for a safe integer", () => {
    expect(() => assertSafeInteger(0)).not.toThrow();
    expect(() => assertSafeInteger(Number.MAX_SAFE_INTEGER)).not.toThrow();
    expect(() => assertSafeInteger(-Number.MAX_SAFE_INTEGER)).not.toThrow();
  });

  it("does not throw for a non-integer float", () => {
    // Floats are allowed through — only integer values are guarded
    expect(() => assertSafeInteger(1234.56)).not.toThrow();
  });

  it("throws RangeError for a positive unsafe integer", () => {
    const unsafe = Number.MAX_SAFE_INTEGER + 1;
    expect(() => assertSafeInteger(unsafe)).toThrow(RangeError);
  });

  it("throws RangeError for a negative unsafe integer", () => {
    const unsafe = -(Number.MAX_SAFE_INTEGER + 1);
    expect(() => assertSafeInteger(unsafe)).toThrow(RangeError);
  });
});

// ─── formatTokenAmount ───────────────────────────────────────────────────────

describe("formatTokenAmount", () => {
  // ── Basic positive amounts ────────────────────────────────────────────────

  it("formats 1 XLM expressed in stroops (bigint)", () => {
    // 1 XLM = 10_000_000 stroops, 7 decimals
    const result = formatTokenAmount(10_000_000n, 7, "XLM");
    expect(result).toMatch(/1[.,]0{7} XLM/);
  });

  it("formats zero stroops as 0 (bigint)", () => {
    const result = formatTokenAmount(0n, 7, "XLM");
    expect(result).toMatch(/^0[.,]0{7} XLM$/);
  });

  it("formats a large bigint beyond MAX_SAFE_INTEGER without precision loss", () => {
    const large = 9_007_199_254_740_993n;
    const result = formatTokenAmount(large, 0, "USDC");
    // The exact digits must be present (no rounding)
    expect(result).toContain("9");
    expect(result).toContain("USDC");
    // The raw numeric portion must round-trip without silent truncation
    const digits = result.replace(/\D/g, "");
    expect(digits).toContain("9007199254740993".replace(/\D/g, ""));
  });

  it("accepts a decimal integer string and formats correctly", () => {
    const result = formatTokenAmount("10000000", 7, "XLM");
    expect(result).toMatch(/1[.,]0{7} XLM/);
  });

  it("accepts a safe number and formats correctly", () => {
    const result = formatTokenAmount(10_000_000, 7, "XLM");
    expect(result).toMatch(/1[.,]0{7} XLM/);
  });

  it("appends a suffix when provided", () => {
    const result = formatTokenAmount(10_000_000n, 7, "XLM", "/mo");
    expect(result).toMatch(/XLM\/mo$/);
  });

  it("omits the asset when asset is empty string", () => {
    const result = formatTokenAmount(10_000_000n, 7);
    expect(result).not.toContain("XLM");
    expect(result).not.toContain("  ");
  });

  it("formats decimals=0 as a pure integer with locale grouping", () => {
    const result = formatTokenAmount(9_000_000n, 0, "USDC");
    // Just check the number appears and the asset is present
    const numericPart = parseInt(result.replace(/\D/g, ""), 10);
    expect(numericPart).toBe(9_000_000);
    expect(result).toContain("USDC");
  });

  // ── Negative amounts with non-zero whole part ─────────────────────────────

  it("formats -1 XLM (negative large magnitude) correctly (bigint)", () => {
    // -10_000_000 stroops = -1.0000000 XLM
    const result = formatTokenAmount(-10_000_000n, 7, "XLM");
    expect(result).toMatch(/^-/);
    expect(result).toContain("XLM");
  });

  it("formats -1 XLM correctly (string input)", () => {
    const result = formatTokenAmount("-10000000", 7, "XLM");
    expect(result).toMatch(/^-/);
  });

  it("formats -1 XLM correctly (number input)", () => {
    const result = formatTokenAmount(-10_000_000, 7, "XLM");
    expect(result).toMatch(/^-/);
  });

  // ── #954 regression: negative zero-whole-part ────────────────────────────
  // raw = -500_000, decimals = 7 → wholePart = 0n, represents -0.05 XLM.
  // Before the fix this rendered as "0.0500000 XLM" (sign silently dropped).

  it("#954 bigint: -500_000n with 7 decimals starts with '-' (not '0')", () => {
    const result = formatTokenAmount(-500_000n, 7, "XLM");
    expect(result).toMatch(/^-/);
    expect(result).toContain("XLM");
    // Must NOT start with bare "0" (which would mean sign was lost)
    expect(result).not.toMatch(/^0/);
  });

  it("#954 string: '-500000' with 7 decimals starts with '-'", () => {
    const result = formatTokenAmount("-500000", 7, "XLM");
    expect(result).toMatch(/^-/);
    expect(result).not.toMatch(/^0/);
  });

  it("#954 number: -500_000 with 7 decimals starts with '-'", () => {
    const result = formatTokenAmount(-500_000, 7, "XLM");
    expect(result).toMatch(/^-/);
    expect(result).not.toMatch(/^0/);
  });

  it("#954 fractional digits are preserved for zero-whole-part negative", () => {
    // -500_000 / 10^7 = -0.0500000 — verify the fractional digits are correct
    const result = formatTokenAmount(-500_000n, 7, "XLM");
    // After the leading '-0<sep>' the fractional part should be '0500000'
    expect(result).toMatch(/^-0[.,]0500000 XLM$/);
  });

  it("#954 smallest negative amount (-1 stroop) renders with leading '-'", () => {
    const result = formatTokenAmount(-1n, 7, "XLM");
    expect(result).toMatch(/^-/);
    expect(result).not.toMatch(/^0/);
  });

  it("#954 positive zero is unaffected (no spurious '-')", () => {
    const result = formatTokenAmount(0n, 7, "XLM");
    expect(result).not.toMatch(/^-/);
  });

  it("#954 positive small amount is unaffected", () => {
    const result = formatTokenAmount(500_000n, 7, "XLM");
    expect(result).not.toMatch(/^-/);
    expect(result).toMatch(/^0/);
  });

  // ── Input validation ──────────────────────────────────────────────────────

  it("throws TypeError for a non-integer string", () => {
    expect(() => formatTokenAmount("1234.56", 7, "XLM")).toThrow(TypeError);
  });

  it("throws TypeError for an empty string", () => {
    expect(() => formatTokenAmount("", 7, "XLM")).toThrow(TypeError);
  });

  it("throws RangeError for an unsafe integer number", () => {
    const unsafe = Number.MAX_SAFE_INTEGER + 1;
    expect(() => formatTokenAmount(unsafe, 0, "USDC")).toThrow(RangeError);
  });
});

// ─── formatLocalDate ─────────────────────────────────────────────────────────

describe("formatLocalDate", () => {
  it('returns "Not set" for undefined', () => {
    expect(formatLocalDate(undefined)).toBe("Not set");
  });

  it('returns "Not set" for empty string', () => {
    expect(formatLocalDate("")).toBe("Not set");
  });

  it("returns a custom fallback when provided", () => {
    expect(formatLocalDate(undefined, {}, "N/A")).toBe("N/A");
  });

  it("returns a non-empty string for a valid ISO date", () => {
    const result = formatLocalDate("2025-06-15");
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe("Not set");
    expect(result).not.toMatch(/NaN/);
  });

  it("accepts custom Intl.DateTimeFormatOptions", () => {
    const result = formatLocalDate("2025-06-15", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    // A long month format should contain at least one alphabetic character
    expect(result).toMatch(/[A-Za-z]/);
  });

  it("includes time portion when hour/minute options are provided", () => {
    const result = formatLocalDate("2025-06-15T15:00:00Z", {
      hour: "numeric",
      minute: "2-digit",
    });
    expect(result).toMatch(/\d/);
    expect(typeof result).toBe("string");
  });

  it('returns fallback for a malformed date string instead of throwing', () => {
    expect(formatLocalDate("not-a-date")).toBe("Not set");
  });

  it("returns custom fallback for a malformed date string when provided", () => {
    expect(formatLocalDate("not-a-date", {}, "N/A")).toBe("N/A");
  });
});



describe("app-selected formatting locale", () => {
// ─── Active Formatting Locale ────────────────────────────────────────────────

describe("active formatting locale", () => {
  afterEach(() => {
    setFormattingLocale(null);
    Object.defineProperty(navigator, "language", {
      value: "en-US",
      configurable: true,
    });
  });

  it("uses the app-selected Spanish locale for number formatting", () => {
    Object.defineProperty(navigator, "language", {
      value: "en-US",
      configurable: true,
    });
    setFormattingLocale("es");
    expect(getFormattingLocale()).toBe("es-ES");
    const result = formatUsdc(22600);
    expect(result).toMatch(/22[.\s\u00A0\u202F]?600,00 USDC/);
  });

  it("uses the app-selected English locale when browser is Spanish", () => {
    Object.defineProperty(navigator, "language", {
      value: "es-ES",
      configurable: true,
    });
    setFormattingLocale("en");
    expect(getFormattingLocale()).toBe("en-US");
    expect(formatUsdc(22600)).toBe("22,600.00 USDC");
  });

  it("maps zx to en-US formatting locale", () => {
    setFormattingLocale("zx");
    expect(getFormattingLocale()).toBe("en-US");
  });

  it("falls back to navigator.language when app locale is cleared", () => {
    Object.defineProperty(navigator, "language", {
      value: "es-ES",
      configurable: true,
    });
    setFormattingLocale(null);
    expect(resolveLocale()).toBe("es-ES");
    expect(formatUsdc(22600)).toMatch(/22[.\s\u00A0\u202F]?600,00 USDC/);
  });

  it("keeps exact token digits under Spanish formatting", () => {
    setFormattingLocale("es");
    const result = formatTokenAmount("90071992547409931234567", 7, "USDC");
    const digits = result.replace(/\D/g, "");
    expect(digits).toBe("90071992547409931234567");
    expect(result).toContain("USDC");
  });
});
      writable: true,
    });
  });

  it("stores and clears the active locale", () => {
    setFormattingLocale("es");
    expect(getFormattingLocale()).toBe("es");
    setFormattingLocale(null);
    expect(getFormattingLocale()).toBeNull();
  });

  it("formats numbers with Spanish grouping and decimal separators", () => {
    setFormattingLocale("es");
    expect(formatNumber(22600)).toBe("22.600");
    expect(formatNumber(1234.5, 2)).toBe("1.234,5");
    expect(formatUsdc(22600)).toBe("22.600,00 USDC");
    expect(formatAssetAmount(1234.567, "XLM", "", 2)).toBe("1.234,57 XLM");
  });

  it("formats dates using the selected Spanish locale", () => {
    setFormattingLocale("es");
    const formatted = createDateTimeFormat({ month: "long" }).format(
      new Date("2025-06-15T12:00:00Z"),
    );
    expect(formatted).toBe("junio");
  });

  it("keeps every digit exact for token amounts under es", () => {
    setFormattingLocale("es");
    expect(formatTokenAmount("9007199254740993", 0, "USDC")).toBe(
      "9.007.199.254.740.993 USDC",
    );
    expect(formatTokenAmount(123456789n, 7, "XLM")).toBe("12,3456789 XLM");
    expect(formatTokenAmount(-500_000n, 7, "XLM")).toBe("-0,0500000 XLM");
  });

  it("preserves the navigator region when the language matches", () => {
    Object.defineProperty(navigator, "language", {
      value: "es-MX",
      configurable: true,
      writable: true,
    });
    setFormattingLocale("es");
    expect(resolveLocale()).toBe("es-MX");
  });

  it("maps zx to en-US", () => {
    setFormattingLocale("zx");
    expect(resolveLocale()).toBe("en-US");
  });

  it("falls back to navigator.language when locale is cleared", () => {
    Object.defineProperty(navigator, "language", {
      value: "de-DE",
      configurable: true,
      writable: true,
    });
    setFormattingLocale("es");
    expect(resolveLocale()).toBe("es-ES");
    setFormattingLocale(null);
    expect(resolveLocale()).toBe("de-DE");
    expect(formatNumber(1234.5, 2)).toBe("1.234,5");
  });

  it("falls back to navigator.language when the set locale is unsupported", () => {
    Object.defineProperty(navigator, "language", {
      value: "fr-FR",
      configurable: true,
      writable: true,
    });
    setFormattingLocale("not-a-valid-locale!");
    expect(resolveLocale()).toBe("fr-FR");
  });
});

// ─── Locale Resilience ────────────────────────────────────────────────────────
// Regression tests for issue #388: ensure the formatters don't throw or produce
// NaN/garbled output when Intl APIs are given unusual / malformed locale values.

describe("locale resilience", () => {
  afterEach(() => {
    // Restore default locale so other tests are not affected
    Object.defineProperty(navigator, "language", {
      value: "en-US",
      configurable: true,
    });
  });

  function setMockLocale(locale: string) {
    Object.defineProperty(navigator, "language", {
      value: locale,
      configurable: true,
      writable: true,
    });
  }

  // ─── resolveLocale ────────────────────────────────────────────────────────

  describe("resolveLocale", () => {
    it("returns the locale when navigator.language is a valid BCP 47 tag (ar-EG)", () => {
      setMockLocale("ar-EG");
      expect(resolveLocale()).toBe("ar-EG");
    });

    it("returns the locale when navigator.language is zh-Hans-CN", () => {
      setMockLocale("zh-Hans-CN");
      expect(resolveLocale()).toBe("zh-Hans-CN");
    });

    it('returns "en-US" fallback for a malformed locale string', () => {
      setMockLocale("not-a-valid-locale!");
      expect(resolveLocale()).toBe("en-US");
    });

    it('returns "en-US" fallback when navigator is unavailable', () => {
      const origNav = (globalThis as any).navigator;
      (globalThis as any).navigator = undefined;
      expect(resolveLocale()).toBe("en-US");
      (globalThis as any).navigator = origNav;
    });
  });

  // ─── formatUsdc ───────────────────────────────────────────────────────────

  describe("formatUsdc with non-default locales", () => {
    it("formats without throwing for ar-EG", () => {
      setMockLocale("ar-EG");
      const result = formatUsdc(1234.56);
      expect(typeof result).toBe("string");
      expect(result).toContain("USDC");
      expect(result).not.toContain("NaN");
    });

    it("formats without throwing for zh-Hans-CN", () => {
      setMockLocale("zh-Hans-CN");
      const result = formatUsdc(5000);
      expect(typeof result).toBe("string");
      expect(result).toContain("USDC");
      expect(result).not.toContain("NaN");
    });

    it("falls back to en-US formatting for a malformed locale", () => {
      setMockLocale("not-a-valid-locale!");
      const result = formatUsdc(1234.56);
      expect(result).toContain("USDC");
      expect(result).not.toContain("NaN");
    });
  });

  // ─── formatNumber ─────────────────────────────────────────────────────────

  describe("formatNumber with non-default locales", () => {
    it("formats without throwing for ar-EG", () => {
      setMockLocale("ar-EG");
      const result = formatNumber(48500);
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
      expect(result).not.toContain("NaN");
    });

    it("formats without throwing for zh-Hans-CN", () => {
      setMockLocale("zh-Hans-CN");
      const result = formatNumber(1234.5, 2);
      expect(typeof result).toBe("string");
      expect(result).not.toContain("NaN");
    });

    it("falls back to en-US for a malformed locale", () => {
      setMockLocale("not-a-valid-locale!");
      const result = formatNumber(48500);
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
      expect(result).not.toContain("NaN");
    });
  });

  // ─── formatLocalDate ──────────────────────────────────────────────────────

  describe("formatLocalDate with non-default locales", () => {
    it("formats without throwing for ar-EG", () => {
      setMockLocale("ar-EG");
      const result = formatLocalDate("2025-06-15");
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
      expect(result).not.toBe("Not set");
      expect(result).not.toContain("NaN");
    });

    it("formats without throwing for zh-Hans-CN", () => {
      setMockLocale("zh-Hans-CN");
      const result = formatLocalDate("2025-06-15", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
      expect(result).not.toContain("NaN");
    });

    it("falls back to en-US for a malformed locale", () => {
      setMockLocale("not-a-valid-locale!");
      const result = formatLocalDate("2025-06-15");
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
      expect(result).not.toBe("Not set");
      expect(result).not.toContain("NaN");
    });
  });

  // ─── Formatter Constructor Fallback ──────────────────────────────────────

  describe("formatter constructor fallback", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("createNumberFormat catches and falls back when Intl.NumberFormat throws on the primary call", () => {
      setMockLocale("en-US");
      const OrigNumberFormat = Intl.NumberFormat;
      let callCount = 0;
      vi.spyOn(Intl, "NumberFormat").mockImplementation(
        function mockNumberFormat(this: Intl.NumberFormat, ...args: any[]) {
          callCount++;
          if (callCount <= 2) throw new Error("Intl error");
          return new OrigNumberFormat(
            args[0] as string,
            args[1] as Intl.NumberFormatOptions | undefined,
          );
        } as unknown as Intl.NumberFormatConstructor,
      );

      const result = formatUsdc(1234.56);
      expect(result).toContain("USDC");
      expect(result).not.toContain("NaN");
    });

    it("createDateTimeFormat catches and falls back when Intl.DateTimeFormat throws on the primary call", () => {
      setMockLocale("en-US");
      const OrigDateTimeFormat = Intl.DateTimeFormat;
      let callCount = 0;
      vi.spyOn(Intl, "DateTimeFormat").mockImplementation(
        function mockDateTimeFormat(
          this: Intl.DateTimeFormat,
          ...args: any[]
        ) {
          callCount++;
          // resolveLocale only calls Intl.NumberFormat, so only 2 calls to
          // DateTimeFormat here (primary try + fallback catch)
          if (callCount <= 1) throw new Error("Intl error");
          return new OrigDateTimeFormat(
            args[0] as string,
            args[1] as Intl.DateTimeFormatOptions | undefined,
          );
        } as unknown as Intl.DateTimeFormatConstructor,
      );

      const result = formatLocalDate("2025-06-15");
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
      expect(result).not.toContain("NaN");
    });
  });
});
