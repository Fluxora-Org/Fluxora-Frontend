/* Fluxora service worker — app-shell, precache and offline fallback.
 *
 * Precache list and cache version (#2329)
 * --------------------------------------
 * The block between the `@sw-precache-start` / `@sw-precache-end` markers is
 * generated at build time by `scripts/sw-precache.mjs` (a Vite plugin). Each
 * production build rewrites `dist/sw.js` with:
 *   - `PRECACHE_URLS`: the entry HTML, the shell files and icons, and the
 *     entry, route and vendor JS/CSS chunks of that build.
 *   - `CACHE_VERSION`: a hash of that list, so a deploy with new asset
 *     hashes always gets a fresh cache name.
 * The values below are the dev fallback: `vite dev` serves this file as it
 * is, and the worker is not registered outside production anyway.
 *
 * Strategy
 * --------
 * - Install: precache `PRECACHE_URLS` one by one, so a single slow or
 *   missing asset cannot fail the whole install.
 * - Navigations: network-first, fall back to cached /index.html when the
 *   network fails, then to /offline.html if we have no shell cached.
 * - Hashed /assets/ requests: cache-first (safe because Vite fingerprints
 *   them; a new build changes the URL, so stale copies are never served
 *   for new code).
 * - Everything else (API, Soroban RPC, cross-origin): pass straight
 *   through. No interception.
 *
 * Update flow
 * -----------
 * - A new build bumps CACHE_VERSION, which gives it a new cache name. On
 *   `activate` we delete any cache not in the current set, so old shells
 *   never linger. The client is prompted to reload via the `waiting ->
 *   SKIP_WAITING` message handshake in registerServiceWorker.
 */

/* @sw-precache-start */
const CACHE_VERSION = "dev";
const PRECACHE_URLS = [
  "/",
  "/index.html",
  "/offline.html",
  "/manifest.webmanifest",
  "/Icon.svg",
  "/icons/icon-192.png",
];
/* @sw-precache-end */

const SHELL_CACHE = `fluxora-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `fluxora-runtime-${CACHE_VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // Precache each URL on its own so one failed asset (offline flake, slow
      // CDN) does not abort the whole install.
      Promise.all(
        PRECACHE_URLS.map((url) => cache.add(url).catch(() => undefined)),
      ),
    ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  // Allow the page to activate a waiting worker on the user's "Reload" tap.
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function isSameOrigin(url) {
  try {
    return new URL(url).origin === self.location.origin;
  } catch {
    return false;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Only handle GET; never touch cross-origin (wallet, Soroban, analytics).
  if (req.method !== "GET" || !isSameOrigin(req.url)) return;

  const url = new URL(req.url);

  // Never cache API responses (future-proof: no /api/ today, but keep the guard).
  if (url.pathname.startsWith("/api/")) return;

  // Navigations: network-first, fall back to the cached shell.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then(async (res) => {
          // Only a successful same-origin document may replace the offline
          // shell; error pages must never become the cached app shell.
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            const cache = await caches.open(SHELL_CACHE);
            await cache.put("/index.html", copy);
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (
            (await cache.match("/index.html")) ||
            (await cache.match("/offline.html")) ||
            new Response("Offline", { status: 503, statusText: "Offline" })
          );
        }),
    );
    return;
  }

  // Hashed assets: cache-first.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
  }
});
