/**
 * bundle-size-report.mjs
 *
 * Scans the Vite/Rollup output in dist/assets, prints a formatted table of
 * every chunk and asset, and optionally fails the process when any JS chunk
 * exceeds CHUNK_SIZE_WARNING_LIMIT_KB (the same threshold set in vite.config.ts).
 *
 * Usage:
 *   node scripts/bundle-size-report.mjs            # report only
 *   node scripts/bundle-size-report.mjs --fail     # exit 1 if any chunk over limit
 *   node scripts/bundle-size-report.mjs --fail --allow vendor-react  # skip that chunk
 *
 * Flags:
 *   --fail              Exit with code 1 when any JS chunk exceeds the limit.
 *   --allow <name>      Temporarily exempt the named chunk (repeatable).
 *                       Use sparingly; add a rationale comment in CI config.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname } from "node:path";

// ---------------------------------------------------------------------------
// Threshold — must stay in sync with vite.config.ts `chunkSizeWarningLimit`.
// ---------------------------------------------------------------------------
export const CHUNK_SIZE_WARNING_LIMIT_KB = 650;
const CHUNK_SIZE_WARNING_LIMIT_BYTES = CHUNK_SIZE_WARNING_LIMIT_KB * 1024;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DIST_DIR = "dist";
const ASSET_DIR = join(DIST_DIR, "assets");

// ---------------------------------------------------------------------------
// Parse CLI flags
// ---------------------------------------------------------------------------
export function parseArgs(argv) {
  const failOnOversize = argv.includes("--fail");

  /** Set of chunk base-names to exempt from the hard limit. */
  const allowedChunks = new Set();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--allow" && argv[i + 1]) {
      allowedChunks.add(argv[++i]);
    }
  }

  return { failOnOversize, allowedChunks };
}

// Budget thresholds (gzip bytes). Adjust as the app grows.
// shortcut: env is read at main() time, so tests must pass BUDGET explicitly to evaluateBudgets.
function readBudget() {
  return {
    /** Largest single JS chunk (gzip). */
    maxChunkGzip: parseInt(process.env.BUNDLE_MAX_CHUNK_GZIP ?? String(250 * 1024), 10),
    /** Total JS across all chunks (gzip). */
    maxTotalJsGzip: parseInt(process.env.BUNDLE_MAX_TOTAL_JS_GZIP ?? String(500 * 1024), 10),
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} kB`;
}

/** Returns true for JS chunks (the files Rollup size-warns about). */
function isJsChunk(filename) {
  return filename.endsWith(".js");
}

/**
 * Returns the logical chunk name from a hashed filename, e.g.
 *   "assets/vendor-react-BxYz1234.js" → "vendor-react"
 * Falls back to the full basename when the pattern doesn't match.
 */
export function chunkName(filePath) {
  const base = filePath.split("/").pop() ?? filePath;
  // Match chunk-name-hash.js where hash can contain alphanum, underscore, dash
  // Use greedy match for the name part to handle names with dashes (e.g., app-stream-detail)
  const match = base.match(/^(.+)-[A-Za-z0-9_-]{8,}\.(js|css|mjs)$/);
  return match ? match[1] : base.replace(/\.[^.]+$/, "");
}

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) return collectFiles(fullPath);
      if (!entry.isFile()) return [];
      return [fullPath];
    }),
  );
  return files.flat();
}

export function evaluateBudgets(rows, routeBudgets, budget) {
  const oversized = rows.filter((r) => r.overLimit && !r.allowed);

  const jsRows = rows.filter((r) => r.isJs ?? r.file.endsWith(".js"));
  const totalJsGzip = jsRows.reduce((s, r) => s + r.gzip, 0);
  const maxChunkGzip = jsRows.reduce((max, r) => Math.max(max, r.gzip), 0);

  const routeRows = Object.entries(routeBudgets).map(([name, routeBudget]) => {
    const matches = rows.filter((r) => (r.isJs ?? r.file.endsWith(".js")) && r.name === name);
    const raw = matches.reduce((s, r) => s + r.raw, 0);
    const gzip = matches.reduce((s, r) => s + r.gzip, 0);
    const overBudget = gzip > routeBudget;
    return { name, raw, gzip, budget: routeBudget, overBudget, present: matches.length > 0 };
  });

  const missingRouteChunks = routeRows.filter((r) => !r.present).map((r) => r.name);
  const overBudgetRoutes = routeRows.filter((r) => r.present && r.overBudget).map((r) => r.name);

  const violations = [];
  if (maxChunkGzip > budget.maxChunkGzip) {
    violations.push(
      `Largest JS chunk: ${formatKb(maxChunkGzip)} exceeds budget of ${formatKb(budget.maxChunkGzip)}`,
    );
  }
  if (totalJsGzip > budget.maxTotalJsGzip) {
    violations.push(
      `Total JS (gzip): ${formatKb(totalJsGzip)} exceeds budget of ${formatKb(budget.maxTotalJsGzip)}`,
    );
  }

  return {
    oversized,
    routeRows,
    missingRouteChunks,
    overBudgetRoutes,
    totalJsGzip,
    maxChunkGzip,
    violations,
  };
}

async function main() {
  const { failOnOversize, allowedChunks } = parseArgs(process.argv.slice(2));
  const BUDGET = readBudget();

  // Load per-route budgets
  const ROUTE_BUDGETS_JSON = await readFile(join(__dirname, "route-budgets.json"), "utf-8");
  const ROUTE_BUDGETS = JSON.parse(ROUTE_BUDGETS_JSON);

  // ---------------------------------------------------------------------------
  // Collect and analyse assets
  // ---------------------------------------------------------------------------
  const files = await collectFiles(ASSET_DIR);
  const rows = [];

  for (const file of files) {
    const info = await stat(file);
    const source = await readFile(file);
    const relPath = relative(DIST_DIR, file).replaceAll("\\", "/");
    const name = chunkName(relPath);
    const overLimit =
      isJsChunk(relPath) &&
      info.size > CHUNK_SIZE_WARNING_LIMIT_BYTES &&
      !allowedChunks.has(name);

    rows.push({
      file: relPath,
      name,
      raw: info.size,
      gzip: gzipSync(source).length,
      isJs: isJsChunk(relPath),
      overLimit,
      allowed: isJsChunk(relPath) && allowedChunks.has(name),
    });
  }

  rows.sort((a, b) => b.raw - a.raw);

  const totals = rows.reduce(
    (sum, row) => ({ raw: sum.raw + row.raw, gzip: sum.gzip + row.gzip }),
    { raw: 0, gzip: 0 },
  );

  const {
    oversized,
    routeRows,
    missingRouteChunks,
    overBudgetRoutes,
    totalJsGzip,
    maxChunkGzip,
    violations,
  } = evaluateBudgets(rows, ROUTE_BUDGETS, BUDGET);

  // ---------------------------------------------------------------------------
  // Print report
  // ---------------------------------------------------------------------------
  console.log("Bundle size report");
  console.log("==================");
  console.log(`Assets: ${rows.length}`);
  console.log(`Total raw:  ${formatKb(totals.raw)}`);
  console.log(`Total gzip: ${formatKb(totals.gzip)}`);
  console.log(`Chunk limit: ${CHUNK_SIZE_WARNING_LIMIT_KB} kB`);
  if (allowedChunks.size > 0) {
    console.log(`Allowed (exempt): ${[...allowedChunks].join(", ")}`);
  }
  console.log("");

  // Table header
  console.log("| Asset | Raw | Gzip | Status |");
  console.log("| --- | ---: | ---: | :---: |");

  for (const row of rows) {
    let status = "";
    if (row.isJs) {
      if (row.allowed) {
        status = "⚠ allowed";
      } else if (row.overLimit) {
        status = "✗ OVER LIMIT";
      } else {
        status = "✓ OK";
      }
    }
    console.log(`| ${row.file} | ${formatKb(row.raw)} | ${formatKb(row.gzip)} | ${status} |`);
  }

  // ---------------------------------------------------------------------------
  // Fail-fast when --fail is set and oversized chunks exist
  // ---------------------------------------------------------------------------
  if (failOnOversize && oversized.length > 0) {
    console.log("");
    console.error(`\nERROR: ${oversized.length} chunk(s) exceed the ${CHUNK_SIZE_WARNING_LIMIT_KB} kB limit:\n`);
    for (const row of oversized) {
      console.error(
        `  • ${row.name}  →  ${formatKb(row.raw)} (limit ${CHUNK_SIZE_WARNING_LIMIT_KB} kB, over by ${formatKb(row.raw - CHUNK_SIZE_WARNING_LIMIT_BYTES)})`,
      );
    }
    console.error(
      "\nReduce the chunk size or, as a temporary measure, pass --allow <chunkName> with a rationale comment.",
    );
    process.exit(1);
  }


  // ---------------------------------------------------------------------------
  // Route-level chunk reporting with per-route budgets
  // ---------------------------------------------------------------------------
  console.log("");
  console.log("Route chunk sizes (with per-route budgets)");
  console.log("=========================================");
  console.log("| Chunk | Raw | Gzip | Budget | Status |");
  console.log("| --- | ---: | ---: | ---: | :---: |");
  for (const row of routeRows) {
    if (!row.present) {
      console.log(`| ${row.name} | — | — | ${formatKb(row.budget ?? 0)} | ✗ MISSING |`);
    } else {
      const status = row.overBudget ? "✗ OVER BUDGET" : "✓ OK";
      console.log(`| ${row.name} | ${formatKb(row.raw)} | ${formatKb(row.gzip)} | ${formatKb(row.budget ?? 0)} | ${status} |`);
    }
  }

  if (failOnOversize && missingRouteChunks.length > 0) {
    console.error(
      `\nERROR: missing route chunk(s) (code-splitting regression): ${missingRouteChunks.join(", ")}`,
    );
    process.exit(1);
  }

  if (failOnOversize && overBudgetRoutes.length > 0) {
    console.error(
      `\nERROR: ${overBudgetRoutes.length} route chunk(s) exceed their per-route budget:\n`,
    );
    for (const row of routeRows) {
      if (row.overBudget) {
        console.error(
          `  • ${row.name}  →  ${formatKb(row.gzip)} (budget ${formatKb(row.budget)}, over by ${formatKb(row.gzip - row.budget)})`,
        );
      }
    }
    console.error(
      "\nReduce the route chunk size or adjust the budget in scripts/route-budgets.json with a rationale comment.",
    );
    process.exit(1);
  }

  // Heaviest routes summary
  console.log("");
  console.log("Heaviest routes (by gzip size)");
  console.log("===============================");
  const sortedRoutes = routeRows
    .filter((r) => r.present)
    .sort((a, b) => b.gzip - a.gzip);
  console.log("| Rank | Chunk | Gzip | % of Total JS |");
  console.log("| ---: | --- | ---: | ---: |");
  const totalRouteJsGzip = sortedRoutes.reduce((s, r) => s + r.gzip, 0);
  for (let i = 0; i < sortedRoutes.length; i++) {
    const row = sortedRoutes[i];
    const pct = totalRouteJsGzip > 0 ? ((row.gzip / totalRouteJsGzip) * 100).toFixed(1) : "0.0";
    console.log(`| ${i + 1} | ${row.name} | ${formatKb(row.gzip)} | ${pct}% |`);
  }

  // ── Budget check ──────────────────────────────────────────────────────────────
  console.log("");
  console.log("Budget check");
  console.log("============");

  if (violations.length > 0) {
    console.error("❌ Bundle budget exceeded:");
    for (const v of violations) {
      console.error(`   • ${v}`);
    }
    process.exit(1);
  } else {
    console.log(
      `✅ Within budget — largest chunk: ${formatKb(maxChunkGzip)} / ${formatKb(BUDGET.maxChunkGzip)},` +
      ` total JS: ${formatKb(totalJsGzip)} / ${formatKb(BUDGET.maxTotalJsGzip)}`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
