import { logger } from "./logger";

type VitalEntry = PerformanceEntry & {
  hadRecentInput?: boolean;
  interactionId?: number;
  value?: number;
};

type VitalName = "LCP" | "CLS" | "INP";

const SAMPLE_RATE = 0.1;
export const ROUTE_PATTERNS = [
  "/",
  "/dashboard",
  "/streams",
  "/streams/:streamId",
  "/landing",
  "/app",
  "/app/streams",
  "/app/streams/:streamId",
  "/app/recipient",
  "/app/treasurypage",
  "/app/error",
  "/app/empty-state-demo",
  "/app/component-gallery",
  "/connect-wallet",
  "/embed/streams/:streamId",
];

function getRoutePattern(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);

  for (const pattern of ROUTE_PATTERNS) {
    const patternSegments = pattern.split("/").filter(Boolean);
    if (
      patternSegments.length === segments.length &&
      patternSegments.every(
        (segment, index) =>
          segment.startsWith(":") || segment === segments[index],
      )
    ) {
      return pattern;
    }
  }

  return "/*";
}

function getInp(interactions: Map<number, number>): number | undefined {
  if (interactions.size === 0) return undefined;

  const durations = [...interactions.values()].sort((a, b) => a - b);
  const index =
    durations.length <= 50
      ? durations.length - 1
      : Math.ceil(durations.length * 0.98) - 1;
  return durations[index];
}

export function initWebVitals(): void {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof PerformanceObserver === "undefined" ||
    Math.random() >= SAMPLE_RATE
  ) {
    return;
  }

  const supportedTypes = PerformanceObserver.supportedEntryTypes;
  const entryTypes = [
    "largest-contentful-paint",
    "layout-shift",
    "event",
  ] as const;
  const canObserve = (type: (typeof entryTypes)[number]) =>
    !supportedTypes || supportedTypes.includes(type);

  if (!entryTypes.some(canObserve)) return;

  let lcp: { value: number; route: string } | undefined;
  const clsByRoute = new Map<
    string,
    {
      windowStart: number;
      lastShift: number;
      windowValue: number;
      max: number;
    }
  >();
  const interactionsByRoute = new Map<string, Map<number, number>>();
  const observers: PerformanceObserver[] = [];
  const currentRoute = () => getRoutePattern(window.location.pathname);
  let reported = false;
  const stopOnOptOut = (event: Event) => {
    const detail = (event as CustomEvent).detail as
      | { analytics_optout?: boolean }
      | undefined;
    if (!detail?.analytics_optout) return;
    observers.forEach((observer) => observer.disconnect());
  };
  window.addEventListener("fluxora:privacy-consent", stopOnOptOut);

  const observe = (
    type: (typeof entryTypes)[number],
    callback: (entries: PerformanceObserverEntryList) => void,
  ): boolean => {
    if (!canObserve(type)) return false;

    let observer: PerformanceObserver | undefined;
    try {
      observer = new PerformanceObserver((list) => callback(list));
      observer.observe({
        type,
        buffered: true,
        ...(type === "event" ? { durationThreshold: 16 } : {}),
      });
      observers.push(observer);
      return true;
    } catch {
      // Some engines expose PerformanceObserver but reject individual entry types.
      observer?.disconnect();
      return false;
    }
  };

  observe("largest-contentful-paint", (list) => {
    for (const entry of list.getEntries()) {
      lcp = { value: entry.startTime, route: currentRoute() };
    }
  });

  const observesLayoutShift = observe("layout-shift", (list) => {
    for (const rawEntry of list.getEntries()) {
      const entry = rawEntry as VitalEntry;
      if (entry.hadRecentInput || typeof entry.value !== "number") continue;

      const route = currentRoute();
      let state = clsByRoute.get(route);
      if (!state) {
        state = {
          windowStart: entry.startTime,
          lastShift: entry.startTime,
          windowValue: 0,
          max: 0,
        };
        clsByRoute.set(route, state);
      }

      if (
        state.windowValue === 0 ||
        entry.startTime - state.lastShift >= 1000 ||
        entry.startTime - state.windowStart > 5000
      ) {
        state.windowStart = entry.startTime;
        state.windowValue = 0;
      }

      state.windowValue += entry.value;
      state.lastShift = entry.startTime;
      state.max = Math.max(state.max, state.windowValue);
    }
  });

  observe("event", (list) => {
    for (const rawEntry of list.getEntries()) {
      const entry = rawEntry as VitalEntry;
      if (
        typeof entry.interactionId !== "number" ||
        entry.interactionId === 0 ||
        !Number.isFinite(entry.duration)
      ) {
        continue;
      }

      const route = currentRoute();
      let interactions = interactionsByRoute.get(route);
      if (!interactions) {
        interactions = new Map<number, number>();
        interactionsByRoute.set(route, interactions);
      }
      interactions.set(
        entry.interactionId,
        Math.max(interactions.get(entry.interactionId) ?? 0, entry.duration),
      );
    }
  });

  if (observers.length === 0) return;

  const report = () => {
    if (reported || document.visibilityState !== "hidden") return;
    reported = true;
    document.removeEventListener("visibilitychange", report);
    window.removeEventListener("fluxora:privacy-consent", stopOnOptOut);
    observers.forEach((observer) => observer.disconnect());

    const metrics: Array<[VitalName, number, string]> = [];
    if (lcp !== undefined) metrics.push(["LCP", lcp.value, lcp.route]);

    if (observesLayoutShift) {
      if (clsByRoute.size === 0) {
        metrics.push(["CLS", 0, currentRoute()]);
      } else {
        for (const [route, state] of clsByRoute) {
          metrics.push(["CLS", state.max, route]);
        }
      }
    }

    for (const [route, interactions] of interactionsByRoute) {
      const inp = getInp(interactions);
      if (inp !== undefined) metrics.push(["INP", inp, route]);
    }

    for (const [name, value, route] of metrics) {
      logger.metric(name, value, { route });
    }
  };

  document.addEventListener("visibilitychange", report);
}
