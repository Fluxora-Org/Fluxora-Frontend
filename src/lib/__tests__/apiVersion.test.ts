import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCEPT_VERSION_HEADER,
  API_VERSION_RESPONSE_HEADER,
  checkApiVersion,
  DEPRECATION_HEADER,
  getApiHeaderNotices,
  inspectApiResponseHeaders,
  isSupportedApiVersion,
  LINK_HEADER,
  normalizeApiVersion,
  parseDeprecationLinkHeader,
  parseSunsetHeader,
  REQUESTED_API_VERSION,
  resetApiVersionNegotiationState,
  SUNSET_HEADER,
  subscribeToApiHeaderNotices,
  SUPPORTED_API_VERSION_RANGE,
} from "../apiVersion";
import { resetLogSink, setLogSink, type LogEntry } from "../logger";

function jsonResponse(init: ResponseInit = {}): Response {
  return new Response(JSON.stringify({ status: "ok" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("apiVersion", () => {
  let warnEntries: LogEntry[];

  beforeEach(() => {
    resetApiVersionNegotiationState();
    warnEntries = [];
    setLogSink((entry) => {
      if (entry.level === "warn") warnEntries.push(entry);
    });
  });

  afterEach(() => {
    resetLogSink();
    resetApiVersionNegotiationState();
    vi.restoreAllMocks();
  });

  it("keeps the supported range as the source of truth", () => {
    expect(SUPPORTED_API_VERSION_RANGE).toBe("1.x");
    expect(REQUESTED_API_VERSION).toMatch(/^1(\.|$)/);
  });

  it("accepts v1 patch and minor versions, including the echoed v1 form", () => {
    expect(isSupportedApiVersion("1")).toBe(true);
    expect(isSupportedApiVersion("1.2.3")).toBe(true);
    expect(isSupportedApiVersion("v1")).toBe(true);
    expect(isSupportedApiVersion("V1.2")).toBe(true);
    expect(isSupportedApiVersion("2.0.0")).toBe(false);
    expect(isSupportedApiVersion("")).toBe(false);
  });

  it("normalizes the backend's echoed v-prefixed versions", () => {
    expect(normalizeApiVersion("v1")).toBe("1");
    expect(normalizeApiVersion("V1.0")).toBe("1.0");
    expect(normalizeApiVersion("1.2.3")).toBe("1.2.3");
  });

  it("negotiates against /health and reads the echoed X-API-Version header", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        headers: { [API_VERSION_RESPONSE_HEADER]: "v1" },
      }),
    );

    await expect(
      checkApiVersion("https://api.example.test/", fetchImpl),
    ).resolves.toEqual({ status: "compatible", version: "1" });

    expect(fetchImpl).toHaveBeenCalledWith("https://api.example.test/health", {
      headers: {
        Accept: "application/json",
        [ACCEPT_VERSION_HEADER]: REQUESTED_API_VERSION,
      },
    });
  });

  it("rejects an unsupported echoed major version", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        headers: { [API_VERSION_RESPONSE_HEADER]: "v2" },
      }),
    );

    await expect(
      checkApiVersion("https://api.example.test", fetchImpl),
    ).resolves.toEqual({ status: "incompatible", version: "2" });
  });

  it("falls back to a JSON body version when the echo header is hidden by CORS", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ version: "1.4.0" }), { status: 200 }),
    );

    await expect(
      checkApiVersion("https://api.example.test", fetchImpl),
    ).resolves.toEqual({ status: "compatible", version: "1.4.0" });
  });

  it("does not turn a missing version observation into an update warning", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse());

    await expect(
      checkApiVersion("https://api.example.test", fetchImpl),
    ).resolves.toEqual({ status: "unavailable" });
  });

  it("does not turn an unhealthy backend or a transient outage into an update warning", async () => {
    const unhealthy = vi.fn().mockResolvedValue(
      new Response("unavailable", { status: 503 }),
    );
    await expect(
      checkApiVersion("https://api.example.test", unhealthy),
    ).resolves.toEqual({ status: "unavailable" });

    const offline = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(
      checkApiVersion("https://api.example.test", offline),
    ).resolves.toEqual({ status: "unavailable" });
  });

  it("parses Link and Sunset deprecation headers", () => {
    expect(
      parseDeprecationLinkHeader(
        '<https://docs.fluxora.dev/migration>; rel="deprecation", <https://other>; rel="alternate"',
      ),
    ).toBe("https://docs.fluxora.dev/migration");
    expect(parseDeprecationLinkHeader('<https://docs.fluxora.dev/x>')).toBeNull();
    expect(parseDeprecationLinkHeader(null)).toBeNull();

    const sunset = parseSunsetHeader("Wed, 11 Nov 2026 00:00:00 GMT");
    expect(sunset?.toISOString()).toBe("2026-11-11T00:00:00.000Z");
    expect(parseSunsetHeader("not a date")).toBeNull();
    expect(parseSunsetHeader(null)).toBeNull();
  });

  it("records a deprecation notice once per route and warns through the logger", () => {
    const response = jsonResponse({
      headers: {
        [DEPRECATION_HEADER]: "true",
        [SUNSET_HEADER]: "Wed, 11 Nov 2026 00:00:00 GMT",
        [LINK_HEADER]: '<https://docs.fluxora.dev/migrate>; rel="deprecation"',
      },
    });

    inspectApiResponseHeaders("/streams", response);
    inspectApiResponseHeaders("/streams", response);

    const notices = getApiHeaderNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      kind: "deprecation",
      route: "/streams",
      link: "https://docs.fluxora.dev/migrate",
    });
    expect(notices[0]!.sunset?.toISOString()).toBe("2026-11-11T00:00:00.000Z");

    // Logged once per route, not once per response.
    expect(warnEntries).toHaveLength(1);
    expect(warnEntries[0]!.message).toContain("/streams is deprecated");

    // A different route still reports its own notice.
    inspectApiResponseHeaders("/recipients/G…/streams", response);
    expect(getApiHeaderNotices()).toHaveLength(2);
  });

  it("notifies subscribers about unsupported echoed versions", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToApiHeaderNotices(listener);

    inspectApiResponseHeaders(
      "/streams",
      jsonResponse({ headers: { [API_VERSION_RESPONSE_HEADER]: "v9" } }),
    );
    inspectApiResponseHeaders(
      "/streams",
      jsonResponse({ headers: { [API_VERSION_RESPONSE_HEADER]: "v1" } }),
    );

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "unsupported-version",
        route: "/streams",
      }),
    );

    unsubscribe();
    inspectApiResponseHeaders(
      "/streams",
      jsonResponse({ headers: { [API_VERSION_RESPONSE_HEADER]: "v9" } }),
    );
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("ignores responses whose headers cannot be read (CORS or test doubles)", () => {
    expect(() =>
      inspectApiResponseHeaders("/streams", { ok: true } as Response),
    ).not.toThrow();
    expect(getApiHeaderNotices()).toHaveLength(0);
  });
});
