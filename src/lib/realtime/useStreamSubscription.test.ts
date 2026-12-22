/**
 * Unit tests for useStreamSubscription hook.
 *
 * We mock the streamsSocket module so the hook tests are isolated from the
 * WebSocket transport and can inspect subscribe/unsubscribe calls directly.
 */

import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStreamSubscription, ANNOUNCE_THROTTLE_MS } from "./useStreamSubscription";
import type { StreamFilter, StreamUpdateCallback } from "./streamsSocket";
import { normalizeStreamRecord } from "../../data/streamRecords";

// ── Mock setup ────────────────────────────────────────────────────────────────
// Use a stable array that is shared between the mock factory (hoisted) and the
// test body. The factory populates it on each subscribe call; tests read it.

type Subscriber = { filter: StreamFilter; callback: StreamUpdateCallback };

// Mutable container so the hoisted factory and the test body share the same ref.
const state = { subscribers: [] as Subscriber[] };

vi.mock("./streamsSocket", () => {
  return {
    subscribe: vi.fn((filter: StreamFilter, cb: StreamUpdateCallback) => {
      const entry: Subscriber = { filter, callback: cb };
      state.subscribers.push(entry);
      return () => {
        state.subscribers = state.subscribers.filter((s) => s !== entry);
      };
    }),
  };
});

// ── Helpers ───────────────────────────────────────────────────────────────────

const VALID_STREAM = normalizeStreamRecord({
  id: "STR-001",
  name: "Dev Grant",
  recipientName: "Alice M.",
  recipientAddress: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
  treasuryName: "Protocol Growth Treasury",
  treasuryAddress: "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT",
  asset: "USDC",
  status: "Active",
  monthlyRate: 5000,
  depositAmount: 48000,
  streamedAmount: 19250,
  withdrawableAmount: 4200,
  remainingAmount: 28750,
  progress: 40,
  startDate: "2026-01-15",
  endDate: "2026-10-15",
  summary: "Core grant stream.",
  health: "Healthy",
  healthNote: "Healthy.",
  auditNote: "No intervention required.",
  tags: [],
  timeline: [],
});

function simulateUpdate(stream = VALID_STREAM, eventId?: string): void {
  for (const sub of state.subscribers) {
    sub.callback({ stream, eventId });
  }
}

function getSubscribeMock() {
  // Import the mocked module to get the vi.fn reference.
  // This is safe because vi.mock is hoisted and runs before all tests.
  return vi.mocked(
    // We import this synchronously from the already-mocked module registry.
    require("./streamsSocket").subscribe as typeof import("./streamsSocket").subscribe,
  );
}

// ── Setup / teardown ──────────────────────────────────────────────────────────

beforeEach(async () => {
  state.subscribers = [];
  const { subscribe } = await import("./streamsSocket");
  vi.mocked(subscribe).mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("useStreamSubscription", () => {
  it("calls subscribe with the provided filter", async () => {
    const { subscribe } = await import("./streamsSocket");
    const filter: StreamFilter = {
      recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    };
    const onUpdate = vi.fn();
    const { unmount } = renderHook(() =>
      useStreamSubscription({ filter, onUpdate }),
    );

    expect(vi.mocked(subscribe)).toHaveBeenCalledWith(filter, expect.any(Function));
    unmount();
  });

  it("calls onUpdate when a matching update arrives", () => {
    const filter: StreamFilter = {
      recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    };
    const onUpdate = vi.fn();
    const { unmount } = renderHook(() =>
      useStreamSubscription({ filter, onUpdate }),
    );

    act(() => simulateUpdate());

    expect(onUpdate).toHaveBeenCalledOnce();
    expect(onUpdate).toHaveBeenCalledWith(VALID_STREAM);
    unmount();
  });

  it("does not subscribe when filter is null", async () => {
    const { subscribe } = await import("./streamsSocket");
    vi.mocked(subscribe).mockClear();

    const onUpdate = vi.fn();
    const { unmount } = renderHook(() =>
      useStreamSubscription({ filter: null, onUpdate }),
    );

    expect(vi.mocked(subscribe)).not.toHaveBeenCalled();
    unmount();
  });

  it("does not subscribe when enabled is false", async () => {
    const { subscribe } = await import("./streamsSocket");
    vi.mocked(subscribe).mockClear();

    const filter: StreamFilter = {
      recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    };
    const onUpdate = vi.fn();
    const { unmount } = renderHook(() =>
      useStreamSubscription({ filter, onUpdate, enabled: false }),
    );

    expect(vi.mocked(subscribe)).not.toHaveBeenCalled();
    unmount();
  });

  it("unsubscribes on unmount", () => {
    const filter: StreamFilter = {
      recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    };
    const onUpdate = vi.fn();
    const { unmount } = renderHook(() =>
      useStreamSubscription({ filter, onUpdate }),
    );

    expect(state.subscribers).toHaveLength(1);
    unmount();
    expect(state.subscribers).toHaveLength(0);
  });

  it("re-subscribes when accountContextVersion changes", async () => {
    const { subscribe } = await import("./streamsSocket");
    vi.mocked(subscribe).mockClear();

    const filter: StreamFilter = {
      recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    };
    const onUpdate = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ version }) =>
        useStreamSubscription({ filter, onUpdate, accountContextVersion: version }),
      { initialProps: { version: 0 } },
    );

    expect(vi.mocked(subscribe)).toHaveBeenCalledOnce();

    rerender({ version: 1 });

    expect(vi.mocked(subscribe)).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("throttles live-region announce calls during bursts", () => {
    const filter: StreamFilter = {
      recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    };
    const onUpdate = vi.fn();
    const announce = vi.fn();
    const { unmount } = renderHook(() =>
      useStreamSubscription({ filter, onUpdate, announce }),
    );

    // Fire 5 updates in rapid succession.
    act(() => {
      simulateUpdate();
      simulateUpdate();
      simulateUpdate();
      simulateUpdate();
      simulateUpdate();
    });

    // Only the first update within the throttle window should announce.
    expect(announce).toHaveBeenCalledOnce();

    // After the throttle window expires, the next update should announce again.
    act(() => {
      vi.advanceTimersByTime(ANNOUNCE_THROTTLE_MS + 50);
      simulateUpdate();
    });

    expect(announce).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("uses the latest onUpdate callback without re-subscribing", async () => {
    const { subscribe } = await import("./streamsSocket");
    vi.mocked(subscribe).mockClear();

    const filter: StreamFilter = {
      recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P",
    };
    const cb1 = vi.fn();
    const cb2 = vi.fn();

    const { rerender, unmount } = renderHook(
      ({ cb }) => useStreamSubscription({ filter, onUpdate: cb }),
      { initialProps: { cb: cb1 } },
    );

    // Should have subscribed exactly once.
    expect(vi.mocked(subscribe)).toHaveBeenCalledOnce();

    // Switch callback without changing the filter.
    rerender({ cb: cb2 });

    // Still only one subscription (filter and accountContextVersion unchanged).
    expect(vi.mocked(subscribe)).toHaveBeenCalledOnce();

    // The new callback should be called, not the old one.
    act(() => simulateUpdate());

    expect(cb1).not.toHaveBeenCalled();
    expect(cb2).toHaveBeenCalledOnce();
    unmount();
  });

  it("re-subscribes when filter changes (stream_id filter)", async () => {
    const { subscribe } = await import("./streamsSocket");
    vi.mocked(subscribe).mockClear();

    const onUpdate = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ streamId }) =>
        useStreamSubscription({ filter: { stream_id: streamId }, onUpdate }),
      { initialProps: { streamId: "STR-001" } },
    );

    expect(vi.mocked(subscribe)).toHaveBeenCalledOnce();

    rerender({ streamId: "STR-002" });

    expect(vi.mocked(subscribe)).toHaveBeenCalledTimes(2);
    unmount();
  });
});
