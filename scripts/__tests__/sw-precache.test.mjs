import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  PRECACHE_END_MARKER,
  PRECACHE_START_MARKER,
  SW_PRECACHE_MAX_GZIP_BYTES,
  buildPrecacheManifest,
  collectPublicFiles,
  isPrecachedPublicFile,
  renderServiceWorker,
} from "../sw-precache.mjs";

const PUBLIC_FILES = [
  "index.html",
  "offline.html",
  "manifest.webmanifest",
  "Icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "unsupported-browser.js",
];

const ROUTE_CHUNKS = ["app-streams", "app-stream-detail", "app-admin"];

function chunk(fileName, name, overrides = {}) {
  return {
    type: "chunk",
    fileName,
    name,
    code: `/* ${name} */`,
    ...overrides,
  };
}

function asset(fileName, overrides = {}) {
  return { type: "asset", fileName, source: "", ...overrides };
}

function fakeBundle() {
  return {
    "index.html": asset("index.html", { source: "<!doctype html>" }),
    "assets/index-Ab12Cd34.js": chunk("assets/index-Ab12Cd34.js", "index", {
      isEntry: true,
      code: "x".repeat(200),
    }),
    "assets/index-Ab12Cd34.css": asset("assets/index-Ab12Cd34.css", {
      source: "body{}",
    }),
    "assets/app-streams-Ba34De56.js": chunk(
      "assets/app-streams-Ba34De56.js",
      "app-streams",
      { isDynamicEntry: true },
    ),
    "assets/app-streams-Ba34De56.css": asset(
      "assets/app-streams-Ba34De56.css",
      { source: ".streams{}" },
    ),
    "assets/app-admin-Cd56Fg78.js": chunk(
      "assets/app-admin-Cd56Fg78.js",
      "app-admin",
    ),
    "assets/vendor-react-Ef78Gh90.js": chunk(
      "assets/vendor-react-Ef78Gh90.js",
      "vendor-react",
    ),
    "assets/unrelated-Ij90Kl12.js": chunk(
      "assets/unrelated-Ij90Kl12.js",
      "unrelated",
    ),
    "assets/index-Ab12Cd34.js.map": asset("assets/index-Ab12Cd34.js.map", {
      source: "{}",
    }),
  };
}

function manifestFor(bundle, options = {}) {
  return buildPrecacheManifest(bundle, {
    routeChunkNames: ROUTE_CHUNKS,
    publicFiles: PUBLIC_FILES,
    ...options,
  });
}

describe("buildPrecacheManifest", () => {
  it("precaches the entry HTML, shell files and icons", () => {
    const { urls } = manifestFor(fakeBundle());

    expect(urls).toContain("/index.html");
    expect(urls).toContain("/offline.html");
    expect(urls).toContain("/manifest.webmanifest");
    expect(urls).toContain("/Icon.svg");
    expect(urls).toContain("/icons/icon-192.png");
    expect(urls).toContain("/icons/icon-512.png");
  });

  it("precaches the entry, route and vendor JS chunks and their CSS", () => {
    const { urls } = manifestFor(fakeBundle());

    expect(urls).toContain("/assets/index-Ab12Cd34.js");
    expect(urls).toContain("/assets/app-streams-Ba34De56.js");
    expect(urls).toContain("/assets/app-admin-Cd56Fg78.js");
    expect(urls).toContain("/assets/vendor-react-Ef78Gh90.js");
    expect(urls).toContain("/assets/app-streams-Ba34De56.css");
    expect(urls).toContain("/assets/index-Ab12Cd34.css");
  });

  it("leaves out chunks that no route needs and all source maps", () => {
    const { urls } = manifestFor(fakeBundle());

    expect(urls).not.toContain("/assets/unrelated-Ij90Kl12.js");
    expect(urls.some((url) => url.endsWith(".map"))).toBe(false);
  });

  it("always precaches the entry document, even without a public/index.html", () => {
    const { urls } = manifestFor(fakeBundle(), {
      publicFiles: PUBLIC_FILES.filter((name) => name !== "index.html"),
    });

    expect(urls).toContain("/index.html");
  });

  it("leaves out non-shell public files such as the legacy browser script", () => {
    const { urls } = manifestFor(fakeBundle());

    expect(urls).not.toContain("/unsupported-browser.js");
  });

  it("skips chunks over the gzip cap and reports them", () => {
    const bundle = {
      "assets/huge-Zz12Aa34.js": chunk("assets/huge-Zz12Aa34.js", "index", {
        isEntry: true,
        // Random bytes do not compress, so the gzip size stays above the cap.
        code: randomBytes(4096).toString("base64"),
      }),
    };
    const { urls, skipped } = manifestFor(bundle, { maxGzipBytes: 64 });

    expect(skipped).toEqual(["assets/huge-Zz12Aa34.js"]);
    expect(urls).not.toContain("/assets/huge-Zz12Aa34.js");
    expect(SW_PRECACHE_MAX_GZIP_BYTES).toBeGreaterThan(64);
  });

  it("returns a stable version for identical input", () => {
    const first = manifestFor(fakeBundle());
    const second = manifestFor(fakeBundle());

    expect(second.version).toBe(first.version);
    expect(second.urls).toEqual(first.urls);
  });

  it("changes the version when a chunk hash changes", () => {
    const bundle = fakeBundle();
    const before = manifestFor(bundle);

    bundle["assets/app-streams-Ba34De56.js"].fileName =
      "assets/app-streams-Ff99Zz00.js";

    expect(manifestFor(bundle).version).not.toBe(before.version);
  });

  it("returns sorted, de-duplicated urls starting with the root shell", () => {
    const { urls } = manifestFor(fakeBundle());

    expect(urls).toEqual([...urls].sort());
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls[0]).toBe("/");
  });

  it("accepts a bundle given as an array of entries", () => {
    const bundle = Object.values(fakeBundle());

    expect(manifestFor(bundle).urls).toEqual(
      manifestFor(fakeBundle()).urls,
    );
  });
});

describe("isPrecachedPublicFile", () => {
  it("accepts the shell, manifest and icons", () => {
    for (const fileName of [
      "index.html",
      "offline.html",
      "manifest.webmanifest",
      "Icon.svg",
      "favicon.ico",
      "icons/icon-512-maskable.png",
    ]) {
      expect(isPrecachedPublicFile(fileName), fileName).toBe(true);
    }
  });

  it("rejects other public files", () => {
    for (const fileName of [
      "unsupported-browser.js",
      "freighter-wallet.jpeg",
      "robots.txt",
    ]) {
      expect(isPrecachedPublicFile(fileName), fileName).toBe(false);
    }
  });
});

describe("collectPublicFiles", () => {
  it("lists files relative to the public dir, including sub-folders", async () => {
    const { join } = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const { dirname } = await import("node:path");
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
    const files = await collectPublicFiles(join(root, "public"));

    expect(files).toContain("sw.js");
    expect(files).toContain("icons/icon-192.png");
  });
});

describe("renderServiceWorker", () => {
  const template = `self.addEventListener('install', () => {});\n${PRECACHE_START_MARKER}\nconst CACHE_VERSION = 'dev';\nconst PRECACHE_URLS = ['/'];\n${PRECACHE_END_MARKER}\nself.addEventListener('fetch', () => {});\n`;

  it("replaces the marker block with the generated values", () => {
    const output = renderServiceWorker(template, {
      version: "abc123def456",
      urls: ["/", "/index.html"],
    });

    expect(output).toContain(`const CACHE_VERSION = "abc123def456";`);
    expect(output).toContain('"/index.html"');
    expect(output).not.toContain("'dev'");
    expect(output.match(/const CACHE_VERSION/g)).toHaveLength(1);
    expect(output).toContain("self.addEventListener('install'");
    expect(output).toContain("self.addEventListener('fetch'");
  });

  it("throws when the template has no markers", () => {
    expect(() =>
      renderServiceWorker("self.addEventListener('install', () => {});", {
        version: "v",
        urls: [],
      }),
    ).toThrow(/missing the .* markers/);
  });
});
