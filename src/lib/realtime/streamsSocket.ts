/**
 * Singleton WebSocket connection manager for the Fluxora streams real-time hub.
 *
 * The backend exposes a WebSocket endpoint at `/ws/streams` (Fluxora-Backend
 * src/ws/hub.ts). Clients subscribe to a filter, receive `stream_update` or
 * `stream_update_batch` frames as streams change, and may send a `replay`
 * message to replay events since a last-seen event ID.
 *
 * ### Design
 *
 * - **Singleton**: one WebSocket per browser tab, shared via ref-counting.
 *   The connection opens when the first subscriber registers and closes when
 *   the last one unsubscribes.
 * - **Ref-counted subscriptions**: each call to {@link subscribe} returns an
 *   unsubscribe function; the socket stays open only while `refCount > 0`.
 * - **Heartbeat / idle detection**: a ping is sent every
 *   {@link HEARTBEAT_INTERVAL_MS}. If no pong arrives within
 *   {@link HEARTBEAT_TIMEOUT_MS} the connection is considered stale and torn
 *   down so the reconnect loop takes over.
 * - **Exponential reconnect**: on close the manager waits
 *   `baseDelay * 2^attempt` (capped at {@link MAX_RECONNECT_DELAY_MS}) before
 *   reopening. The counter resets once the connection has been stable for
 *   {@link RECONNECT_RESET_STABLE_MS}.
 * - **Replay on reconnect**: each active filter tracks the most-recently-seen
 *   event ID. After reconnect the manager re-subscribes and sends a `replay`
 *   message so missed events are delivered without a full HTTP refetch.
 * - **Message size cap**: messages above {@link MAX_INBOUND_BYTES} are dropped
 *   with a warning rather than parsed, mirroring the backend's own handshake
 *   size limit.
 * - **Malformed frame handling**: JSON parse failures and unrecognised frame
 *   types are logged and silently ignored; they never crash the page.
 *
 * @module
 */

import { normalizeStreamRecord } from "../../data/streamRecords";
import { logger } from "../logger";

// ── Constants ─────────────────────────────────────────────────────────────────

/** Maximum byte length of an inbound text frame. */
export const MAX_INBOUND_BYTES = 65_536; // 64 KiB

/** Milliseconds between client-side heartbeat pings. */
export const HEARTBEAT_INTERVAL_MS = 30_000;

/** Milliseconds the client waits for a pong before tearing down. */
export const HEARTBEAT_TIMEOUT_MS = 10_000;

/** Base delay (ms) before the first reconnect attempt. */
export const RECONNECT_BASE_DELAY_MS = 1_000;

/** Upper cap on reconnect delay (ms). */
export const MAX_RECONNECT_DELAY_MS = 30_000;

/**
 * How long (ms) the connection must stay open before the reconnect attempt
 * counter resets to 0.
 */
export const RECONNECT_RESET_STABLE_MS = 60_000;

// ── Types ─────────────────────────────────────────────────────────────────────

/** Filter used to scope a subscription. */
export type StreamFilter =
  | { recipient_address: string }
  | { stream_id: string };

/** A single normalised stream update delivered to subscribers. */
export interface StreamUpdate {
  stream: ReturnType<typeof normalizeStreamRecord>;
  eventId?: string;
}

/** Callback type for subscription listeners. */
export type StreamUpdateCallback = (update: StreamUpdate) => void;

/** Internal subscription entry. */
interface SubscriptionEntry {
  filter: StreamFilter;
  callback: StreamUpdateCallback;
  /** Most recently seen event ID for this subscription (used for replay). */
  lastEventId: string | undefined;
}

/** Wire frame types emitted by the backend. */
type WireFrame =
  | { type: "stream_update"; data: unknown; event_id?: string }
  | { type: "stream_update_batch"; events: Array<{ data: unknown; event_id?: string }> }
  | { type: "pong" }
  | { type: string };

// ── WS URL derivation ─────────────────────────────────────────────────────────

/**
 * Derives the WebSocket base URL from `VITE_API_URL`. An `http://` origin
 * becomes `ws://` and `https://` becomes `wss://` so the socket connects to
 * the same host as the REST API.
 *
 * Returns `null` when the API URL is not configured (demo/mock mode).
 */
export function deriveWsBaseUrl(apiUrl: string | null): string | null {
  if (!apiUrl) return null;
  try {
    const u = new URL(apiUrl);
    u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
    // Strip trailing slash so path joins are predictable.
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

// ── Singleton state ───────────────────────────────────────────────────────────

let ws: WebSocket | null = null;
let refCount = 0;
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
let heartbeatTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
let connectedAt: number | null = null;

/** Map from a stable string key to the subscription entry. */
const subscriptions = new Map<string, SubscriptionEntry>();

/** Counter for generating unique subscription keys. */
let keyCounter = 0;

// ── Helpers ───────────────────────────────────────────────────────────────────

function filterKey(filter: StreamFilter): string {
  if ("recipient_address" in filter) return `r:${filter.recipient_address}`;
  return `s:${filter.stream_id}`;
}

function filterMatches(filter: StreamFilter, update: StreamUpdate): boolean {
  const stream = update.stream;
  if ("recipient_address" in filter) {
    return stream.recipientAddress === filter.recipient_address;
  }
  return stream.id === filter.stream_id || stream.onChainStreamId === filter.stream_id;
}

function getToken(): string | null {
  // The session token is expected to be stored in sessionStorage under the key
  // used by the wallet provider. This keeps the socket URL derivation
  // consistent with the REST API auth flow.
  try {
    return sessionStorage.getItem("fluxora_session_token");
  } catch {
    return null;
  }
}

function buildWsUrl(): string | null {
  // Read the API URL at call time (not at module load) so test env stubs apply.
  const rawApiUrl =
    typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL
      ? (import.meta.env.VITE_API_URL as string).trim()
      : null;
  const base = deriveWsBaseUrl(rawApiUrl || null);
  if (!base) return null;
  const url = `${base}/ws/streams`;
  const token = getToken();
  if (token) {
    return `${url}?token=${encodeURIComponent(token)}`;
  }
  return url;
}

// ── Heartbeat ─────────────────────────────────────────────────────────────────

function clearHeartbeat(): void {
  if (heartbeatTimer !== null) {
    clearTimeout(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (heartbeatTimeoutTimer !== null) {
    clearTimeout(heartbeatTimeoutTimer);
    heartbeatTimeoutTimer = null;
  }
}

function scheduleHeartbeat(): void {
  clearHeartbeat();
  heartbeatTimer = setTimeout(() => {
    heartbeatTimer = null;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: "ping" }));
    } catch {
      // If the send fails the onclose handler will fire.
      return;
    }
    heartbeatTimeoutTimer = setTimeout(() => {
      heartbeatTimeoutTimer = null;
      logger.warn("[streamsSocket] Heartbeat timeout — tearing down connection");
      teardown(/* reconnect */ true);
    }, HEARTBEAT_TIMEOUT_MS);
  }, HEARTBEAT_INTERVAL_MS);
}

function resetHeartbeat(): void {
  // Called on any inbound frame including pong.
  scheduleHeartbeat();
}

// ── Frame dispatch ────────────────────────────────────────────────────────────

function dispatchUpdate(raw: unknown, eventId?: string): void {
  const record = normalizeStreamRecord(raw);
  const update: StreamUpdate = { stream: record, eventId };

  for (const [, entry] of subscriptions) {
    if (!filterMatches(entry.filter, update)) continue;
    // Advance the per-subscription last-seen event ID.
    if (eventId !== undefined) entry.lastEventId = eventId;
    try {
      entry.callback(update);
    } catch (err) {
      logger.warn("[streamsSocket] Subscriber callback threw", err);
    }
  }
}

function handleMessage(event: MessageEvent): void {
  resetHeartbeat();

  const { data: raw } = event;
  if (typeof raw !== "string") {
    logger.warn("[streamsSocket] Ignoring non-string message frame");
    return;
  }

  // Inbound message size cap.
  const byteLength = new TextEncoder().encode(raw).byteLength;
  if (byteLength > MAX_INBOUND_BYTES) {
    logger.warn(
      `[streamsSocket] Dropping oversized message frame (${byteLength} bytes > ${MAX_INBOUND_BYTES})`,
    );
    return;
  }

  let frame: WireFrame;
  try {
    frame = JSON.parse(raw) as WireFrame;
  } catch {
    logger.warn("[streamsSocket] Ignoring malformed JSON frame", { raw: raw.slice(0, 200) });
    return;
  }

  if (!frame || typeof frame.type !== "string") {
    logger.warn("[streamsSocket] Ignoring frame with missing type", { frame });
    return;
  }

  switch (frame.type) {
    case "pong":
      // Heartbeat acknowledged; the timer reset was already applied.
      break;

    case "stream_update": {
      const f = frame as { type: "stream_update"; data: unknown; event_id?: string };
      if (f.data === undefined || f.data === null) {
        logger.warn("[streamsSocket] stream_update frame missing data field");
        return;
      }
      dispatchUpdate(f.data, f.event_id);
      break;
    }

    case "stream_update_batch": {
      const f = frame as { type: "stream_update_batch"; events?: unknown };
      if (!Array.isArray(f.events)) {
        logger.warn("[streamsSocket] stream_update_batch frame missing events array");
        return;
      }
      for (const evt of f.events as Array<{ data?: unknown; event_id?: string }>) {
        if (evt == null || typeof evt !== "object" || evt.data == null) {
          logger.warn("[streamsSocket] Skipping malformed event in batch", evt);
          continue;
        }
        dispatchUpdate(evt.data, evt.event_id);
      }
      break;
    }

    default:
      // Unknown frame types are silently ignored per spec.
      logger.warn(`[streamsSocket] Ignoring unknown frame type: ${frame.type}`);
  }
}

// ── Reconnect ─────────────────────────────────────────────────────────────────

function reconnectDelay(): number {
  return Math.min(
    RECONNECT_BASE_DELAY_MS * 2 ** reconnectAttempt,
    MAX_RECONNECT_DELAY_MS,
  );
}

function scheduleReconnect(): void {
  if (reconnectTimer !== null) return; // already scheduled
  if (refCount === 0) return; // no active subscribers
  const delay = reconnectDelay();
  reconnectAttempt += 1;
  logger.info(`[streamsSocket] Reconnecting in ${delay}ms (attempt ${reconnectAttempt})`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (refCount > 0) connect();
  }, delay);
}

// ── Connection lifecycle ──────────────────────────────────────────────────────

function sendSubscribeAll(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const seen = new Map<string, SubscriptionEntry>();
  for (const [, entry] of subscriptions) {
    const key = filterKey(entry.filter);
    if (!seen.has(key)) {
      seen.set(key, entry);
    }
  }
  for (const [, entry] of seen) {
    const msg: Record<string, unknown> = { type: "subscribe", filter: entry.filter };
    // If we have a last-seen event ID immediately send a replay request too.
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // onclose will handle
    }
    if (entry.lastEventId !== undefined) {
      try {
        ws.send(
          JSON.stringify({
            type: "replay",
            filter: entry.filter,
            since: entry.lastEventId,
          }),
        );
      } catch {
        // onclose will handle
      }
    }
  }
}

export function connect(): void {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const url = buildWsUrl();
  if (!url) {
    // No API URL configured (demo/mock mode) — do nothing.
    return;
  }

  let socket: WebSocket;
  try {
    socket = new WebSocket(url);
  } catch (err) {
    logger.error("[streamsSocket] Failed to construct WebSocket", err);
    scheduleReconnect();
    return;
  }

  ws = socket;
  connectedAt = null;

  socket.addEventListener("open", () => {
    connectedAt = Date.now();
    // Reset attempt counter only after the connection has been stable long enough.
    setTimeout(() => {
      if (connectedAt !== null && Date.now() - connectedAt >= RECONNECT_RESET_STABLE_MS) {
        reconnectAttempt = 0;
      }
    }, RECONNECT_RESET_STABLE_MS);

    scheduleHeartbeat();
    sendSubscribeAll();
  });

  socket.addEventListener("message", handleMessage);

  socket.addEventListener("error", () => {
    // onclose will fire next; just log here.
    logger.warn("[streamsSocket] WebSocket error");
  });

  socket.addEventListener("close", (event) => {
    if (ws === socket) ws = null;
    clearHeartbeat();
    connectedAt = null;
    logger.info(`[streamsSocket] Connection closed (code=${event.code})`);
    if (refCount > 0) {
      scheduleReconnect();
    }
  });
}

function teardown(reconnectAfter: boolean): void {
  clearHeartbeat();
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    const socket = ws;
    ws = null;
    try {
      socket.close();
    } catch {
      // already closed
    }
  }
  if (reconnectAfter && refCount > 0) {
    scheduleReconnect();
  }
}

// ── Subscription public API ───────────────────────────────────────────────────

/**
 * Subscribe to real-time updates for a given filter.
 *
 * Returns an unsubscribe function. When the last subscriber unsubscribes the
 * WebSocket connection is closed. On reconnect the manager automatically
 * re-subscribes all active filters and replays missed events from the
 * last-seen event ID.
 *
 * @param filter - Either `{ recipient_address }` or `{ stream_id }`.
 * @param callback - Called for each matching stream update frame.
 * @returns Unsubscribe function.
 */
export function subscribe(
  filter: StreamFilter,
  callback: StreamUpdateCallback,
): () => void {
  const key = `${++keyCounter}`;
  subscriptions.set(key, { filter, callback, lastEventId: undefined });
  refCount += 1;

  // Send a subscribe message if the socket is already open.
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify({ type: "subscribe", filter }));
    } catch {
      // onclose will handle
    }
  } else {
    // Open the connection if not already open/connecting.
    connect();
  }

  return () => {
    if (!subscriptions.has(key)) return; // already unsubscribed
    subscriptions.delete(key);
    refCount -= 1;

    // Send unsubscribe only if no other subscription uses the same filter.
    const stillNeeded = Array.from(subscriptions.values()).some(
      (e) => filterKey(e.filter) === filterKey(filter),
    );

    if (!stillNeeded && ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: "unsubscribe", filter }));
      } catch {
        // ignore
      }
    }

    if (refCount === 0) {
      teardown(/* reconnectAfter */ false);
    }
  };
}

// ── Test-only escape hatch ────────────────────────────────────────────────────

/**
 * Reset all singleton state. Only intended for unit tests.
 */
export function _resetForTests(): void {
  teardown(false);
  subscriptions.clear();
  refCount = 0;
  reconnectAttempt = 0;
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  keyCounter = 0;
}

/**
 * Expose the current active WebSocket for test assertions.
 * @internal
 */
export function _getSocket(): WebSocket | null {
  return ws;
}
