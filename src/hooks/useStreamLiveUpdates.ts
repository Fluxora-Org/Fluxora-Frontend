import { useEffect, useRef, useState } from "react";
import { config } from "../lib/config";
import { normalizeStreamRecord, validateStreamRecord, type StreamRecord } from "../data/streamRecords";
import { useOnlineStatus } from "./useOnlineStatus";

export type StreamLiveStatus = "connecting" | "live" | "offline" | "paused";

interface StreamUpdateEnvelope {
  type?: string;
  eventId?: string | number;
  data?: unknown;
  stream?: unknown;
}

interface Options {
  streamId?: string;
  enabled?: boolean;
  token?: string | null;
  onUpdate: (stream: StreamRecord) => void;
  onRefetch: () => void;
}

const TERMINAL_CLOSE_REASONS = new Set([
  "terminal",
  "completed",
  "cancelled",
  "canceled",
  "deleted",
  "closed",
  "stream_terminal",
]);

const BASE_RETRY_MS = 1000;
const MAX_RETRY_MS = 15000;
const MAX_SSE_ERRORS_BEFORE_POLL = 3;

function apiBase(): string {
  const raw = config.apiUrl ?? (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8787";
  return raw.endsWith("/") ? raw.slice(0, -1) : raw;
}

function buildUrl(path: string, params: Record<string, string | undefined>): string {
  const url = new URL(`${apiBase()}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }
  return url.toString();
}



export function parseEnvelope(raw: unknown): { stream?: StreamRecord; eventId?: string; staleCursor?: boolean; terminal?: boolean } | null {
  if (!raw || typeof raw !== "object") return null;
  const env = raw as StreamUpdateEnvelope & Record<string, unknown>;
  const type = typeof env.type === "string" ? env.type.toLowerCase() : "";
  if (
    type === "stream_update" &&
    (typeof env.streamId !== "string" ||
      typeof env.eventId !== "string" ||
      !("payload" in env))
  ) {
    return null;
  }
  const reason = typeof (env as { reason?: unknown }).reason === "string" ? String((env as { reason?: unknown }).reason).toLowerCase() : "";
  if (type === "stale_cursor" || reason === "stale_cursor" || type === "error" && reason.includes("stale")) {
    return { staleCursor: true };
  }
  if (type === "close" || type === "stream_close") {
    return { terminal: TERMINAL_CLOSE_REASONS.has(reason) };
  }
  if (TERMINAL_CLOSE_REASONS.has(reason)) return { terminal: true };

  const candidate =
    (env.data && typeof env.data === "object" && ("stream" in (env.data as object) ? (env.data as { stream?: unknown }).stream : env.data)) ??
    env.stream ??
    (type === "stream_update" || type === "stream.updated" || type === "" ? env.data : undefined);

  const eventIdRaw = env.eventId ?? (env.data as { eventId?: unknown } | undefined)?.eventId ?? (env as { id?: unknown }).id;
  const eventId = eventIdRaw === undefined || eventIdRaw === null ? undefined : String(eventIdRaw);

  if (!candidate || typeof candidate !== "object") {
    return eventId ? { eventId } : null;
  }
  const record = normalizeStreamRecord(candidate);
  const issues = validateStreamRecord(record);
  if (issues.length > 0) return { eventId };
  return { stream: record, eventId };
}

export function useStreamLiveUpdates({ streamId, enabled = true, token, onUpdate, onRefetch }: Options): {
  status: StreamLiveStatus;
  lastEventId: string | null;
} {
  const online = useOnlineStatus();
  const [status, setStatus] = useState<StreamLiveStatus>("connecting");
  const [lastEventId, setLastEventId] = useState<string | null>(null);
  const lastEventIdRef = useRef<string | null>(null);
  const onUpdateRef = useRef(onUpdate);
  const onRefetchRef = useRef(onRefetch);
  onUpdateRef.current = onUpdate;
  onRefetchRef.current = onRefetch;

  const advanceCursor = (id: string) => {
    if (id === lastEventIdRef.current) return;
    lastEventIdRef.current = id;
    setLastEventId(id);
  };

  const resetCursor = () => {
    lastEventIdRef.current = null;
    setLastEventId(null);
  };

  useEffect(() => {
    resetCursor();
  }, [streamId]);

  useEffect(() => {
    if (!enabled || !streamId) {
      setStatus("paused");
      return;
    }

    let disposed = false;
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    let retryTimer: number | null = null;
    let reconnectAttempt = 0;
    let sseErrors = 0;
    let mode: "sse" | "poll" = typeof EventSource === "undefined" ? "poll" : "sse";
    let stopped = false;
    let pollController: AbortController | null = null;

    const clearTimers = () => {
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      pollTimer = null;
      retryTimer = null;
    };

    const closeEs = () => {
      if (es) {
        es.close();
        es = null;
      }
    };

    const stop = (next: StreamLiveStatus = "paused") => {
      stopped = true;
      clearTimers();
      pollController?.abort();
      pollController = null;
      closeEs();
      if (!disposed) setStatus(next);
    };

    const scheduleReconnect = () => {
      if (disposed || stopped) return;
      const delay = Math.min(MAX_RETRY_MS, BASE_RETRY_MS * 2 ** reconnectAttempt);
      reconnectAttempt += 1;
      setStatus("connecting");
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (mode === "sse") openSse();
        else void pollOnce();
      }, delay);
    };

    const handlePayload = (raw: unknown, eventIdFromTransport?: string | null) => {
      const parsed = parseEnvelope(raw);
      const nextId = eventIdFromTransport || parsed?.eventId;
      if (nextId && nextId !== lastEventIdRef.current) {
        lastEventIdRef.current = nextId;
        setLastEventId(nextId);
      }
      if (!parsed) return;
      if (parsed.staleCursor) {
        resetCursor();
        onRefetchRef.current();
        return;
      }
      if (parsed.terminal) {
        stop("paused");
        return;
      }
      if (parsed.stream) {
        onUpdateRef.current(parsed.stream);
      } else if (nextId) {
        // partial/unknown payload but cursor advanced
        onRefetchRef.current();
      }
    };

    const openSse = () => {
      if (disposed || stopped || mode !== "sse") return;
      if (typeof EventSource === "undefined") {
        mode = "poll";
        void pollOnce();
        return;
      }
      closeEs();
      setStatus("connecting");
      const url = buildUrl(`/api/streams/${encodeURIComponent(streamId)}/events`, {
        token: token ?? undefined,
        since: lastEventIdRef.current ?? undefined,
      });
      const nextEs = new EventSource(url);
      es = nextEs;

      nextEs.onopen = () => {
        if (disposed || stopped) return;
        sseErrors = 0;
        reconnectAttempt = 0;
        setStatus("live");
      };

      nextEs.onmessage = (event) => {
        if (disposed || stopped) return;
        try {
          const raw = JSON.parse(event.data);
          handlePayload(raw, event.lastEventId || undefined);
        } catch {
          // ignore malformed event
        }
      };

      nextEs.addEventListener("stream_update", (event) => {
        if (disposed || stopped) return;
        const msg = event as MessageEvent<string>;
        try {
          handlePayload(JSON.parse(msg.data), msg.lastEventId || undefined);
        } catch {
          // ignore
        }
      });

      nextEs.addEventListener("close", (event) => {
        if (disposed || stopped) return;
        const msg = event as MessageEvent<string>;
        try {
          const parsed = JSON.parse(msg.data);
          const reason = typeof parsed?.reason === "string" ? parsed.reason.toLowerCase() : "";
          if (reason === "stale_cursor") {
            resetCursor();
            onRefetchRef.current();
            closeEs();
            scheduleReconnect();
            return;
          }
          if (TERMINAL_CLOSE_REASONS.has(reason)) {
            stop("paused");
            return;
          }
        } catch {
          // fall through
        }
        closeEs();
        scheduleReconnect();
      });

      nextEs.onerror = () => {
        if (disposed || stopped) return;
        closeEs();
        sseErrors += 1;
        if (sseErrors >= MAX_SSE_ERRORS_BEFORE_POLL) {
          mode = "poll";
          reconnectAttempt = 0;
          void pollOnce();
          return;
        }
        scheduleReconnect();
      };
    };

    const pollOnce = async () => {
      if (disposed || stopped || mode !== "poll") return;
      clearTimers();
      setStatus("connecting");
      pollController?.abort();
      pollController = new AbortController();
      const url = buildUrl(`/api/streams/${encodeURIComponent(streamId)}/poll`, {
        since: lastEventIdRef.current ?? undefined,
        timeout: "30000",
        token: token ?? undefined,
      });
      try {
        const res = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: pollController.signal,
        });
        if (disposed || stopped) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          stop("paused");
          return;
        }
        if (!res.ok) {
          scheduleReconnect();
          return;
        }
        const payload = await res.json();
        reconnectAttempt = 0;
        setStatus("live");
        const data = payload && typeof payload === "object" && "data" in payload ? (payload as { data: unknown }).data : payload;
        if (data !== null && data !== undefined) {
          handlePayload(data);
        }
        pollTimer = window.setTimeout(() => {
          pollTimer = null;
          void pollOnce();
        }, 0);
      } catch (err) {
        if (disposed || stopped) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        scheduleReconnect();
      }
    };

    const shouldPause = () => document.hidden || !online;

    const start = () => {
      if (disposed || stopped) return;
      if (shouldPause()) {
        clearTimers();
        pollController?.abort();
        pollController = null;
        closeEs();
        setStatus(online ? "paused" : "offline");
        return;
      }
      if (mode === "poll") void pollOnce();
      else openSse();
    };

    const handleVisibility = () => {
      if (disposed || stopped) return;
      if (shouldPause()) {
        clearTimers();
        pollController?.abort();
        pollController = null;
        closeEs();
        setStatus(online ? "paused" : "offline");
      } else {
        reconnectAttempt = 0;
        start();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    start();

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      stop("paused");
    };
  }, [enabled, online, streamId, token]);

  return { status: !enabled || !streamId ? "paused" : !online ? "offline" : status, lastEventId };
}
