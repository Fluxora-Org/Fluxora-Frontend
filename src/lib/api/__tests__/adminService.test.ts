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
  cancelReindex,
  clearIndexerStall,
  getReindexStatus,
  getRestoreJob,
  listRestoreJobs,
  PRODUCTION_CONFIRM_PHRASE,
  startReindex,
  startRestoreJob,
  validateReindexInput,
  validateRestoreInput,
} from "../adminService";

function mockJsonResponse(body: unknown, status = 200, statusText = "OK") {
function jsonResponse(body: unknown, status = 200): Response {
const VALID_CONTRACT_ID = `C${"A".repeat(55)}`;

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { "Content-Type": "application/json" },
  });
}

describe("adminService", () => {
describe("adminService form validation", () => {
  describe("validateReindexInput", () => {
    it("accepts a valid contract ID, ledger, and optional block range", () => {
      const result = validateReindexInput({
        contract_id: VALID_CONTRACT_ID,
        ledger: "12345",
        from_block: "100",
        to_block: "200",
      });

      expect(result).toEqual({
        valid: true,
        payload: {
          contract_id: VALID_CONTRACT_ID,
          ledger: 12345,
          from_block: 100,
          to_block: 200,
        },
      });
    });

    it("accepts zero values and omitted optional blocks", () => {
      const result = validateReindexInput({
        contract_id: VALID_CONTRACT_ID,
        ledger: "0",
      });

      expect(result).toEqual({
        valid: true,
        payload: {
          contract_id: VALID_CONTRACT_ID,
          ledger: 0,
        },
      });
    });

    it("rejects invalid contract IDs", () => {
      const result = validateReindexInput({
        contract_id: "GNOTACONTRACT",
        ledger: "10",
      });

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.errors.contract_id).toContain("56-character Strkey");
      }
    });

    it("rejects negative or non-integer ledger and blocks", () => {
      const result = validateReindexInput({
        contract_id: VALID_CONTRACT_ID,
        ledger: "-5",
        from_block: "1.5",
        to_block: "abc",
      });

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.errors.ledger).toBeDefined();
        expect(result.errors.from_block).toBeDefined();
        expect(result.errors.to_block).toBeDefined();
      }
    });

    it("rejects from_block greater than to_block", () => {
      const result = validateReindexInput({
        contract_id: VALID_CONTRACT_ID,
        ledger: "50",
        from_block: "500",
        to_block: "100",
      });

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.errors.to_block).toContain("greater than or equal");
      }
    });
  });

  describe("validateRestoreInput", () => {
    it("accepts staging restore without production confirmation", () => {
      const result = validateRestoreInput({
        backupId: "bkp-2026-04-01",
        targetEnvironment: "staging",
        productionConfirmText: "",
      });

      expect(result).toEqual({
        valid: true,
        payload: {
          backupId: "bkp-2026-04-01",
          targetEnvironment: "staging",
          confirmProduction: false,
        },
      });
    });

    it("rejects empty backupId", () => {
      const result = validateRestoreInput({
        backupId: "   ",
        targetEnvironment: "development",
        productionConfirmText: "",
      });

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.errors.backupId).toBeDefined();
      }
    });

    it("requires exact typed confirmation for production", () => {
      const bad = validateRestoreInput({
        backupId: "bkp-prod-1",
        targetEnvironment: "production",
        productionConfirmText: "yes",
      });
      expect(bad.valid).toBe(false);
      if (!bad.valid) {
        expect(bad.errors.productionConfirmText).toContain(
          PRODUCTION_CONFIRM_PHRASE,
        );
      }

      const ok = validateRestoreInput({
        backupId: "bkp-prod-1",
        targetEnvironment: "production",
        productionConfirmText: PRODUCTION_CONFIRM_PHRASE,
      });
      expect(ok).toEqual({
        valid: true,
        payload: {
          backupId: "bkp-prod-1",
          targetEnvironment: "production",
          confirmProduction: true,
        },
      });
    });
  });
});

describe("adminService API calls", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  beforeEach(() => {
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
  });

  it("sends Authorization Bearer header for getAdminStatus and parses pauseFlags", async () => {
  it("fetches reindex status with X-Admin-Key header", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({
          pauseFlags: { streamCreation: false, ingestion: true },
          reindex: { running: false },
        }),
        mockJsonResponse({ status: "running", progress: 42 }),
      );

    const status = await getAdminStatus("secret-admin-key");
    const job = await getReindexStatus("secret-key", {
      baseUrl: "https://api.example.com",
    });

    expect(status).toEqual({
      pauseFlags: { streamCreation: false, ingestion: true },
      reindex: { running: false },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/admin\/status$/);
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer secret-admin-key",
    expect(job.status).toBe("running");
    expect(job.progress).toBe(42);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.example.com/api/admin/reindex",
      expect.objectContaining({
        method: "GET",
      }),
    );
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    const headers = fetchSpy.mock.calls[0][1]?.headers as Headers;
    expect(headers.get("X-Admin-Key")).toBe("secret-key");
  });

  it("unwraps { data } envelope for getAdminPause", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse({
        data: { streamCreation: true, ingestion: false },
      }),
  it("handles 202 and 409 responses on startReindex", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({ status: "running", contract_id: VALID_CONTRACT_ID }, 202),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(
          {
            message: "Already running",
            job: { status: "running", contract_id: VALID_CONTRACT_ID, progress: 55 },
          },
          409,
        ),
      );

    const accepted = await startReindex(
      "secret-key",
      { contract_id: VALID_CONTRACT_ID, ledger: 10 },
      { baseUrl: "https://api.example.com" },
    );
    expect(accepted.conflict).toBe(false);
    expect(accepted.job.status).toBe("running");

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
    const conflict = await startReindex(
      "secret-key",
      { contract_id: VALID_CONTRACT_ID, ledger: 10 },
      { baseUrl: "https://api.example.com" },
    );
    expect(conflict.conflict).toBe(true);
    expect(conflict.job.progress).toBe(55);
  });

  it("calls PUT /api/admin/pause with provided boolean flags", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
  it("cancels reindex via DELETE and clears stall via POST", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(mockJsonResponse({ status: "cancelled" }))
      .mockResolvedValueOnce(
        mockJsonResponse({ cleared: true, message: "Stall cleared" }),
      );

    const cancelled = await cancelReindex("secret-key", {
      baseUrl: "https://api.example.com",
    });
    expect(cancelled.status).toBe("cancelled");

    const stall = await clearIndexerStall("secret-key", {
      baseUrl: "https://api.example.com",
    });
    expect(stall).toEqual({ cleared: true, message: "Stall cleared" });
  });

  it("lists, fetches, and starts restore jobs and rejects malformed payloads", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({
          pauseFlags: { streamCreation: true, ingestion: false },
          jobs: [
            {
              jobId: "rst-1",
              backupId: "bkp-1",
              targetEnvironment: "staging",
              status: "completed",
            },
          ],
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
          jobId: "rst-1",
          backupId: "bkp-1",
          targetEnvironment: "staging",
          status: "completed",
        }),
      );
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          jobId: "rst-2",
          backupId: "bkp-2",
          targetEnvironment: "production",
          status: "running",
        }),
      )
      .mockResolvedValueOnce(mockJsonResponse({ status: "invalid_status" }));

    const diagnostics = await getAdminDiagnostics("k1");
    const deprecations = await getAdminDeprecations("k1");
    const list = await listRestoreJobs("secret-key", {
      baseUrl: "https://api.example.com",
    });
    expect(list).toHaveLength(1);
    expect(list[0].jobId).toBe("rst-1");

    expect(diagnostics).toEqual({ dbStatus: "ok", uptimeSeconds: 42 });
    expect(deprecations).toHaveLength(1);
    expect(deprecations[0].endpoint).toBe("/api/v1/legacy");
  it("rejects malformed list responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ apiKeys: [{ id: "missing-name" }] })));
    await expect(listApiKeys("admin-key")).rejects.toMatchObject({ status: 502 });
    const single = await getRestoreJob("secret-key", "rst-1", {
      baseUrl: "https://api.example.com",
    });
    expect(single.status).toBe("completed");

    const started = await startRestoreJob(
      "secret-key",
      {
        backupId: "bkp-2",
        targetEnvironment: "production",
        confirmProduction: true,
      },
      { baseUrl: "https://api.example.com" },
    );
    expect(started.jobId).toBe("rst-2");

    await expect(
      getReindexStatus("secret-key", { baseUrl: "https://api.example.com" }),
    ).rejects.toBeInstanceOf(AdminServiceError);
  });
});
