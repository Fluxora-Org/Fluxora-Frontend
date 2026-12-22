/**
 * Unit tests for the streamsSocket singleton connection manager.
 *
 * Uses a FakeWebSocket that simulates open/close/message/error events so the
 * tests run synchronously in jsdom without hitting a real server.
 */

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import {
  subscribe,
  connect,
  _resetForTests,
  _getSocket,
  deriveWsBaseUrl,
  MAX_INBOUND_BYTES,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
} from "./streamsSocket";
import { normalizeStreamRecord } from "../../data/streamRecords";

// ── Fake WebSocket ────────────────────────────────────────────────────────────

type WSEventMap = {
  open: Event;
  message: MessageEvent;
  error: Event;
  close: CloseEvent;
};

class FakeWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  readyState: number = FakeWebSocket.CONNECTING;
  url: string;
  sent: string[] = [];
  closeCode?: number;

  /** All FakeWebSocket instances created during this test. */
  static instances: FakeWebSocket[] = [];

  constructor(url: string) {
    super();
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string): void {
    if (this.readyState !== FakeWebSocket.OPEN) {
      throw new Error("FakeWebSocket: send() called while not OPEN");
    }
    this.sent.push(data);
  }

  close(code?: number): void {
    this.closeCode = code;
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatchEvent(
      Object.assign(new Event("close"), { code: code ?? 1000, reason: "", wasClean: true }),
    );
  }

  /** Simulate the server accepting the connection. */
  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  /** Simulate the server sending a text frame. */
  receive(payload: unknown): void {
    const data = typeof payload === "string" ? payload : JSON.stringify(payload);
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  /** Simulate a network error. */
  error(): void {
    this.dispatchEvent(new Event("error"));
    this.readyState = FakeWebSocket.CLOSED;
    this.dispatchEvent(
      Object.assign(new Event("close"), { code: 1006, reason: "", wasClean: false }),
    );
  }
}

// ── Minimal valid StreamRecord payload ───────────────────────────────────────

const VALID_STREAM_PAYLOAD = {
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
};

const VALID_STREAM_PAYLOAD_2 = {
  ...VALID_STREAM_PAYLOAD,
  id: "STR-002",
  name: "Marketing Budget",
  recipientAddress: "GAKCKNSHLBUXVC44VW7M7YHRAIJSINKGK5UHTCU3VS645X7QAEJCH7WL",
};

// ── Setup / teardown ──────────────────────────────────────────────────────────

function latestSocket(): FakeWebSocket {
  const s = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  if (!s) throw new Error("No FakeWebSocket created");
  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubEnv("VITE_API_URL", "https://api.example.test");
  vi.stubEnv("VITE_USE_MOCKS", "false");

  // Provide a session token so the URL includes ?token=
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => (key === "fluxora_session_token" ? "tok123" : null),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    clear: vi.fn(),
  });

  _resetForTests();
});

afterEach(() => {
  _resetForTests();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ── deriveWsBaseUrl ───────────────────────────────────────────────────────────

describe("deriveWsBaseUrl", () => {
  it("converts https to wss", () => {
    expect(deriveWsBaseUrl("https://api.example.test")).toBe("wss://api.example.test");
  });

  it("converts http to ws", () => {
    expect(deriveWsBaseUrl("http://localhost:8787")).toBe("ws://localhost:8787");
  });

  it("strips trailing slash", () => {
    expect(deriveWsBaseUrl("https://api.example.test/")).toBe("wss://api.example.test");
  });

  it("returns null for null input", () => {
    expect(deriveWsBaseUrl(null)).toBeNull();
  });

  it("returns null for invalid URL", () => {
    expect(deriveWsBaseUrl("not-a-url")).toBeNull();
  });
});

// ── subscribe / unsubscribe ───────────────────────────────────────────────────

describe("subscribe and unsubscribe", () => {
  it("opens a WebSocket on first subscriber", () => {
    const unsub = subscribe({ recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" }, vi.fn());
    expect(FakeWebSocket.instances).toHaveLength(1);
    unsub();
  });

  it("includes the token in the WebSocket URL", () => {
    const unsub = subscribe({ recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" }, vi.fn());
    expect(latestSocket().url).toContain("?token=tok123");
    unsub();
  });

  it("sends subscribe message once socket is open", () => {
    const filter = { recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" };
    const unsub = subscribe(filter, vi.fn());
    latestSocket().open();

    expect(latestSocket().sent).toHaveLength(1);
    expect(JSON.parse(latestSocket().sent[0]!)).toMatchObject({
      type: "subscribe",
      filter,
    });
    unsub();
  });

  it("does not duplicate subscribe messages for the same filter", () => {
    const filter = { recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" };
    const unsub1 = subscribe(filter, vi.fn());
    const unsub2 = subscribe(filter, vi.fn());
    latestSocket().open();

    const subscribeMsgs = latestSocket().sent.filter(
      (s) => JSON.parse(s).type === "subscribe",
    );
    expect(subscribeMsgs).toHaveLength(1);
    unsub1();
    unsub2();
  });

  it("sends unsubscribe when last subscriber for a filter leaves", () => {
    const filter = { recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" };
    const unsub = subscribe(filter, vi.fn());
    latestSocket().open();

    unsub();

    const msgs = latestSocket().sent.map((s) => JSON.parse(s) as { type: string });
    expect(msgs.some((m) => m.type === "unsubscribe")).toBe(true);
  });

  it("does not send unsubscribe when a second subscriber for the same filter still exists", () => {
    const filter = { recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" };
    const unsub1 = subscribe(filter, vi.fn());
    const unsub2 = subscribe(filter, vi.fn());
    latestSocket().open();

    unsub1(); // leaves, but unsub2 still holds the filter

    const msgs = latestSocket().sent.map((s) => JSON.parse(s) as { type: string });
    expect(msgs.some((m) => m.type === "unsubscribe")).toBe(false);
    unsub2();
  });

  it("closes the socket when the last subscriber unsubscribes", () => {
    const unsub = subscribe(
      { recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" },
      vi.fn(),
    );
    latestSocket().open();
    unsub();
    expect(_getSocket()).toBeNull();
  });

  it("is idempotent: calling unsub twice does not throw", () => {
    const unsub = subscribe(
      { recipient_address: "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P" },
      vi.fn(),
    );
    latestSocket().open();
    unsub();
    expect(() => unsub()).not.toThrow();
  });
});

// ── stream_update frames ──────────────────────────────────────────────────────

describe("stream_update frames", () => {
  it("calls the subscriber callback with normalised StreamRecord", () => {
    const cb = vi.fn();
    const filter = { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress };
    const unsub = subscribe(filter, cb);
    const sock = latestSocket();
    sock.open();

    sock.receive({ type: "stream_update", data: VALID_STREAM_PAYLOAD });

    expect(cb).toHaveBeenCalledOnce();
    const { stream } = cb.mock.calls[0]![0] as { stream: ReturnType<typeof normalizeStreamRecord> };
    expect(stream.id).toBe("STR-001");
    expect(stream.status).toBe("Active");
    unsub();
  });

  it("does not call callback when filter does not match", () => {
    const cb = vi.fn();
    const filter = { recipient_address: "G" + "B".repeat(55) };
    const unsub = subscribe(filter, cb);
    const sock = latestSocket();
    sock.open();

    // The payload's recipientAddress is different from the filter.
    sock.receive({ type: "stream_update", data: VALID_STREAM_PAYLOAD });

    expect(cb).not.toHaveBeenCalled();
    unsub();
  });

  it("routes updates to the correct subscriber when two filters are active", () => {
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const filter1 = { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress };
    const filter2 = { recipient_address: VALID_STREAM_PAYLOAD_2.recipientAddress };

    const unsub1 = subscribe(filter1, cb1);
    const unsub2 = subscribe(filter2, cb2);
    const sock = latestSocket();
    sock.open();

    sock.receive({ type: "stream_update", data: VALID_STREAM_PAYLOAD });
    expect(cb1).toHaveBeenCalledOnce();
    expect(cb2).not.toHaveBeenCalled();

    sock.receive({ type: "stream_update", data: VALID_STREAM_PAYLOAD_2 });
    expect(cb1).toHaveBeenCalledOnce(); // still 1
    expect(cb2).toHaveBeenCalledOnce();

    unsub1();
    unsub2();
  });

  it("ignores stream_update frames missing data field", () => {
    const cb = vi.fn();
    const unsub = subscribe({ recipient_address: VALID_STREAM_PAYLOAD.recipientAddress }, cb);
    const sock = latestSocket();
    sock.open();

    sock.receive({ type: "stream_update" }); // no data
    expect(cb).not.toHaveBeenCalled();
    unsub();
  });
});

// ── stream_update_batch frames ────────────────────────────────────────────────

describe("stream_update_batch frames", () => {
  it("calls callback for each event in the batch", () => {
    const cb = vi.fn();
    const filter = { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress };
    const unsub = subscribe(filter, cb);
    const sock = latestSocket();
    sock.open();

    sock.receive({
      type: "stream_update_batch",
      events: [
        { data: VALID_STREAM_PAYLOAD, event_id: "evt-1" },
        { data: VALID_STREAM_PAYLOAD, event_id: "evt-2" },
      ],
    });

    expect(cb).toHaveBeenCalledTimes(2);
    unsub();
  });

  it("skips malformed events within a batch but processes the rest", () => {
    const cb = vi.fn();
    const filter = { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress };
    const unsub = subscribe(filter, cb);
    const sock = latestSocket();
    sock.open();

    sock.receive({
      type: "stream_update_batch",
      events: [
        null, // malformed
        { data: VALID_STREAM_PAYLOAD, event_id: "evt-3" },
      ],
    });

    expect(cb).toHaveBeenCalledOnce();
    unsub();
  });

  it("ignores batch frame with missing events array", () => {
    const cb = vi.fn();
    const unsub = subscribe({ recipient_address: VALID_STREAM_PAYLOAD.recipientAddress }, cb);
    const sock = latestSocket();
    sock.open();

    sock.receive({ type: "stream_update_batch" }); // no events array
    expect(cb).not.toHaveBeenCalled();
    unsub();
  });
});

// ── Malformed frame handling ──────────────────────────────────────────────────

describe("malformed frame handling", () => {
  it("ignores non-JSON text frames without throwing", () => {
    const cb = vi.fn();
    const unsub = subscribe({ recipient_address: VALID_STREAM_PAYLOAD.recipientAddress }, cb);
    const sock = latestSocket();
    sock.open();

    expect(() => sock.receive("this is not json")).not.toThrow();
    expect(cb).not.toHaveBeenCalled();
    unsub();
  });

  it("ignores frames missing the type field", () => {
    const cb = vi.fn();
    const unsub = subscribe({ recipient_address: VALID_STREAM_PAYLOAD.recipientAddress }, cb);
    const sock = latestSocket();
    sock.open();

    sock.receive({ notType: "stream_update", data: VALID_STREAM_PAYLOAD });
    expect(cb).not.toHaveBeenCalled();
    unsub();
  });

  it("ignores unknown frame types", () => {
    const cb = vi.fn();
    const unsub = subscribe({ recipient_address: VALID_STREAM_PAYLOAD.recipientAddress }, cb);
    const sock = latestSocket();
    sock.open();

    sock.receive({ type: "some_future_frame_type", payload: {} });
    expect(cb).not.toHaveBeenCalled();
    unsub();
  });

  it("drops oversized messages", () => {
    const cb = vi.fn();
    const unsub = subscribe({ recipient_address: VALID_STREAM_PAYLOAD.recipientAddress }, cb);
    const sock = latestSocket();
    sock.open();

    // Build a string that exceeds MAX_INBOUND_BYTES once UTF-8 encoded.
    const oversized = JSON.stringify({
      type: "stream_update",
      data: VALID_STREAM_PAYLOAD,
      padding: "x".repeat(MAX_INBOUND_BYTES + 1),
    });
    sock.receive(oversized);
    expect(cb).not.toHaveBeenCalled();
    unsub();
  });
});

// ── Reconnect + replay ────────────────────────────────────────────────────────

describe("reconnect and replay", () => {
  it("schedules a reconnect after the socket closes unexpectedly", () => {
    const unsub = subscribe(
      { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress },
      vi.fn(),
    );
    const sock = latestSocket();
    sock.open();
    sock.error(); // simulate network error → close

    // Before the reconnect timer fires there should be no new socket.
    expect(FakeWebSocket.instances).toHaveLength(1);

    // Advance past the first reconnect delay (base = 1000 ms, attempt 0 → 1000 ms).
    vi.advanceTimersByTime(1_100);
    expect(FakeWebSocket.instances).toHaveLength(2);
    unsub();
  });

  it("re-subscribes all active filters after reconnect", () => {
    const filter = { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress };
    const unsub = subscribe(filter, vi.fn());
    const sock = latestSocket();
    sock.open();
    sock.error();

    vi.advanceTimersByTime(1_100);
    const newSock = latestSocket();
    newSock.open();

    const subscribeMsgs = newSock.sent.filter(
      (s) => JSON.parse(s).type === "subscribe",
    );
    expect(subscribeMsgs.length).toBeGreaterThanOrEqual(1);
    unsub();
  });

  it("sends replay message if the subscription has a last-seen event ID", () => {
    const filter = { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress };
    const unsub = subscribe(filter, vi.fn());
    const sock = latestSocket();
    sock.open();

    // Deliver an event so the subscription records a last-seen event ID.
    sock.receive({
      type: "stream_update",
      data: VALID_STREAM_PAYLOAD,
      event_id: "evt-42",
    });

    // Trigger reconnect.
    sock.error();
    vi.advanceTimersByTime(1_100);
    const newSock = latestSocket();
    newSock.open();

    const replayMsg = newSock.sent.find((s) => JSON.parse(s).type === "replay");
    expect(replayMsg).toBeDefined();
    expect(JSON.parse(replayMsg!).since).toBe("evt-42");
    unsub();
  });

  it("does not reconnect after all subscribers have left", () => {
    const unsub = subscribe(
      { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress },
      vi.fn(),
    );
    const sock = latestSocket();
    sock.open();
    unsub(); // leaves before error

    // Simulate server closing the now-unreferenced socket.
    sock.error();
    vi.advanceTimersByTime(5_000);
    // Still only 1 socket total.
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

// ── Heartbeat ─────────────────────────────────────────────────────────────────

describe("heartbeat", () => {
  it("sends a ping after HEARTBEAT_INTERVAL_MS", () => {
    const unsub = subscribe(
      { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress },
      vi.fn(),
    );
    const sock = latestSocket();
    sock.open();
    // After subscribe message, advance to heartbeat time.
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS + 100);

    const pings = sock.sent.filter((s) => JSON.parse(s).type === "ping");
    expect(pings.length).toBeGreaterThanOrEqual(1);
    unsub();
  });

  it("tears down and reconnects if pong does not arrive", () => {
    const unsub = subscribe(
      { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress },
      vi.fn(),
    );
    const sock = latestSocket();
    sock.open();

    // Advance past heartbeat interval + timeout.
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS + HEARTBEAT_TIMEOUT_MS + 100);

    // The old socket should be gone and a reconnect timer should be pending.
    expect(_getSocket()).toBeNull();
    unsub();
  });

  it("resets the heartbeat timer on inbound pong", () => {
    const unsub = subscribe(
      { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress },
      vi.fn(),
    );
    const sock = latestSocket();
    sock.open();

    // Advance close to heartbeat time, then deliver a pong.
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS - 100);
    sock.receive({ type: "pong" });

    // Now advance past the original expected heartbeat time — the timer
    // should have been reset, so no ping should have been sent yet.
    vi.advanceTimersByTime(200);
    const pings = sock.sent.filter((s) => JSON.parse(s).type === "ping");
    // The ping should not have fired yet (timer reset).
    expect(pings.length).toBe(0);
    unsub();
  });
});

// ── No connection in mock/demo mode ──────────────────────────────────────────

describe("no connection when API URL is absent", () => {
  it("does not open a WebSocket when VITE_API_URL is unset", () => {
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_USE_MOCKS", "true");
    _resetForTests();

    const unsub = subscribe(
      { recipient_address: VALID_STREAM_PAYLOAD.recipientAddress },
      vi.fn(),
    );
    // No new socket should be created.
    expect(FakeWebSocket.instances).toHaveLength(0);
    unsub();
  });
});
