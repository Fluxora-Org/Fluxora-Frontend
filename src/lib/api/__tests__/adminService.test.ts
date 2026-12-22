import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  rotateApiKey,
  validateApiKey,
} from "../adminService";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("adminService", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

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

    await expect(listApiKeys("admin-key")).resolves.toHaveLength(1);
    await expect(createApiKey("admin-key", "Billing")).resolves.toMatchObject({
      secret: "raw-create-secret",
    });
    await expect(rotateApiKey("admin-key", "key-1")).resolves.toMatchObject({
      secret: "raw-rotate-secret",
    });
    await expect(revokeApiKey("admin-key", "key-1")).resolves.toBeUndefined();

    expect(fetchMock.mock.calls.map((call) => call[1]?.method)).toEqual([
      undefined,
      "POST",
      "POST",
      "DELETE",
    ]);
  });

  it("rejects malformed list responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ apiKeys: [{ id: "missing-name" }] })));
    await expect(listApiKeys("admin-key")).rejects.toMatchObject({ status: 502 });
  });
});
