import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  CHUNK_SIZE_WARNING_LIMIT_KB,
  chunkName,
  evaluateBudgets,
  parseArgs,
} from "../bundle-size-report.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPT_DIR = join(__dirname, "..");
const REPO_ROOT = join(SCRIPT_DIR, "..");

function jsRow(name, gzip, overrides = {}) {
  return {
    file: `assets/${name}-Bx_9aZ12.js`,
    name,
    raw: gzip * 4,
    gzip,
    isJs: true,
    overLimit: false,
    allowed: false,
    ...overrides,
  };
}

describe("chunkName", () => {
  it("extracts the chunk name from a real hashed Vite route chunk", () => {
    expect(chunkName("assets/app-stream-detail-Bx_9aZ12.js")).toBe(
      "app-stream-detail",
    );
  });

  it("extracts the chunk name from a hashed vendor chunk without a directory", () => {
    expect(chunkName("vendor-react-AbCdEfGh.js")).toBe("vendor-react");
  });

  it("handles hashed css and mjs chunks", () => {
    expect(chunkName("assets/index-CdEf1234.css")).toBe("index");
    expect(chunkName("assets/worker-Ab12Cd34.mjs")).toBe("worker");
  });

  it("falls back to the basename without extension when there is no hash", () => {
    expect(chunkName("assets/vendor-react.js")).toBe("vendor-react");
    expect(chunkName("assets/app.js")).toBe("app");
    expect(chunkName("favicon.ico")).toBe("favicon");
  });
});

describe("parseArgs", () => {
  it("defaults to no fail flag and no allowed chunks", () => {
    const { failOnOversize, allowedChunks } = parseArgs([]);
    expect(failOnOversize).toBe(false);
    expect([...allowedChunks]).toEqual([]);
  });

  it("enables fail mode with --fail", () => {
    expect(parseArgs(["--fail"]).failOnOversize).toBe(true);
  });

  it("collects repeatable --allow chunk names", () => {
    const { allowedChunks } = parseArgs([
      "--fail",
      "--allow",
      "vendor-react",
      "--allow",
      "app-stream-detail",
    ]);
    expect([...allowedChunks]).toEqual(["vendor-react", "app-stream-detail"]);
  });

  it("ignores a dangling --allow without a value", () => {
    const { allowedChunks } = parseArgs(["--allow"]);
    expect([...allowedChunks]).toEqual([]);
  });
});

describe("evaluateBudgets", () => {
  const budget = { maxChunkGzip: 1000, maxTotalJsGzip: 1500 };

  it("flags a route chunk over its gzip budget", () => {
    const rows = [jsRow("app-stream-detail", 200)];
    const result = evaluateBudgets(
      rows,
      { "app-stream-detail": 100 },
      budget,
    );
    expect(result.routeRows).toEqual([
      {
        name: "app-stream-detail",
        raw: 800,
        gzip: 200,
        budget: 100,
        overBudget: true,
        present: true,
      },
    ]);
    expect(result.overBudgetRoutes).toEqual(["app-stream-detail"]);
    expect(result.missingRouteChunks).toEqual([]);
  });

  it("does not flag a route chunk at or under budget", () => {
    const result = evaluateBudgets(
      [jsRow("app-stream-detail", 100)],
      { "app-stream-detail": 100 },
      budget,
    );
    expect(result.routeRows[0].overBudget).toBe(false);
    expect(result.overBudgetRoutes).toEqual([]);
  });

  it("reports missing route chunks", () => {
    const result = evaluateBudgets([], { "app-streams": 100 }, budget);
    expect(result.missingRouteChunks).toEqual(["app-streams"]);
    expect(result.routeRows[0].present).toBe(false);
  });

  it("respects --allow for oversized chunks", () => {
    const rows = [
      jsRow("vendor-react", 200, { overLimit: true }),
      jsRow("vendor-react", 200, { overLimit: true, allowed: true }),
    ];
    const result = evaluateBudgets(rows, {}, budget);
    expect(result.oversized).toHaveLength(1);
    expect(result.oversized[0].allowed).toBe(false);
  });

  it("reports a maxChunkGzip violation", () => {
    const rows = [jsRow("big", 4096)];
    const result = evaluateBudgets(rows, {}, {
      maxChunkGzip: 2048,
      maxTotalJsGzip: 8192,
    });
    expect(result.maxChunkGzip).toBe(4096);
    expect(result.violations).toEqual([
      "Largest JS chunk: 4.00 kB exceeds budget of 2.00 kB",
    ]);
  });

  it("reports a maxTotalJsGzip violation across chunks", () => {
    const rows = [jsRow("a", 800), jsRow("b", 701)];
    const result = evaluateBudgets(rows, {}, budget);
    expect(result.totalJsGzip).toBe(1501);
    expect(result.violations.some((v) => v.startsWith("Total JS (gzip):"))).toBe(
      true,
    );
  });

  it("ignores non-JS assets when computing JS totals", () => {
    const rows = [
      jsRow("app", 500),
      {
        file: "assets/app-Bx_9aZ12.css",
        name: "app",
        raw: 5000,
        gzip: 900,
        isJs: false,
        overLimit: false,
        allowed: false,
      },
    ];
    const result = evaluateBudgets(rows, {}, budget);
    expect(result.totalJsGzip).toBe(500);
    expect(result.maxChunkGzip).toBe(500);
    expect(result.violations).toEqual([]);
  });
});

describe("CHUNK_SIZE_WARNING_LIMIT_KB sync", () => {
  it("matches chunkSizeWarningLimit in vite.config.ts", async () => {
    const viteConfig = await readFile(join(REPO_ROOT, "vite.config.ts"), "utf-8");
    const match = viteConfig.match(
      /const CHUNK_SIZE_WARNING_LIMIT_KB\s*=\s*(\d+)/,
    );
    expect(match).not.toBeNull();
    expect(Number(match[1])).toBe(CHUNK_SIZE_WARNING_LIMIT_KB);
    expect(viteConfig).toContain(
      "chunkSizeWarningLimit: CHUNK_SIZE_WARNING_LIMIT_KB",
    );
  });

  it("route-budgets.json is valid JSON keyed by chunk names", async () => {
    const raw = await readFile(join(SCRIPT_DIR, "route-budgets.json"), "utf-8");
    const budgets = JSON.parse(raw);
    expect(Object.keys(budgets).length).toBeGreaterThan(0);
    for (const value of Object.values(budgets)) {
      expect(typeof value).toBe("number");
      expect(value).toBeGreaterThan(0);
    }
  });
});
