import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AdminServiceError,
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

const VALID_CONTRACT_ID = `C${"A".repeat(55)}`;

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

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
  });

  it("fetches reindex status with X-Admin-Key header", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({ status: "running", progress: 42 }),
      );

    const job = await getReindexStatus("secret-key", {
      baseUrl: "https://api.example.com",
    });

    expect(job.status).toBe("running");
    expect(job.progress).toBe(42);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.example.com/api/admin/reindex",
      expect.objectContaining({
        method: "GET",
      }),
    );
    const headers = fetchSpy.mock.calls[0][1]?.headers as Headers;
    expect(headers.get("X-Admin-Key")).toBe("secret-key");
  });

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

    const conflict = await startReindex(
      "secret-key",
      { contract_id: VALID_CONTRACT_ID, ledger: 10 },
      { baseUrl: "https://api.example.com" },
    );
    expect(conflict.conflict).toBe(true);
    expect(conflict.job.progress).toBe(55);
  });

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
          jobs: [
            {
              jobId: "rst-1",
              backupId: "bkp-1",
              targetEnvironment: "staging",
              status: "completed",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          jobId: "rst-1",
          backupId: "bkp-1",
          targetEnvironment: "staging",
          status: "completed",
        }),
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

    const list = await listRestoreJobs("secret-key", {
      baseUrl: "https://api.example.com",
    });
    expect(list).toHaveLength(1);
    expect(list[0].jobId).toBe("rst-1");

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
