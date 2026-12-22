import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStreamLiveUpdates } from "../useStreamLiveUpdates";
import type { StreamRecord } from "../../data/streamRecords";

const stream: StreamRecord = {
  id: "STR-001",
  name: "Dev Grant - Alice",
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
  summary: "Core grant stream for protocol engineering.",
  health: "Healthy",
  healthNote: "Runway covers the remaining schedule.",
  auditNote: "No intervention required.",
  tags: ["Engineering"],
  timeline: [],
};

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static OPEN = 1;
  static CLOSED = 2;
  url: string;
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent<string>) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  private listeners = new Map<string, Set<(ev: MessageEvent<string>) => void>>();
  close = vi.fn(() => {
    this.readyState = FakeEventSource.CLOSED;
  });

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: MessageEvent<string>) => void) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(cb);
    this.listeners.set(type, set);
  }

  emitOpen() {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.(new Event("open"));
  }

  emitMessage(data: unknown, lastEventId = "") {
    this.onmessage?.({ data: JSON.stringify(data), lastEventId } as MessageEvent<string>);
  }

  emitNamed(type: string, data: unknown, lastEventId = "") {
    for (const cb of this.listeners.get(type) ?? []) {
      cb({ data: JSON.stringify(data), lastEventId } as MessageEvent<string>);
    }
  }

  emitError() {
    this.onerror?.(new Event("error"));
  }
}

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

describe("useStreamLiveUpdates", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource as unknown as typeof EventSource);
    setOnline(true);
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("applies stream_update events and tracks event id", async () => {
    const onUpdate = vi.fn();
    const onRefetch = vi.fn();
    const { result } = renderHook(() =>
      useStreamLiveUpdates({ streamId: "STR-001", token: "secret", onUpdate, onRefetch }),
    );

    const es = FakeEventSource.instances[0];
    expect(es.url).toContain("/api/streams/STR-001/events");
    expect(es.url).toContain("token=secret");
    act(() => es.emitOpen());
    expect(result.current.status).toBe("live");

    act(() => {
      es.emitNamed("stream_update", { type: "stream_update", eventId: "42", data: { stream: { ...stream, status: "Paused" } } }, "42");
    });

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate.mock.calls[0][0].status).toBe("Paused");
    expect(result.current.lastEventId).toBe("42");
    expect(onRefetch).not.toHaveBeenCalled();
  });

  it("refetches and resets cursor on stale cursor close", async () => {
    const onUpdate = vi.fn();
    const onRefetch = vi.fn();
    renderHook(() => useStreamLiveUpdates({ streamId: "STR-001", onUpdate, onRefetch }));
    const es = FakeEventSource.instances[0];
    act(() => es.emitOpen());
    act(() => es.emitNamed("stream_update", { eventId: "9", data: { stream } }, "9"));
    act(() => es.emitNamed("close", { type: "close", reason: "stale_cursor" }));

    expect(onRefetch).toHaveBeenCalledTimes(1);
  });

  it("stops reconnecting on terminal close reason", async () => {
    const onUpdate = vi.fn();
    const onRefetch = vi.fn();
    const { result } = renderHook(() => useStreamLiveUpdates({ streamId: "STR-001", onUpdate, onRefetch }));
    const es = FakeEventSource.instances[0];
    act(() => es.emitOpen());
    act(() => es.emitNamed("close", { type: "close", reason: "completed" }));

    expect(result.current.status).toBe("paused");
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    expect(FakeEventSource.instances.length).toBe(1);
  });

  it("falls back to long-poll when EventSource is missing", async () => {
    vi.stubGlobal("EventSource", undefined as unknown as typeof EventSource);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { eventId: "7", data: { stream: { ...stream, status: "Paused" } } } }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: null }) });
    vi.stubGlobal("fetch", fetchMock);
    const onUpdate = vi.fn();
    const onRefetch = vi.fn();

    renderHook(() => useStreamLiveUpdates({ streamId: "STR-001", onUpdate, onRefetch }));
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalled();
    const firstUrl = String(fetchMock.mock.calls[0][0]);
    expect(firstUrl).toContain("/api/streams/STR-001/poll");
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "Paused" }));
  });

  it("falls back to long-poll after repeated SSE errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: null }) });
    vi.stubGlobal("fetch", fetchMock);
    const onUpdate = vi.fn();
    const onRefetch = vi.fn();
    renderHook(() => useStreamLiveUpdates({ streamId: "STR-001", onUpdate, onRefetch }));

    for (let i = 0; i < 3; i++) {
      const es = FakeEventSource.instances[i];
      act(() => es.emitError());
      act(() => {
        vi.advanceTimersByTime(20000);
      });
    }

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalled();
  });

  it("pauses when tab hidden and resumes on visible", async () => {
    const onUpdate = vi.fn();
    const onRefetch = vi.fn();
    const { result } = renderHook(() => useStreamLiveUpdates({ streamId: "STR-001", onUpdate, onRefetch }));
    const es = FakeEventSource.instances[0];
    act(() => es.emitOpen());
    expect(result.current.status).toBe("live");

    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.status).toBe("paused");
    expect(es.close).toHaveBeenCalled();

    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(FakeEventSource.instances.length).toBeGreaterThan(1);
  });
});
