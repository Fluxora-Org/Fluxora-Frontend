/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { SECURITY_HEADERS } from "./src/lib/securityHeaders";
import { VITE_BUILD_TARGETS } from "./src/lib/browserSupport";
import {
  ROUTE_PAGE_CHUNKS,
  resolveRoutePageChunk,
} from "./src/lib/routeChunks";
import { swPrecachePlugin } from "./scripts/sw-precache.mjs";

const isTesting =
  process.env.VITEST === "true" || process.env.NODE_ENV === "test";
// Playwright drives the dev server for e2e; the e2eCspPlugin below relaxes
// the CSP for Vite's HMR preamble in that mode.
const isE2E = process.env.VITE_E2E === "true";
const CHUNK_SIZE_WARNING_LIMIT_KB = 650;

/**
 * Vite plugin that injects the canonical security headers into every response
 * served by the dev server (vite dev) and the preview server (vite preview).
 *
 * This ensures that:
 *  - The full Content-Security-Policy (including frame-ancestors 'none') is
 *    sent as an HTTP header, not just the <meta> fallback in index.html.
 *  - X-Frame-Options, X-Content-Type-Options, Referrer-Policy,
 *    Permissions-Policy, Cross-Origin-Opener-Policy, and
 *    Cross-Origin-Resource-Policy are present on all responses.
 *
 * Production deployments should replicate these headers at the reverse-proxy
 * or CDN layer and add Strict-Transport-Security (HSTS). The preview server
 * intentionally omits HSTS because it runs over plain HTTP on localhost.
 *
 * See src/lib/securityHeaders.ts for design rationale and the embed-widget
 * frame-ancestors override instructions.
 */
function securityHeadersPlugin(): Plugin {
  const applyHeaders = (res: {
    setHeader: (name: string, value: string) => void;
  }) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(
        name,
        isE2E && name === "Content-Security-Policy"
          ? value.replace(
              /script-src[^;]*;/,
              "script-src 'self' 'unsafe-inline'; worker-src 'self' blob:;",
            )
          : value,
      );
    }
  };

  return {
    name: "security-headers",
    // In dev server (vite dev), remove the static <meta> CSP from index.html
    // so Vite's @react-refresh preamble inline script is not blocked.
    // The dev server middleware provides the dev-compatible CSP header instead.
    transformIndexHtml(html, ctx) {
      if (ctx.server) {
        return html.replace(
          /<meta\s+http-equiv="Content-Security-Policy"[^>]*>/i,
          "",
        );
      }
      return html;
    },
    // Dev server (vite dev)
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        applyHeaders(res, true);
        next();
      });
    },
    // Preview server (vite preview / vite preview --host 127.0.0.1)
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        applyHeaders(res, false);
        next();
      });
    },
  };
}

function e2eCspPlugin(): Plugin {
  return {
    name: "e2e-csp",
    transformIndexHtml(html) {
      return html.replace(
        /script-src[^;]*;/,
        "script-src 'self' 'unsafe-inline'; worker-src 'self' blob:;",
      );
    },
  };
}

function vendorChunk(id: string) {
  if (!id.includes("node_modules")) return undefined;

  // Keep React and the router together so React hooks resolve against one copy.
  if (
    id.includes("/react/") ||
    id.includes("/react-dom/") ||
    id.includes("/react-router/") ||
    id.includes("/react-router-dom/")
  ) {
    return "vendor-react";
  }

  if (id.includes("@stellar/freighter-api")) {
    return "vendor-stellar";
  }

  if (id.includes("/lucide-react/") || id.includes("/react-icons/")) {
    return "vendor-icons";
  }

  return "vendor";
}

export default defineConfig(async () => {
  const plugins = isTesting
    ? [react()]
    : [
        react(),
        (await import("@tailwindcss/vite")).default(),
        securityHeadersPlugin(),
        ...(isE2E ? [e2eCspPlugin()] : []),
        // Build-time service worker precache list and cache version (#2329).
        swPrecachePlugin({
          routeChunkNames: Object.values(ROUTE_PAGE_CHUNKS),
        }),
      ];

  return {
    plugins,
    server: { port: 5173 },
    build: {
      target: [...VITE_BUILD_TARGETS],
      chunkSizeWarningLimit: CHUNK_SIZE_WARNING_LIMIT_KB,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            const normalizedId = id.replace(/\\/g, "/");

            // App-page code splitting (lazy routes) — see src/lib/routeChunks.ts.
            const routeChunk = resolveRoutePageChunk(normalizedId);
            if (routeChunk) {
              return routeChunk;
            }

            // Below-the-fold landing sections are lazy-loaded from Home and
            // share one chunk so they download together once the user scrolls.
            if (
              normalizedId.includes(
                "/src/components/landing-page/TrustSection",
              ) ||
              normalizedId.includes(
                "/src/components/ValuePropositionSection",
              ) ||
              normalizedId.includes("/src/components/GetStartedCTA") ||
              normalizedId.includes("/src/components/NewsletterSection")
            ) {
              return "app-landing";
            }

            // Vendor splitting for bundle-size visibility.
            return vendorChunk(id);
          },
        },
      },
    },
    test: {
      globals: true,
      environment: "jsdom",
      setupFiles: "./src/test/setup.ts",
      coverage: {
        provider: "v8",
        reporter: ["text", "json", "html"],
        include: [
          "src/components/**/*.tsx",
          "src/pages/**/*.tsx",
          "src/theme/**/*.tsx",
        ],
        exclude: [
          "src/components/**/*.test.tsx",
          "src/pages/**/*.test.tsx",
          "src/theme/**/__tests__/**",
        ],
        thresholds: {
          lines: 95,
          functions: 95,
          branches: 95,
          statements: 95,
        },
      },
    },
  };
});
