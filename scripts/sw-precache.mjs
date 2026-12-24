/**
 * sw-precache.mjs
 *
 * Generates `dist/sw.js` from the Rollup bundle (#2329).
 *
 * The service worker used to keep a hand-maintained `SHELL_URLS` list and a
 * manual `CACHE_VERSION`, so the cache name only changed when someone
 * remembered to bump it, and route chunks were cached only after the user had
 * visited them online. This module replaces both with values derived from the
 * build:
 *
 *  - `buildPrecacheManifest(bundle, options)` is a pure function. It returns
 *    the precache URL list (entry HTML, shell files, entry/route JS and CSS
 *    chunks) and a cache version hashed from that list. Chunks over the gzip
 *    cap are skipped so the install does not fail on slow connections.
 *  - `renderServiceWorker(template, manifest)` writes the list and version
 *    into the block between the `@sw-precache` markers in `public/sw.js`.
 *  - `swPrecachePlugin()` is the Vite plugin that runs the two steps in
 *    `generateBundle` / `closeBundle`. It only applies to `vite build`.
 *
 * In `vite dev` the plugin is inactive, so the static `public/sw.js` keeps
 * serving its small built-in list (the worker is not registered in dev
 * anyway).
 *
 * Usage in `vite.config.ts`:
 *   swPrecachePlugin({ routeChunkNames: Object.values(ROUTE_PAGE_CHUNKS) })
 */

import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, posix, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";

/** Gzip cap per precached file. Larger assets stay runtime-cached only. */
export const SW_PRECACHE_MAX_GZIP_BYTES = 250 * 1024;

/** Markers that fence the generated block inside the SW template. */
export const PRECACHE_START_MARKER = "/* @sw-precache-start */";
export const PRECACHE_END_MARKER = "/* @sw-precache-end */";

/** Template in `public/` (also the dev fallback) and the emitted file name. */
export const SW_TEMPLATE_PATH = "public/sw.js";
export const SW_OUTPUT_FILE = "sw.js";

/**
 * `public/` files that belong in the shell: the entry document, the offline
 * fallback, the manifest and the icons referenced by it.
 */
const PRECACHE_PUBLIC_PATTERNS = [
  /^index\.html$/,
  /^offline\.html$/,
  /^manifest\.webmanifest$/,
  /^Icon(-\d+)?\.(svg|png)$/,
  /^favicon(-\d+)?\.(svg|png|ico)$/,
  /^icons\/[^/]+\.(png|svg|webp)$/,
];

/** The app shell root, served as `/index.html`. */
export const ROOT_URL = "/";

/** The entry document emitted by Vite. */
export const ENTRY_HTML_URL = "/index.html";

/** File name and gzip size helpers ---------------------------------------- */

function toBuffer(source) {
  if (source == null) return Buffer.alloc(0);
  if (Buffer.isBuffer(source)) return source;
  if (source instanceof Uint8Array) return Buffer.from(source);
  return Buffer.from(String(source));
}

function gzipSize(source) {
  return gzipSync(toBuffer(source)).length;
}

function extension(fileName) {
  const match = fileName.match(/\.[^.]+$/);
  return match ? match[0].toLowerCase() : "";
}

/**
 * Returns the bundle entries as an array. Rollup hands us a map keyed by
 * output file name; tests may pass an array of the same objects.
 */
function bundleEntries(bundle) {
  if (!bundle) return [];
  if (Array.isArray(bundle)) return bundle;
  return Object.entries(bundle).map(([fileName, entry]) => ({
    ...entry,
    fileName: entry?.fileName ?? fileName,
  }));
}

function isStyleAsset(entry) {
  return entry.type === "asset" && extension(entry.fileName) === ".css";
}

function isScriptChunk(entry) {
  return entry.type === "chunk" && extension(entry.fileName) === ".js";
}

/**
 * Vendor chunks are imported by the entry and by every route chunk, so they
 * must be precached for an unvisited route to boot offline.
 */
function isVendorChunk(entry, vendorPrefix) {
  return Boolean(entry.name && entry.name.startsWith(vendorPrefix));
}

/**
 * A chunk belongs in the precache when the browser needs it to render the
 * shell or one of the named routes without a network round-trip.
 */
function isPrecachedChunk(entry, routeChunkNames, vendorPrefix) {
  if (!isScriptChunk(entry)) return false;
  if (entry.isEntry || entry.isDynamicEntry) return true;
  if (entry.name && routeChunkNames.has(entry.name)) return true;
  return isVendorChunk(entry, vendorPrefix);
}

function publicFileUrl(fileName) {
  const normalized = fileName.split(sep).join("/");
  return `/${normalized}`;
}

/** True for shell files in `public/` that the manifest should precache. */
export function isPrecachedPublicFile(fileName) {
  const normalized = fileName.split(sep).join("/");
  return PRECACHE_PUBLIC_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * Builds the precache list and cache version from a Rollup bundle.
 *
 * @param {Record<string, object> | object[]} bundle Rollup `generateBundle` bundle.
 * @param {object} [options]
 * @param {string[]} [options.routeChunkNames] Named route chunks (`ROUTE_PAGE_CHUNKS`).
 * @param {string[]} [options.publicFiles] File names inside `public/`.
 * @param {number} [options.maxGzipBytes] Per-file gzip cap.
 * @returns {{ urls: string[], version: string, skipped: string[] }}
 */
export function buildPrecacheManifest(bundle, options = {}) {
  const {
    routeChunkNames = [],
    publicFiles = [],
    maxGzipBytes = SW_PRECACHE_MAX_GZIP_BYTES,
  } = options;

  const routeNames = new Set(routeChunkNames);
  const entries = bundleEntries(bundle);

  // `/index.html` is always precached: Vite emits it from the project root and
  // the navigation fallback matches it by that path.
  const shellUrls = [
    ROOT_URL,
    ENTRY_HTML_URL,
    ...publicFiles
      .filter((fileName) => isPrecachedPublicFile(fileName))
      .map(publicFileUrl),
  ];

  const assetUrls = [];
  const skipped = [];

  for (const entry of entries) {
    if (!entry.fileName || entry.fileName.endsWith(".map")) continue;

    const include =
      isStyleAsset(entry) ||
      isPrecachedChunk(entry, routeNames, "vendor");
    if (!include) continue;

    const size = gzipSize(entry.code ?? entry.source);
    if (size > maxGzipBytes) {
      skipped.push(entry.fileName);
      continue;
    }

    assetUrls.push(`/${entry.fileName}`);
  }

  // Sorting keeps the version stable for identical input and puts "/" first.
  const urls = [...new Set([...shellUrls, ...assetUrls])].sort();

  const version = createHash("sha256")
    .update(urls.join("\n"))
    .digest("hex")
    .slice(0, 12);

  return { urls, version, skipped };
}

/**
 * Replaces the block between the `@sw-precache` markers with the generated
 * cache version and precache list.
 *
 * @param {string} template Contents of `public/sw.js`.
 * @param {{ urls: string[], version: string }} manifest
 * @returns {string}
 */
export function renderServiceWorker(template, manifest) {
  const start = template.indexOf(PRECACHE_START_MARKER);
  const end = template.indexOf(PRECACHE_END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(
      `Service worker template is missing the ${PRECACHE_START_MARKER} / ${PRECACHE_END_MARKER} markers`,
    );
  }

  const block = [
    PRECACHE_START_MARKER,
    `const CACHE_VERSION = ${JSON.stringify(manifest.version)};`,
    `const PRECACHE_URLS = ${JSON.stringify(manifest.urls, null, 2)};`,
    PRECACHE_END_MARKER,
  ].join("\n");

  return (
    template.slice(0, start) +
    block +
    template.slice(end + PRECACHE_END_MARKER.length)
  );
}

/** Reads every file name inside `public/`, relative to the public dir. */
export async function collectPublicFiles(publicDir) {
  const entries = await readdir(publicDir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = join(publicDir, entry.name);
      if (entry.isDirectory()) {
        const nested = await collectPublicFiles(fullPath);
        return nested.map((name) => posix.join(entry.name, name));
      }
      if (!entry.isFile()) return [];
      return [entry.name];
    }),
  );
  return files.flat();
}

/**
 * Vite plugin: writes `dist/sw.js` with a build-derived precache list and
 * cache version. Inactive outside `vite build`.
 *
 * @param {object} [options]
 * @param {string[]} [options.routeChunkNames]
 * @param {string} [options.templatePath] Relative to the project root.
 * @param {number} [options.maxGzipBytes]
 */
export function swPrecachePlugin(options = {}) {
  const {
    routeChunkNames = [],
    templatePath = SW_TEMPLATE_PATH,
    maxGzipBytes = SW_PRECACHE_MAX_GZIP_BYTES,
  } = options;

  let root = process.cwd();
  let outDir = "dist";
  let publicDir = "public";
  let pending = null;

  const absolute = (path) => resolve(root, path);

  return {
    name: "fluxora-sw-precache",
    apply: "build",

    configResolved(config) {
      root = config.root;
      outDir = config.build.outDir;
      publicDir = config.publicDir || join(root, "public");
    },

    async generateBundle(_outputOptions, bundle) {
      if (!publicDir) return;

      const template = await readFile(absolute(templatePath), "utf-8");
      const publicFiles = await collectPublicFiles(publicDir);
      const manifest = buildPrecacheManifest(bundle, {
        routeChunkNames,
        publicFiles,
        maxGzipBytes,
      });

      pending = {
        source: renderServiceWorker(template, manifest),
        manifest,
      };
    },

    async closeBundle() {
      // Runs after Vite has copied `public/`, so the generated worker replaces
      // the dev fallback at `dist/sw.js`.
      if (!pending) return;
      const target = join(absolute(outDir), SW_OUTPUT_FILE);
      await writeFile(target, pending.source, "utf-8");
      const { urls, version, skipped } = pending.manifest;
      this.info?.(
        `[sw-precache] dist/${SW_OUTPUT_FILE}: ${urls.length} URLs, version ${version}` +
          (skipped.length > 0 ? `, skipped ${skipped.length} oversize file(s)` : ""),
      );
      pending = null;
    },
  };
}

