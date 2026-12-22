import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createLogTransport,
  initLogTransport,
  redactLogContext,
  redactLogEntry,
  stripQueryStrings,
  type LogTransport,
} from "../logTransport";
import type { LogEntry, LogLevel } from "../logger";

const ADDRESS = "GAEA6FQ5EQVTEOKAI5HFKXDDNJYXQ74GRWKJXIVJWC335ROM2PNODIMK";
const TX_HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const XDR = "AAAAAgAAAAD" + "x".repeat(90);
const ENDPOINT = "https://logs.example.test/ingest";

function makeEntry(
  level: LogLevel = "error",
  message = "boom",
  context?: unknown,
): LogEntry {
  return {
    level,
    message,
    context,
    timestamp: "2026-01-01T00:00:00.000Z",
  };
}

function okFetch() {
  return vi.fn(() =>
    Promise.resolve({ ok: true, status: 200 }),
  ) as unknown as typeof fetch;
}

function bodyOf(fetchImpl: typeof fetch, callIndex = 0): any {
  const call = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock
    .calls[callIndex];
  return JSON.parse((call[1] as RequestInit).body as string);
}

let transports: LogTransport[] = [];

function track(transport: LogTransport): LogTransport {
  transports.push(transport);
  return transport;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  transports.forEach((transport) => transport.stop());
  transports = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("logTransport redaction", () => {
  it("redacts addresses, hashes and XDR in messages and nested context", () => {
    const result = redactLogEntry(
      makeEntry("error", `transfer for ${ADDRESS} failed, tx ${TX_HASH}`, {
        nested: {
          from: ADDRESS,
          payload: XDR,
          url: `https://rpc.example.test/soroban?account=${ADDRESS}&x=1`,
        },
      }),
    );

    expect(result.message).not.toContain(ADDRESS);
    expect(result.message).not.toContain(TX_HASH);
    expect(result.message).toContain("[addr:");
    expect(result.message).toContain("[tx:");

    const context = result.context as any;
    expect(context.nested.from).toContain("[addr:");
    expect(context.nested.from).not.toContain(ADDRESS);
    expect(context.nested.payload).toContain("[xdr:");
    // Query strings are stripped before identifier redaction.
    expect(context.nested.url).toBe("https://rpc.example.test/soroban");
  });

  it("drops secret-bearing keys at any depth", () => {
    const context = redactLogContext({
      xdr: "raw-xdr",
      signedXdr: "signed",
      secret: "S...",
      pin: "1234",
      seed: "seed words",
      safe: { amount: 10, note: "ok" },
    }) as Record<string, any>;

    expect("xdr" in context).toBe(false);
    expect("signedXdr" in context).toBe(false);
    expect("secret" in context).toBe(false);
    expect("pin" in context).toBe(false);
    expect("seed" in context).toBe(false);
    expect(context.safe).toEqual({ amount: 10, note: "ok" });
  });

  it("walks arrays, caps string lengths and guards cycles", () => {
    const cyclic: Record<string, unknown> = {
      list: [ADDRESS, { hash: TX_HASH }],
      long: "y".repeat(2000),
    };
    cyclic.self = cyclic;

    const context = redactLogContext(cyclic) as any;

    expect(context.list[0]).toContain("[addr:");
    expect(context.list[1].hash).toContain("[tx:");
    expect(context.long.length).toBeLessThanOrEqual(520);
    expect(context.self).toBe("[circular]");
  });

  it("strips query strings without touching the rest of a URL", () => {
    expect(
      stripQueryStrings("GET https://api.example.test/streams?owner=abc&page=2 ok"),
    ).toBe("GET https://api.example.test/streams ok");
  });
});

describe("logTransport wiring", () => {
  it("is a no-op when VITE_LOG_ENDPOINT is unset", () => {
    expect(initLogTransport(undefined)).toBeNull();
    expect(initLogTransport(null)).toBeNull();
    expect(initLogTransport("")).toBeNull();
    expect(initLogTransport("   ")).toBeNull();
  });

  it("starts a transport when the endpoint is set", () => {
    const transport = initLogTransport(ENDPOINT, { fetchImpl: okFetch() });
    expect(transport).not.toBeNull();
    if (transport) track(transport);
  });

  it("flushes a batch as soon as maxBatch entries are queued", async () => {
    const fetchImpl = okFetch();
    const transport = track(
      createLogTransport({ endpoint: ENDPOINT, maxBatch: 2, fetchImpl }),
    );

    transport.push(makeEntry("error", "one"));
    expect(fetchImpl).not.toHaveBeenCalled();

    transport.push(makeEntry("error", "two"));
    await vi.advanceTimersByTimeAsync(1);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as unknown as { mock: { calls: any[][] } })
      .mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);

    const payload = bodyOf(fetchImpl);
    expect(payload.entries).toHaveLength(2);
    expect(payload.entries.map((entry: LogEntry) => entry.message)).toEqual([
      "one",
      "two",
    ]);
  });

  it("flushes on the interval", async () => {
    const fetchImpl = okFetch();
    const transport = track(
      createLogTransport({ endpoint: ENDPOINT, flushMs: 5000, fetchImpl }),
    );

    transport.push(makeEntry("error", "queued"));
    expect(fetchImpl).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(transport.pendingCount()).toBe(0);
  });

  it("sends queued entries via sendBeacon on pagehide", async () => {
    const beacon = vi.fn(() => true);
    const fetchImpl = okFetch();
    const transport = track(
      createLogTransport({ endpoint: ENDPOINT, beacon, fetchImpl }),
    );

    transport.push(makeEntry("error", "page is going away"));
    window.dispatchEvent(new Event("pagehide"));

    expect(beacon).toHaveBeenCalledTimes(1);
    expect(beacon.mock.calls[0][0]).toBe(ENDPOINT);
    // Reading the Blob relies on FileReader, which fake timers stall.
    vi.useRealTimers();
    const body = await (beacon.mock.calls[0][1] as Blob).text();
    expect(JSON.parse(body).entries[0].message).toBe("page is going away");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("drops the oldest entries on overflow and reports the drop count", async () => {
    const fetchImpl = okFetch();
    const transport = track(
      createLogTransport({
        endpoint: ENDPOINT,
        maxBatch: 100,
        maxQueue: 2,
        fetchImpl,
      }),
    );

    transport.push(makeEntry("error", "first"));
    transport.push(makeEntry("error", "second"));
    transport.push(makeEntry("error", "third"));

    expect(transport.pendingCount()).toBe(2);
    expect(transport.droppedCount()).toBe(1);

    await transport.flush();

    const payload = bodyOf(fetchImpl);
    expect(payload.dropped).toBe(1);
    expect(payload.entries.map((entry: LogEntry) => entry.message)).toEqual([
      "second",
      "third",
    ]);
    expect(transport.droppedCount()).toBe(0);
  });

  it("always sends errors and security-relevant warnings but samples the rest", async () => {
    const transport = track(
      createLogTransport({
        endpoint: ENDPOINT,
        sampleRate: 0,
        random: () => 0.99,
        fetchImpl: okFetch(),
      }),
    );

    transport.push(makeEntry("info", "cached streams loaded"));
    expect(transport.pendingCount()).toBe(0);

    transport.push(makeEntry("warn", "slow network"));
    expect(transport.pendingCount()).toBe(0);

    transport.push(makeEntry("error", "transaction failed"));
    expect(transport.pendingCount()).toBe(1);

    transport.push(makeEntry("warn", "CSP violation: blocked inline script"));
    expect(transport.pendingCount()).toBe(2);
  });

  it("backs off after a failed flush and retries later", async () => {
    const fetchImpl = vi.fn(() =>
      Promise.reject(new Error("network down")),
    ) as unknown as typeof fetch;
    const transport = track(
      createLogTransport({ endpoint: ENDPOINT, flushMs: 1000, fetchImpl }),
    );

    transport.push(makeEntry("error", "retry me"));
    await transport.flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(transport.pendingCount()).toBe(1);

    // Still inside the backoff window: no new request.
    await transport.flush();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);
    await transport.flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("stops sending and clears the queue when disabled", async () => {
    const fetchImpl = okFetch();
    const transport = track(
      createLogTransport({ endpoint: ENDPOINT, flushMs: 1000, fetchImpl }),
    );

    transport.push(makeEntry("error", "queued"));
    transport.setEnabled(false);

    expect(transport.isEnabled()).toBe(false);
    expect(transport.pendingCount()).toBe(0);

    transport.push(makeEntry("error", "ignored"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
