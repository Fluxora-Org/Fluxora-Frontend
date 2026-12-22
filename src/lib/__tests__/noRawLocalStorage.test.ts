// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "../../../");
const SCAN_DIRS = ["src/lib", "src/hooks", "src/pages", "src/i18n"];
const RAW_LOCAL_STORAGE = /localStorage\??\.[A-Za-z_$]/;
const IGNORED_PATHS = new Set([
  "src/lib/browserStorage.ts",
  "src/theme/themeBootstrap.ts",
]);

function collectSourceFiles(target: string): string[] {
  if (!fs.existsSync(target)) return [];

  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];

  const files: string[] = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const entryPath = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      files.push(...collectSourceFiles(entryPath));
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec)\.tsx?$/.test(entry.name)
    ) {
      files.push(entryPath);
    }
  }
  return files;
}

const SCANNED_FILES = SCAN_DIRS.flatMap((dir) =>
  collectSourceFiles(path.join(REPO_ROOT, dir)),
)
  .map((file) => ({
    file: path.relative(REPO_ROOT, file).split(path.sep).join("/"),
    contents: fs.readFileSync(file, "utf8"),
  }))
  .filter(({ file }) => !IGNORED_PATHS.has(file));

describe("no raw localStorage access outside the browser storage helper", () => {
  it("finds source files to scan", () => {
    expect(SCANNED_FILES.length).toBeGreaterThan(20);
    expect(SCANNED_FILES.some(({ file }) => file.endsWith(".tsx"))).toBe(true);
  });

  it("routes every non-test localStorage access through browserStorage", () => {
    const violations = SCANNED_FILES.filter(({ contents }) =>
      RAW_LOCAL_STORAGE.test(contents),
    ).map(({ file }) => file);

    expect(violations).toEqual([]);
  });
});
