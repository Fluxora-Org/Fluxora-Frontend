import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addLogSink,
  logger,
  resetLogSink,
  setLogSink,
  type LogEntry,
  type MetricEntry,
} from "../logger";

describe("logger", () => {
  afterEach(() => {
    resetLogSink();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("routes all supported levels through the configured sink", () => {
    const entries: LogEntry[] = [];
    setLogSink((entry) => entries.push(entry));

    logger.debug("debug message");
    logger.info("info message");
    logger.warn("warning message");
    logger.error("error message");

    expect(entries.map(({ level }) => level)).toEqual([
      "debug",
      "info",
      "warn",
      "error",
    ]);
    expect(entries.every(({ timestamp }) => timestamp.length > 0)).toBe(true);
  });

  it("dispatches errors to the browser boundary by default", () => {
    const handler = vi.fn();
    window.addEventListener("fluxora:log", handler);

    logger.error("Unable to restore session");

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.objectContaining({
          level: "error",
          message: "Unable to restore session",
        }),
      }),
    );
    window.removeEventListener("fluxora:log", handler);
  });

  it("dispatches metrics to the browser boundary by default", () => {
    const handler = vi.fn();
    window.addEventListener("fluxora:metric", handler);

    logger.metric("LCP", 1200, { route: "/app" });

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        detail: expect.objectContaining({
          name: "LCP",
          value: 1200,
          context: { route: "/app" },
        }),
      }),
    );
    const detail = handler.mock.calls[0][0].detail as MetricEntry;
    expect(detail.timestamp.length).toBeGreaterThan(0);
    window.removeEventListener("fluxora:metric", handler);
  });

  it("emits metrics in production even when no log level is configured", async () => {
    vi.stubEnv("PROD", true);
    vi.stubEnv("VITE_LOG_LEVEL", "");
    vi.resetModules();
    const {
      logger: prodLogger,
      resetLogSink: resetProdSink,
      setLogSink: setProdSink,
    } = await import("../logger");
    const entries: LogEntry[] = [];
    setProdSink((entry) => entries.push(entry));

    prodLogger.info("filtered out");
    prodLogger.metric("INP", 80, { route: "/app" });

    expect(entries.filter((entry) => !entry.metric)).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0].metric).toEqual({ name: "INP", value: 80 });
    expect(entries[0].context).toEqual({ route: "/app" });
    resetProdSink();
  it("forwards entries to additional sinks and isolates failing sinks", () => {
    const primary: LogEntry[] = [];
    setLogSink((entry) => primary.push(entry));

    const extra = vi.fn();
    const broken = vi.fn(() => {
      throw new Error("sink down");
    });
    const removeExtra = addLogSink(extra);
    addLogSink(broken);

    logger.error("composed message", { component: "test" });

    expect(primary).toHaveLength(1);
    expect(extra).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "error",
        message: "composed message",
      }),
    );
    expect(broken).toHaveBeenCalledTimes(1);

    removeExtra();
    logger.error("after removal");
    expect(extra).toHaveBeenCalledTimes(1);
    expect(primary).toHaveLength(2);
  });
});