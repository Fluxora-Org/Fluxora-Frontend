import { afterEach, describe, expect, it, vi } from "vitest";
import { rememberCreatedStream } from "../recentCreatedStreams";

describe("rememberCreatedStream", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("returns a record with an ISO createdAt and writes nothing to storage", () => {
    const localSetItem = vi.spyOn(window.localStorage, "setItem");
    const sessionSetItem = vi.spyOn(window.sessionStorage, "setItem");

    const record = rememberCreatedStream({
      streamId: "STR-123",
      streamUrl: "https://fluxora.io/stream/STR-123",
    });

    expect(record).toMatchObject({
      streamId: "STR-123",
      streamUrl: "https://fluxora.io/stream/STR-123",
    });
    expect(new Date(record.createdAt).toISOString()).toBe(record.createdAt);
    expect(localSetItem).not.toHaveBeenCalled();
    expect(sessionSetItem).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
