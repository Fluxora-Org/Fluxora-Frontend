import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AdminServiceError,
  getAdminDeprecations,
  getAdminDiagnostics,
  getAdminPause,
  getAdminStatus,
  isAdminAuthError,
  updateAdminPause,
} from "../adminService";

function mockJsonResponse(body: unknown, status = 200, statusText = "OK") {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { "Content-Type": "application/json" },
  });
}

describe("adminService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
  });

  it("unwraps { data } envelope for getAdminPause", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse({
        data: { streamCreation: true, ingestion: false },
      }),
    );

    const flags = await getAdminPause("k1");
    expect(flags).toEqual({ streamCreation: true, ingestion: false });
  });

  it("calls PUT /api/admin/pause with provided boolean flags", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({
          pauseFlags: { streamCreation: true, ingestion: false },
        }),
      );

    const updated = await updateAdminPause("k1", { streamCreation: true });
    expect(updated).toEqual({ streamCreation: true, ingestion: false });

    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/admin\/pause$/);
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(JSON.stringify({ streamCreation: true }));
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
  });
});
