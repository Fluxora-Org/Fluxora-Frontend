#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const backendUrl = process.argv[2] ?? process.env.FLUXORA_BACKEND_URL;

if (!backendUrl) {
  throw new Error(
    "Usage: node scripts/sync-openapi.mjs <backend-base-url> (or set FLUXORA_BACKEND_URL)",
  );
}

let endpoint;
try {
  const baseUrl = new URL(backendUrl);
  if (!["http:", "https:"].includes(baseUrl.protocol)) {
    throw new Error("URL must use HTTP or HTTPS");
  }
  baseUrl.pathname = `${baseUrl.pathname.replace(/\/+$/, "")}/`;
  baseUrl.search = "";
  baseUrl.hash = "";
  endpoint = new URL("openapi.json", baseUrl);
} catch (error) {
  throw new Error(
    `Invalid backend URL: ${error instanceof Error ? error.message : String(error)}`,
  );
}

const response = await fetch(endpoint, {
  headers: { Accept: "application/json" },
});
if (!response.ok) {
  throw new Error(
    `Backend OpenAPI request failed with HTTP ${response.status}`,
  );
}

let spec;
try {
  spec = await response.json();
} catch {
  throw new Error("Backend returned invalid JSON for /openapi.json");
}

if (
  !spec ||
  typeof spec !== "object" ||
  typeof spec.openapi !== "string" ||
  !spec.paths ||
  typeof spec.paths !== "object"
) {
  throw new Error("Backend response is not a valid OpenAPI document");
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
}

const outputPath = fileURLToPath(
  new URL("../src/lib/api/__contract__/openapi.json", import.meta.url),
);
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(sortKeys(spec), null, 2)}\n`);
console.log(`OpenAPI snapshot written to ${resolve(outputPath)}`);
