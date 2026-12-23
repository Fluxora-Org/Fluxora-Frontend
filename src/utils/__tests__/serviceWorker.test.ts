import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = path.resolve(__dirname, "../../..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const SERVICE_WORKER_PATH = path.join(PUBLIC_DIR, "sw.js");

function readServiceWorker(): string {
  return fs.readFileSync(SERVICE_WORKER_PATH, "utf-8");
}

function extractPrecacheUrls(source: string): string[] {
  const match = source.match(/const\s+PRECACHE_URLS\s*=\s*\[([\s\S]*?)\];/);
  if (!match) {
    throw new Error("Could not find PRECACHE_URLS in public/sw.js");
  }

  return Array.from(
    match[1].matchAll(/['"]([^'"]+)['"]/g),
    (entry) => entry[1],
  );
}

describe("Service worker shell precache", () => {
  it("keeps the generated block fenced by the build markers", () => {
    const source = readServiceWorker();

    const start = source.indexOf("/* @sw-precache-start */");
    const end = source.indexOf("/* @sw-precache-end */");

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    // The generated block holds exactly one cache version and precache list.
    expect(source.match(/const\s+CACHE_VERSION\s*=/g)).toHaveLength(1);
    expect(source.match(/const\s+PRECACHE_URLS\s*=/g)).toHaveLength(1);
  });

  it("only precaches URLs that exist in a production build", () => {
    const precacheUrls = extractPrecacheUrls(readServiceWorker());

    expect(precacheUrls.length).toBeGreaterThan(0);

    for (const url of precacheUrls) {
      expect(url, "Dev-only /src/ path in PRECACHE_URLS").not.toContain("/src/");

      if (url === "/" || url === "/index.html") continue;

      expect(url.startsWith("/"), `${url} must be an absolute path`).toBe(true);
      const filePath = path.join(PUBLIC_DIR, url.replace(/^\//, ""));
      expect(
        fs.existsSync(filePath),
        `Precached URL ${url} has no matching file under public/`,
      ).toBe(true);
    }
  });

  it("includes the production icon paths used by index.html and the manifest", () => {
    const precacheUrls = extractPrecacheUrls(readServiceWorker());

    expect(precacheUrls).toContain("/Icon.svg");
    expect(precacheUrls).toContain("/icons/icon-192.png");
  });

  it("uses a dev-only cache version because builds replace it", () => {
    const source = readServiceWorker();

    expect(source).toMatch(/const\s+CACHE_VERSION\s*=\s*['"]dev['"]/);
  });

  it("precaches each URL separately so one failure cannot abort install", () => {
    const source = readServiceWorker();
    const installHandler = source.slice(
      source.indexOf("self.addEventListener(\"install\""),
      source.indexOf("self.addEventListener(\"activate\""),
    );

    expect(installHandler).toMatch(/cache\.add\(url\)/);
    expect(installHandler).not.toMatch(/cache\.addAll\(/);
  });

  it("only caches successful same-origin navigations as the offline shell", () => {
    const source = readServiceWorker();
    const navigateHandler = source.slice(
      source.indexOf('if (req.mode === "navigate")'),
    );

    expect(navigateHandler).toMatch(
      /if\s*\(\s*res\.ok\s*&&\s*res\.type\s*===\s*["']basic["']\s*\)\s*\{[\s\S]*?cache\.put\(\s*["']\/index\.html["']/,
    );
  });
});
