import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  LICENSE_ALLOWLIST,
  SEVERITY_ORDER,
  assertValidBaselineEntry,
  isBaselineExpired,
  licenseCandidates,
  licenseIsAllowed,
  meetsOrExceeds,
  severityRank,
} from "../supply-chain-policy.mjs";

// ---------------------------------------------------------------------------
// Helpers for the package.json duplicate-key guard
// ---------------------------------------------------------------------------

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_PATH = join(__dirname, "..", "..", "package.json");

/**
 * Parse a JSON object's keys using a regex-based scanner that records every
 * key occurrence in order. Returns the list of duplicate keys found within a
 * named top-level section (e.g. "dependencies", "devDependencies").
 *
 * This deliberately does NOT use JSON.parse so that the raw text — including
 * any duplicate keys that JSON.parse would silently drop — is inspected.
 */
function findDuplicateKeysInSection(jsonText, sectionName) {
  // Locate the section object by scanning for `"sectionName": {`
  const sectionRe = new RegExp(`"${sectionName}"\\s*:\\s*\\{`, "g");
  const sectionMatch = sectionRe.exec(jsonText);
  if (!sectionMatch) return [];

  // Walk forward character-by-character to extract the section's raw content.
  let depth = 0;
  let start = -1;
  let end = -1;
  for (let i = sectionMatch.index; i < jsonText.length; i++) {
    if (jsonText[i] === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (jsonText[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (start === -1 || end === -1) return [];

  const sectionText = jsonText.slice(start, end + 1);

  // Extract every key from the section. Keys are quoted strings immediately
  // followed by optional whitespace and a colon. We only want top-level keys
  // (depth 1 relative to the section), so we track nesting while scanning.
  const keys = [];
  let d = 0;
  const keyRe = /"((?:[^"\\]|\\.)*)"\s*:/g;
  let m;
  while ((m = keyRe.exec(sectionText)) !== null) {
    // Count nesting from the start of sectionText up to this match position.
    const before = sectionText.slice(0, m.index);
    d = 0;
    for (const ch of before) {
      if (ch === "{") d++;
      else if (ch === "}") d--;
    }
    // Only collect keys directly inside the section object (depth === 1).
    if (d === 1) keys.push(m[1]);
  }

  const seen = new Set();
  const duplicates = new Set();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return [...duplicates];
}

describe("severityRank / meetsOrExceeds", () => {
  it("ranks severities in the documented order", () => {
    expect(severityRank("info")).toBe(0);
    expect(severityRank("low")).toBe(1);
    expect(severityRank("moderate")).toBe(2);
    expect(severityRank("high")).toBe(3);
    expect(severityRank("critical")).toBe(4);
  });

  it("ranks an unrecognised severity above critical (fail closed)", () => {
    expect(severityRank("unknown-severity")).toBeGreaterThan(
      severityRank("critical"),
    );
  });

  it.each([
    ["high", "high", true],
    ["critical", "high", true],
    ["moderate", "high", false],
    ["low", "moderate", false],
  ])("meetsOrExceeds(%s, %s) -> %s", (severity, threshold, expected) => {
    expect(meetsOrExceeds(severity, threshold)).toBe(expected);
  });

  it("treats an unrecognised severity as meeting any real threshold", () => {
    expect(meetsOrExceeds("mystery", "critical")).toBe(true);
  });
});

describe("assertValidBaselineEntry", () => {
  it("accepts a well-formed entry", () => {
    expect(() =>
      assertValidBaselineEntry("pkg", {
        severity: "high",
        reason: "tracked",
        reviewBy: "2026-12-01",
      }),
    ).not.toThrow();
  });

  it("throws when the entry is not an object", () => {
    expect(() => assertValidBaselineEntry("pkg", null)).toThrow(
      /must be an object/,
    );
    expect(() => assertValidBaselineEntry("pkg", "high")).toThrow(
      /must be an object/,
    );
  });

  it("throws when reason is missing", () => {
    expect(() =>
      assertValidBaselineEntry("pkg", { reviewBy: "2026-12-01" }),
    ).toThrow(/"reason"/);
  });

  it("throws when reviewBy is missing or unparsable", () => {
    expect(() => assertValidBaselineEntry("pkg", { reason: "x" })).toThrow(
      /"reviewBy"/,
    );
    expect(() =>
      assertValidBaselineEntry("pkg", { reason: "x", reviewBy: "not-a-date" }),
    ).toThrow(/"reviewBy"/);
  });
});

describe("isBaselineExpired", () => {
  it("is false when reviewBy is in the future", () => {
    const entry = { reviewBy: "2099-01-01" };
    expect(isBaselineExpired(entry, new Date("2026-01-01"))).toBe(false);
  });

  it("is true when reviewBy is in the past", () => {
    const entry = { reviewBy: "2020-01-01" };
    expect(isBaselineExpired(entry, new Date("2026-01-01"))).toBe(true);
  });

  it("treats the exact reviewBy instant as expired (boundary)", () => {
    const entry = { reviewBy: "2026-01-01T00:00:00.000Z" };
    expect(isBaselineExpired(entry, new Date("2026-01-01T00:00:00.000Z"))).toBe(
      false,
    );
    expect(isBaselineExpired(entry, new Date("2026-01-01T00:00:00.001Z"))).toBe(
      true,
    );
  });
});

describe("licenseCandidates", () => {
  it("returns an empty list for a missing license", () => {
    expect(licenseCandidates(null)).toEqual([]);
    expect(licenseCandidates(undefined)).toEqual([]);
    expect(licenseCandidates("")).toEqual([]);
  });

  it("returns a single candidate for a plain SPDX id", () => {
    expect(licenseCandidates("MIT")).toEqual(["MIT"]);
  });

  it("splits an OR expression, stripping parens", () => {
    expect(licenseCandidates("(MIT OR Apache-2.0)")).toEqual([
      "MIT",
      "Apache-2.0",
    ]);
  });

  it("splits an AND expression", () => {
    expect(licenseCandidates("MIT AND ISC")).toEqual(["MIT", "ISC"]);
  });
});

describe("licenseIsAllowed", () => {
  it("allows every license actually present in the current production tree", () => {
    for (const license of ["MIT", "ISC", "Apache-2.0", "BSD-3-Clause"]) {
      expect(licenseIsAllowed(license, LICENSE_ALLOWLIST)).toBe(true);
    }
  });

  it("rejects a copyleft license", () => {
    expect(licenseIsAllowed("GPL-3.0", LICENSE_ALLOWLIST)).toBe(false);
  });

  it("rejects a missing license (fail closed)", () => {
    expect(licenseIsAllowed(null, LICENSE_ALLOWLIST)).toBe(false);
    expect(licenseIsAllowed(undefined, LICENSE_ALLOWLIST)).toBe(false);
  });

  it("allows a compound expression if any candidate is on the allowlist", () => {
    expect(licenseIsAllowed("(GPL-3.0 OR MIT)", LICENSE_ALLOWLIST)).toBe(true);
  });

  it("rejects a compound expression when no candidate is allowed", () => {
    expect(licenseIsAllowed("(GPL-3.0 OR AGPL-3.0)", LICENSE_ALLOWLIST)).toBe(
      false,
    );
  });
});

describe("SEVERITY_ORDER", () => {
  it("is exported as documented, low to high", () => {
    expect(SEVERITY_ORDER).toEqual([
      "info",
      "low",
      "moderate",
      "high",
      "critical",
    ]);
  });
});

describe("package.json duplicate-key guard", () => {
  const pkgText = readFileSync(PKG_PATH, "utf8");

  it("has no duplicate keys in dependencies", () => {
    const dups = findDuplicateKeysInSection(pkgText, "dependencies");
    expect(dups).toEqual([]);
  });

  it("has no duplicate keys in devDependencies", () => {
    const dups = findDuplicateKeysInSection(pkgText, "devDependencies");
    expect(dups).toEqual([]);
  });

  it("@testing-library/dom is not in production dependencies", () => {
    const parsed = JSON.parse(pkgText);
    expect(parsed.dependencies).not.toHaveProperty("@testing-library/dom");
  });

  it("@testing-library/dom is in devDependencies", () => {
    const parsed = JSON.parse(pkgText);
    expect(parsed.devDependencies).toHaveProperty("@testing-library/dom");
  });

  it("react-helmet-async appears exactly once in dependencies", () => {
    // JSON.parse silently deduplicates, so count raw occurrences in the
    // dependencies section text to catch any regression.
    const sectionRe = /"dependencies"\s*:\s*\{/g;
    const match = sectionRe.exec(pkgText);
    if (!match) throw new Error("dependencies section not found");
    // Find where the section closes.
    let depth = 0;
    let start = -1;
    let end = -1;
    for (let i = match.index; i < pkgText.length; i++) {
      if (pkgText[i] === "{") {
        if (depth === 0) start = i;
        depth++;
      } else if (pkgText[i] === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const section = pkgText.slice(start, end + 1);
    const occurrences = (section.match(/"react-helmet-async"/g) ?? []).length;
    expect(occurrences).toBe(1);
  });

  it("findDuplicateKeysInSection detects injected duplicates (self-test)", () => {
    const fake = JSON.stringify({
      dependencies: { a: "1", b: "2" },
      devDependencies: {},
    });
    // Manually inject a duplicate key into the string.
    const withDup = fake.replace(
      '"dependencies":{"a":"1","b":"2"}',
      '"dependencies":{"a":"1","b":"2","a":"3"}',
    );
    expect(findDuplicateKeysInSection(withDup, "dependencies")).toEqual(["a"]);
  });
});