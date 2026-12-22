import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetLogSink, setLogSink, type LogEntry } from "../logger";
import { initWebVitals, ROUTE_PATTERNS } from "../webVitals";

function metricsFrom(logs: LogEntry[]) {
  return logs.map(({ metric, context }) => ({
    name: metric?.name,
    value: metric?.value,
    route: (context as { route?: string } | undefined)?.route,
  }));
}

type Entry = PerformanceEntry & {
  duration?: number;
  hadRecentInput?: boolean;
  interactionId?: number;
  value?: number;
};

class FakePerformanceObserver {
  static supportedEntryTypes = [
    "largest-contentful-paint",
    "layout-shift",
    "event",
  ];

  static instances: FakePerformanceObserver[] = [];

  constructor(private readonly callback: PerformanceObserverCallback) {
    FakePerformanceObserver.instances.push(this);
  }

  observe = vi.fn();
  disconnect = vi.fn();

  emit(entries: Entry[]): void {
    this.callback(
      { getEntries: () => entries } as PerformanceObserverEntryList,
      this as unknown as PerformanceObserver,
    );
  }
}

function entry(entryType: string, values: Partial<Entry>): Entry {
  return {
    entryType,
    name: "",
    startTime: 0,
    duration: 0,
    toJSON: () => ({}),
    ...values,
  };
}

describe("web vitals", () => {
  const originalVisibilityState = Object.getOwnPropertyDescriptor(
    document,
    "visibilityState",
  );

  afterEach(() => {
    resetLogSink();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    FakePerformanceObserver.instances = [];
    if (originalVisibilityState) {
      Object.defineProperty(
        document,
        "visibilityState",
        originalVisibilityState,
      );
    }
    window.history.replaceState({}, "", "/");
  });

  it("reports LCP, CLS, and INP once with a route template, excluding recent-input shifts", () => {
    const logs: LogEntry[] = [];
    setLogSink((log) => logs.push(log));
    vi.stubGlobal("PerformanceObserver", FakePerformanceObserver);
    vi.spyOn(Math, "random").mockReturnValue(0);
    window.history.replaceState({}, "", "/app/streams/GABC123?address=GSECRET");

    initWebVitals();

    const [lcpObserver, clsObserver, eventObserver] =
      FakePerformanceObserver.instances;
    lcpObserver.emit([entry("largest-contentful-paint", { startTime: 1200 })]);
    clsObserver.emit([
      entry("layout-shift", {
        startTime: 100,
        value: 0.1,
        hadRecentInput: false,
      }),
      entry("layout-shift", {
        startTime: 200,
        value: 0.9,
        hadRecentInput: true,
      }),
      entry("layout-shift", {
        startTime: 300,
        value: 0.2,
        hadRecentInput: false,
      }),
    ]);
    eventObserver.emit([
      entry("event", { interactionId: 1, duration: 80 }),
      entry("event", { interactionId: 1, duration: 120 }),
      entry("event", { interactionId: 2, duration: 50 }),
    ]);

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));

    expect(metricsFrom(logs)).toMatchObject([
      { name: "LCP", value: 1200, route: "/app/streams/:streamId" },
      { name: "CLS", route: "/app/streams/:streamId" },
      { name: "INP", value: 120, route: "/app/streams/:streamId" },
    ]);
    expect(logs[1].metric?.value).toBeCloseTo(0.3);
    expect(JSON.stringify(logs)).not.toContain("GABC123");
    expect(JSON.stringify(logs)).not.toContain("GSECRET");
    expect(
      FakePerformanceObserver.instances.every(
        ({ disconnect }) => disconnect.mock.calls.length === 1,
      ),
    ).toBe(true);
  });

  it("does not observe an unsampled page", () => {
    vi.stubGlobal("PerformanceObserver", FakePerformanceObserver);
    vi.spyOn(Math, "random").mockReturnValue(0.5);

    initWebVitals();

    expect(FakePerformanceObserver.instances).toHaveLength(0);
  });

  it("reports zero CLS when no qualifying shifts occur", () => {
    const logs: LogEntry[] = [];
    setLogSink((log) => logs.push(log));
    vi.stubGlobal("PerformanceObserver", FakePerformanceObserver);
    vi.spyOn(Math, "random").mockReturnValue(0);

    initWebVitals();
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(metricsFrom(logs)).toContainEqual({
      name: "CLS",
      value: 0,
      route: "/",
    });
  });

  it("attributes metrics to the route active when each entry arrives", () => {
    const logs: LogEntry[] = [];
    setLogSink((log) => logs.push(log));
    vi.stubGlobal("PerformanceObserver", FakePerformanceObserver);
    vi.spyOn(Math, "random").mockReturnValue(0);
    window.history.replaceState({}, "", "/app/streams/GABC123");

    initWebVitals();

    const [lcpObserver, clsObserver, eventObserver] =
      FakePerformanceObserver.instances;

    lcpObserver.emit([entry("largest-contentful-paint", { startTime: 1200 })]);
    clsObserver.emit([
      entry("layout-shift", {
        startTime: 100,
        value: 0.1,
        hadRecentInput: false,
      }),
    ]);
    eventObserver.emit([entry("event", { interactionId: 1, duration: 80 })]);

    window.history.replaceState({}, "", "/app/treasurypage");
    lcpObserver.emit([entry("largest-contentful-paint", { startTime: 1500 })]);
    clsObserver.emit([
      entry("layout-shift", {
        startTime: 2000,
        value: 0.2,
        hadRecentInput: false,
      }),
    ]);
    eventObserver.emit([entry("event", { interactionId: 2, duration: 160 })]);

    window.history.replaceState({}, "", "/app/recipient");
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));

    expect(metricsFrom(logs)).toEqual([
      { name: "LCP", value: 1500, route: "/app/treasurypage" },
      { name: "CLS", value: 0.1, route: "/app/streams/:streamId" },
      { name: "CLS", value: 0.2, route: "/app/treasurypage" },
      { name: "INP", value: 80, route: "/app/streams/:streamId" },
      { name: "INP", value: 160, route: "/app/treasurypage" },
    ]);
  });

  it("keeps ROUTE_PATTERNS in sync with App.tsx routes", () => {
    const appSource = readFileSync(
      resolve(process.cwd(), "src/App.tsx"),
      "utf8",
    );
    const appRoutes = [...appSource.matchAll(/path="([^"]+)"/g)]
      .map(([, path]) => path)
      .filter((path) => path !== "*")
      .map((path) => (path.startsWith("/") ? path : `/app/${path}`));

    expect([...new Set(appRoutes)].sort()).toEqual([...ROUTE_PATTERNS].sort());
  });

  it("is a no-op when PerformanceObserver is unavailable", () => {
    vi.stubGlobal("PerformanceObserver", undefined);
    vi.spyOn(Math, "random").mockReturnValue(0);

    expect(() => initWebVitals()).not.toThrow();
  });
});
