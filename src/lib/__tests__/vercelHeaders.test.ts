import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  EMBED_SECURITY_HEADERS,
  HSTS_HEADER,
  SECURITY_HEADERS,
} from "../securityHeaders";

const vercelConfigPath = resolve(process.cwd(), "vercel.json");

type VercelHeaderEntry = { key: string; value: string };
type VercelHeaderRule = { source: string; headers: VercelHeaderEntry[] };

function readVercelConfig(): { headers?: VercelHeaderRule[] } {
  return JSON.parse(readFileSync(vercelConfigPath, "utf8"));
}

function matchesVercelSource(source: string, path: string): boolean {
  const regexPattern = source.replace(/:([A-Za-z0-9_]+)/g, "[^/]+");
  return new RegExp(`^${regexPattern}$`).test(path);
}

function getEffectiveHeaders(
  rules: VercelHeaderRule[],
  path: string
): Map<string, string> {
  const effective = new Map<string, string>();
  for (const rule of rules) {
    if (matchesVercelSource(rule.source, path)) {
      for (const header of rule.headers) {
        effective.set(header.key.toLowerCase(), header.value);
      }
    }
  }
  return effective;
}

describe("vercel.json security headers", () => {
  it("declares a headers block", () => {
    const config = readVercelConfig();
    expect(Array.isArray(config.headers)).toBe(true);
    expect(config.headers!.length).toBeGreaterThan(0);
  });

  it("applies every SECURITY_HEADERS and HSTS_HEADER entry to non-embed paths", () => {
    const config = readVercelConfig();
    const expected = { ...SECURITY_HEADERS, ...HSTS_HEADER };

    for (const path of ["/", "/app/streams/1"]) {
      const served = getEffectiveHeaders(config.headers!, path);
      for (const [name, value] of Object.entries(expected)) {
        expect(
          served.get(name.toLowerCase()),
          `missing or drifted header on ${path}: ${name}`
        ).toBe(value);
      }
    }
  });

  it("applies EMBED_SECURITY_HEADERS and omits X-Frame-Options on /embed/streams/:streamId", () => {
    const config = readVercelConfig();
    const served = getEffectiveHeaders(config.headers!, "/embed/streams/1");

    for (const [name, value] of Object.entries(EMBED_SECURITY_HEADERS)) {
      expect(
        served.get(name.toLowerCase()),
        `missing or drifted embed header: ${name}`
      ).toBe(value);
    }

    expect(served.has("x-frame-options")).toBe(false);
    expect(served.get("content-security-policy")).not.toMatch(
      /frame-ancestors\s+'none'/
    );
  });
});
