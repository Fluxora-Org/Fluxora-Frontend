import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deleteDlqEntry,
  DlqServiceError,
  getDlqEntry,
  listDlqEntries,
  purgeDlqEntries,
  replayDlqEntry,
  resumeDlqConsumer,
  validateDlqEntry,
  validateDlqListResponse,
} from "../dlqService";

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("dlqService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates a well-formed DLQ list response", () => {
    const parsed = validateDlqListResponse({
      entries: [
        {
          id: "dlq-1",
          topic: "webhooks.delivery",
          tenantId: "tenant-a",
          error: "Timeout",
          attempts: 3,
          payload: { ok: false },
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
      total: 1,
      limit: 20,
      offset: 0,
      has_more: false,
      suspendedTopics: ["webhooks.delivery"],
    });
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.suspendedTopics).toEqual(["webhooks.delivery"]);
  });

  it("throws shape error on invalid DLQ entry or list response", () => {
    expect(() => validateDlqEntry({ id: "" })).toThrowError(DlqServiceError);
    expect(() =>
      validateDlqListResponse({ entries: "bad", total: -1 }),
    ).toThrowError(DlqServiceError);
  });

  it("sends query params and Bearer JWT on listDlqEntries", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      mockJsonResponse({
        entries: [],
        total: 0,
        limit: 10,
        offset: 20,
        has_more: false,
        suspendedTopics: [],
      }),
    );

    await listDlqEntries(
      { limit: 10, offset: 20, topic: "webhooks", tenantId: "t-1" },
      { token: "op-jwt-123", baseUrl: "https://api.example.com" },
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(
      "https://api.example.com/admin/dlq?limit=10&offset=20&topic=webhooks&tenantId=t-1",
    );
    expect((init?.headers as Headers).get("Authorization")).toBe(
      "Bearer op-jwt-123",
    );
  });

  it("maps 401, 403, and 409 CONSUMER_SUSPENDED to distinct DlqServiceError kinds", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(mockJsonResponse({ message: "No token" }, 401))
      .mockResolvedValueOnce(mockJsonResponse({ message: "Forbidden" }, 403))
      .mockResolvedValueOnce(
        mockJsonResponse(
          { code: "CONSUMER_SUSPENDED", message: "Topic suspended" },
          409,
        ),
      );

    await expect(
      listDlqEntries({}, { baseUrl: "https://api.example.com" }),
    ).rejects.toMatchObject({ kind: "unauthorized", status: 401 });

    await expect(
      listDlqEntries({}, { baseUrl: "https://api.example.com" }),
    ).rejects.toMatchObject({ kind: "forbidden", status: 403 });

    await expect(
      replayDlqEntry("dlq-1", { baseUrl: "https://api.example.com" }),
    ).rejects.toMatchObject({
      kind: "consumer_suspended",
      status: 409,
      code: "CONSUMER_SUSPENDED",
    });
  });

  it("calls get, resume, delete, and purge endpoints correctly", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        mockJsonResponse({
          id: "dlq-1",
          topic: "events.stream",
          tenantId: "t-1",
          error: "500",
          attempts: 2,
          payload: { a: 1 },
          createdAt: "2026-01-01T00:00:00Z",
        }),
      )
      .mockResolvedValueOnce(mockJsonResponse({ ok: true }, 200))
      .mockResolvedValueOnce(mockJsonResponse({ ok: true }, 200))
      .mockResolvedValueOnce(mockJsonResponse({ purged: 5 }, 200));

    const entry = await getDlqEntry("dlq-1", {
      baseUrl: "https://api.example.com",
    });
    expect(entry.id).toBe("dlq-1");

    await resumeDlqConsumer("events.stream", {
      baseUrl: "https://api.example.com",
    });
    await deleteDlqEntry("dlq-1", { baseUrl: "https://api.example.com" });
    const purgeRes = await purgeDlqEntries(
      { topic: "events.stream" },
      { baseUrl: "https://api.example.com" },
    );
    expect(purgeRes.purged).toBe(5);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });
});
