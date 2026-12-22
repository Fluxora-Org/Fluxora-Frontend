import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let online = true;
vi.mock("../../../hooks/useOnlineStatus", () => ({
  getOnlineStatus: () => online,
  useOnlineStatus: () => online,
}));

import {
  backendHealthPollMs,
  getBackendDeployment,
  getBackendHealth,
  normalizeDeploymentPayload,
  normalizeHealthPayload,
} from "../backendHealth";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("backendHealth", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_USE_MOCKS", "false");
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    vi.stubGlobal("fetch", vi.fn());
    online = true;
  });

  afterEach(() => {
    online = true;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("classifies ok health payload", () => {
    expect(normalizeHealthPayload(200, { status: "ok" })).toEqual({ status: "ok" });
  });

  it("classifies degraded health payload", () => {
    expect(normalizeHealthPayload(200, { status: "degraded", message: "lag" })).toEqual({
      status: "degraded",
      message: "lag",
    });
  });

  it("classifies readiness/shutdown unavailable body", () => {
    expect(
      normalizeHealthPayload(503, { status: "unavailable", phase: "starting", timestamp: "t", message: "m" }),
    ).toEqual({ status: "unavailable", phase: "starting", message: "m" });
    expect(normalizeHealthPayload(503, { status: "unavailable", phase: "shutting_down" })).toEqual({
      status: "unavailable",
      phase: "shutting_down",
      message: undefined,
    });
  });

  it("treats unknown 503 as unavailable", () => {
    expect(normalizeHealthPayload(503, { nope: true })).toEqual({
      status: "unavailable",
      phase: "unknown",
    });
  });

  it("polls faster when unhealthy", () => {
    expect(backendHealthPollMs({ status: "ok" })).toBeGreaterThan(
      backendHealthPollMs({ status: "degraded" }),
    );
    expect(backendHealthPollMs({ status: "unavailable", phase: "starting" })).toBe(5000);
  });

  it("fetches /health and normalizes response", async () => {
    (fetch as any).mockResolvedValue(jsonResponse({ status: "degraded" }, 200));
    const res = await getBackendHealth();
    expect(res).toEqual({ status: "degraded", message: undefined });
    expect((fetch as any).mock.calls[0][0]).toBe("https://api.example.test/health");
  });

  it("returns unavailable when offline", async () => {
    online = false;
    const res = await getBackendHealth();
    expect(res.status).toBe("unavailable");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("normalizes deployment payload and ignores unsafe fields", async () => {
    expect(normalizeDeploymentPayload({ version: "1.2.3", commit: "abc", environment: "prod", secret: "x" })).toEqual({
      version: "1.2.3",
      commit: "abc",
      environment: "prod",
    });
    expect(normalizeDeploymentPayload({ data: { gitSha: "deadbeef" } })).toEqual({
      version: undefined,
      commit: "deadbeef",
      environment: undefined,
    });
    (fetch as any).mockResolvedValue(jsonResponse({ version: "2.0.0", commit: "cafebabe" }, 200));
    await expect(getBackendDeployment()).resolves.toEqual({
      version: "2.0.0",
      commit: "cafebabe",
      environment: undefined,
    });
  });
});
