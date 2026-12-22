import { afterEach, describe, expect, it, vi } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminServiceError,
  getAdminDeprecations,
  getAdminDiagnostics,
  getAdminPause,
  getAdminStatus,
  isAdminAuthError,
  updateAdminPause,
  createApiKey,
  listApiKeys,
  revokeApiKey,
  rotateApiKey,
  validateApiKey,
} from "../adminService";

function mockJsonResponse(body: unknown, status = 200, statusText = "OK") {
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { "Content-Type": "application/json" },
  });
}

describe("adminService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  beforeEach(() => {
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
  });

  it("sends Authorization Bearer header for getAdminStatus and parses pauseFlags", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({
          pauseFlags: { streamCreation: false, ingestion: true },
          reindex: { running: false },
        }),
      );

    const status = await getAdminStatus("secret-admin-key");

    expect(status).toEqual({
      pauseFlags: { streamCreation: false, ingestion: true },
      reindex: { running: false },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/admin\/status$/);
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer secret-admin-key",
    );
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("unwraps { data } envelope for getAdminPause", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse({
        data: { streamCreation: true, ingestion: false },
      }),
    );

    const flags = await getAdminPause("k1");
    expect(flags).toEqual({ streamCreation: true, ingestion: false });
  it("validates API key list entries and preserves optional fields", () => {
    expect(validateApiKey({
      id: "key-1",
      name: "Exports",
      scopes: ["export"],
      active: true,
      created_at: "2026-01-01T00:00:00Z",
      unknown: "preserved",
    })).toMatchObject({
      id: "key-1",
      name: "Exports",
      scopes: ["export"],
      active: true,
      createdAt: "2026-01-01T00:00:00Z",
    });
  });

  it("calls PUT /api/admin/pause with provided boolean flags", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({
          pauseFlags: { streamCreation: true, ingestion: false },
        }),
      );
  it("lists, creates, rotates, and revokes API keys", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        apiKeys: [{ id: "key-1", name: "Exports", scopes: ["exports"], active: true }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        apiKey: { id: "key-2", name: "Billing" },
        key: "raw-create-secret",
      }, 201))
      .mockResolvedValueOnce(jsonResponse({
        apiKey: { id: "key-1", name: "Exports" },
        key: "raw-rotate-secret",
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const updated = await updateAdminPause("k1", { streamCreation: true });
    expect(updated).toEqual({ streamCreation: true, ingestion: false });
    await expect(listApiKeys("admin-key")).resolves.toHaveLength(1);
    await expect(createApiKey("admin-key", "Billing")).resolves.toMatchObject({
      secret: "raw-create-secret",
    });
    await expect(rotateApiKey("admin-key", "key-1")).resolves.toMatchObject({
      secret: "raw-rotate-secret",
    });
    await expect(revokeApiKey("admin-key", "key-1")).resolves.toBeUndefined();

    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/admin\/pause$/);
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(JSON.stringify({ streamCreation: true }));
    expect(fetchMock.mock.calls.map((call) => call[1]?.method)).toEqual([
      undefined,
      "POST",
      "POST",
      "DELETE",
    ]);
  });

  it("rejects updateAdminPause when neither boolean flag is provided", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(updateAdminPause("k1", {})).rejects.toThrow(AdminServiceError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("parses backend error envelopes and identifies 401/403 as auth errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse(
        { error: { message: "Invalid admin key", code: "UNAUTHORIZED" } },
        401,
        "Unauthorized",
      ),
    );

    let caught: unknown;
    try {
      await getAdminStatus("bad-key");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AdminServiceError);
    expect((caught as AdminServiceError).status).toBe(401);
    expect((caught as AdminServiceError).message).toBe("Invalid admin key");
    expect(isAdminAuthError(caught)).toBe(true);
  });

  it("returns diagnostics object and deprecations array", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({ dbStatus: "ok", uptimeSeconds: 42 }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          deprecations: [
            {
              endpoint: "/api/v1/legacy",
              sunset: "2027-01-01",
              replacement: "/api/v2/streams",
            },
          ],
        }),
      );

    const diagnostics = await getAdminDiagnostics("k1");
    const deprecations = await getAdminDeprecations("k1");

    expect(diagnostics).toEqual({ dbStatus: "ok", uptimeSeconds: 42 });
    expect(deprecations).toHaveLength(1);
    expect(deprecations[0].endpoint).toBe("/api/v1/legacy");
  it("rejects malformed list responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ apiKeys: [{ id: "missing-name" }] })));
    await expect(listApiKeys("admin-key")).rejects.toMatchObject({ status: 502 });
  });
});
