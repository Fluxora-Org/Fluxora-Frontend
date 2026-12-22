import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = path.resolve(__dirname, "../../..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const SERVICE_WORKER_PATH = path.join(PUBLIC_DIR, "sw.js");

function readServiceWorker(): string {
  return fs.readFileSync(SERVICE_WORKER_PATH, "utf-8");
}

function extractShellUrls(source: string): string[] {
  const match = source.match(/const\s+SHELL_URLS\s*=\s*\[([\s\S]*?)\];/);
  if (!match) {
    throw new Error("Could not find SHELL_URLS in public/sw.js");
  }

  return Array.from(
    match[1].matchAll(/['"]([^'"]+)['"]/g),
    (entry) => entry[1],
  );
}

describe("Service worker shell precache", () => {
  it("only precaches URLs that exist in a production build", () => {
    const shellUrls = extractShellUrls(readServiceWorker());

    expect(shellUrls.length).toBeGreaterThan(0);

    for (const url of shellUrls) {
      expect(url, "Dev-only /src/ path in SHELL_URLS").not.toContain("/src/");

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
    const shellUrls = extractShellUrls(readServiceWorker());

    expect(shellUrls).toContain("/Icon.svg");
    expect(shellUrls).toContain("/icons/icon-192.png");
  });

  it("bumps the cache version past the broken v1 shell", () => {
    const source = readServiceWorker();

    expect(source).toMatch(/const\s+CACHE_VERSION\s*=\s*['"]v2['"]/);
  });

  it("only caches successful same-origin navigations as the offline shell", () => {
    const source = readServiceWorker();
    const navigateHandler = source.slice(
      source.indexOf("if (req.mode === 'navigate')"),
    );

    expect(navigateHandler).toMatch(
      /if\s*\(\s*res\.ok\s*&&\s*res\.type\s*===\s*['"]basic['"]\s*\)\s*\{[\s\S]*?cache\.put\(\s*['"]\/index\.html['"]/,
    );
  });
});
