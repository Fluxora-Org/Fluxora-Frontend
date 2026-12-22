import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendHealthProvider, useBackendHealth } from "../useBackendHealth";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("useBackendHealth", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_USE_MOCKS", "false");
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    vi.stubGlobal("fetch", vi.fn());
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("polls health and backs off when unavailable", async () => {
    (fetch as any).mockResolvedValue(jsonResponse({ status: "unavailable", phase: "starting" }, 503));
    const wrapper = ({ children }: any) => <BackendHealthProvider>{children}</BackendHealthProvider>;
    const { result } = renderHook(() => useBackendHealth(), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.health).toEqual({ status: "unavailable", phase: "starting", message: undefined });
    expect(result.current.isUnavailable).toBe(true);

    const callsAfterFirst = (fetch as any).mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4999);
    });
    expect((fetch as any).mock.calls.length).toBe(callsAfterFirst);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    expect((fetch as any).mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it("stops polling when hidden and resumes when visible", async () => {
    (fetch as any).mockResolvedValue(jsonResponse({ status: "ok" }, 200));
    const wrapper = ({ children }: any) => <BackendHealthProvider>{children}</BackendHealthProvider>;
    renderHook(() => useBackendHealth(), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });
    const calls = (fetch as any).mock.calls.length;

    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31000);
    });
    // no extra poll while hidden (it reschedules but run() returns early; count may stay same)
    expect((fetch as any).mock.calls.length).toBe(calls);

    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {
      await Promise.resolve();
    });
    expect((fetch as any).mock.calls.length).toBeGreaterThan(calls);
  });

  it("pauses polling when offline and resumes when back online", async () => {
    (fetch as any).mockResolvedValue(jsonResponse({ status: "ok" }, 200));
    const wrapper = ({ children }: any) => <BackendHealthProvider>{children}</BackendHealthProvider>;
    const { result } = renderHook(() => useBackendHealth(), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.health).toEqual({ status: "ok" });
    const calls = (fetch as any).mock.calls.length;

    act(() => {
      Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
      window.dispatchEvent(new Event("offline"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31600);
    });
    expect(result.current.isUnavailable).toBe(true);
    expect((fetch as any).mock.calls.length).toBe(calls);

    act(() => {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
      window.dispatchEvent(new Event("online"));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect((fetch as any).mock.calls.length).toBeGreaterThan(calls);
  });

  it("stops polling when unmounted", async () => {
    (fetch as any).mockResolvedValue(jsonResponse({ status: "ok" }, 200));
    const wrapper = ({ children }: any) => <BackendHealthProvider>{children}</BackendHealthProvider>;
    const { unmount } = renderHook(() => useBackendHealth(), { wrapper });

    await act(async () => {
      await Promise.resolve();
    });
    const calls = (fetch as any).mock.calls.length;
    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
    expect((fetch as any).mock.calls.length).toBe(calls);
  });

  it("does not poll in mock mode", async () => {
    vi.stubEnv("VITE_USE_MOCKS", "true");
    const wrapper = ({ children }: any) => <BackendHealthProvider>{children}</BackendHealthProvider>;
    renderHook(() => useBackendHealth(), { wrapper });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});
