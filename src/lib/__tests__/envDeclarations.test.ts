// @vitest-environment node
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Every `VITE_` name used under `src/` must appear in `ImportMetaEnv`.
 *
 * The declaration file used to lag behind the code, which forced individual
 * modules to cast `import.meta.env` to `any`. This test walks the real source
 * tree so a new `VITE_` read cannot land without a matching `readonly` member.
 */

const REPO_ROOT = path.resolve(__dirname, "../../../");
const SRC_ROOT = path.join(REPO_ROOT, "src");
const DECLARATION_FILE = "src/vite-env.d.ts";

const DECLARED_NAME = /readonly\s+(VITE_[A-Z0-9_]+)\??\s*:/g;
const USED_NAME = /\bVITE_[A-Z0-9_]+\b/g;

function collectSourceFiles(target: string): string[] {
  if (!fs.existsSync(target)) return [];

  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];

  const files: string[] = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue;

    const entryPath = path.join(target, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(entryPath));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      files.push(entryPath);
    }
  }
  return files;
}

function declaredNames(declaration: string): Set<string> {
  return new Set(
    Array.from(declaration.matchAll(DECLARED_NAME), (match) => match[1]),
  );
}

function undeclaredNames(
  declaration: string,
  scanned: Array<{ file: string; contents: string }>,
): string[] {
  const declared = declaredNames(declaration);
  const missing = new Set<string>();

  for (const { contents } of scanned) {
    for (const name of contents.match(USED_NAME) ?? []) {
      if (!declared.has(name)) missing.add(name);
    }
  }

  return [...missing].sort();
}

const declaration = fs.readFileSync(
  path.join(REPO_ROOT, DECLARATION_FILE),
  "utf8",
);
const scannedFiles = collectSourceFiles(SRC_ROOT)
  .filter(
    (file) =>
      path.relative(REPO_ROOT, file).split(path.sep).join("/") !==
      DECLARATION_FILE,
  )
  .map((file) => ({
    file: path.relative(REPO_ROOT, file).split(path.sep).join("/"),
    contents: fs.readFileSync(file, "utf8"),
  }));

describe("ImportMetaEnv declarations", () => {
  it("scans the real src tree without reading test files", () => {
    expect(scannedFiles.length).toBeGreaterThan(100);
    expect(scannedFiles.every((file) => !file.file.includes("__tests__"))).toBe(
      true,
    );
    expect(scannedFiles.every((file) => !/\.test\.tsx?$/.test(file.file))).toBe(
      true,
    );
    expect(scannedFiles.some((file) => file.file.endsWith(".tsx"))).toBe(true);
  });

  it("declares every VITE_ name read in src", () => {
    expect(undeclaredNames(declaration, scannedFiles)).toEqual([]);
  });

  it("declares the seven variables that used to require casts", () => {
    const declared = declaredNames(declaration);
    for (const name of [
      "VITE_API_TIMEOUT_MS",
      "VITE_BUILD_TARGETS",
      "VITE_E2E",
      "VITE_E2E_FORCE_SHARE_FAILURE",
      "VITE_EMBED_ALLOWED_ORIGINS",
      "VITE_FETCH_JITTER_RATIO",
      "VITE_LOG_LEVEL",
    ]) {
      expect(declared.has(name)).toBe(true);
    }
  });

  it("detects a new VITE_ read that has no declaration", () => {
    const minimal = "interface ImportMetaEnv {\n  readonly VITE_KNOWN?: string;\n}";
    const fakeSource = [
      {
        file: "src/lib/example.ts",
        contents: "const timeout = import.meta.env.VITE_FOO;",
      },
    ];

    expect(undeclaredNames(minimal, fakeSource)).toEqual(["VITE_FOO"]);
  });
});
