import { subscribe as subscribeToOptimisticChanges } from "../optimisticTransactions";

export const STREAM_UPDATED_EVENT = "fluxora:stream-updated";
export const STREAMS_UPDATED_EVENT = "fluxora:streams-updated";

const MAX_CACHE_ENTRIES = 100;
const DEFAULT_PUBLIC_FRESHNESS_MS = 2_000;
const MAX_PUBLIC_FRESHNESS_MS = 30_000;

export interface StreamCacheEntry<T> {
  apiBase: string;
  account: string | null;
  network: string | null;
  streamId: string;
  etag: string | null;
  cacheControl: string;
  fetchedAt: number;
  freshForMs: number;
  record: T;
}

export interface StreamCacheFetchResult<T> {
  record?: T;
  etag?: string | null;
  cacheControl?: string | null;
  notModified?: boolean;
}

type StreamFetcher<T> = (
  cached: StreamCacheEntry<T> | null,
  signal: AbortSignal,
) => Promise<StreamCacheFetchResult<T>>;

interface SharedRequest<T> {
  controller: AbortController;
  promise: Promise<T>;
  subscribers: number;
  settled: boolean;
}

const entries = new Map<string, StreamCacheEntry<unknown>>();
const inFlight = new Map<string, SharedRequest<unknown>>();
const contextListeners = new Set<() => void>();

let activeAccount: string | null = null;
let activeNetwork: string | null = null;
let contextGeneration = 0;

function createAbortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

function makeCacheKey(apiBase: string, streamId: string): string {
  return JSON.stringify([apiBase, activeAccount, activeNetwork, streamId]);
}

function getFreshnessMs(cacheControl: string | null): number | null {
  if (!cacheControl) return null;

  const directives = cacheControl
    .toLowerCase()
    .split(",")
    .map((directive) => directive.trim());

  if (
    !directives.includes("public") ||
    directives.includes("private") ||
    directives.includes("no-store")
  ) {
    return null;
  }

  if (directives.includes("no-cache")) return 0;

  const maxAge = directives.find((directive) => directive.startsWith("max-age="));
  if (maxAge) {
    const seconds = Number(maxAge.slice("max-age=".length).replace(/"/g, ""));
    if (!Number.isFinite(seconds) || seconds < 0) return 0;
    return Math.min(seconds * 1_000, MAX_PUBLIC_FRESHNESS_MS);
  }

  return DEFAULT_PUBLIC_FRESHNESS_MS;
}

function readEntry<T>(key: string): StreamCacheEntry<T> | null {
  const entry = entries.get(key);
  if (!entry) return null;

  entries.delete(key);
  entries.set(key, entry);
  return entry as StreamCacheEntry<T>;
}

function storeEntry<T>(key: string, entry: StreamCacheEntry<T>): void {
  entries.delete(key);
  entries.set(key, entry as StreamCacheEntry<unknown>);

  while (entries.size > MAX_CACHE_ENTRIES) {
    const oldestKey = entries.keys().next().value;
    if (oldestKey === undefined) break;
    entries.delete(oldestKey);
  }
}

function joinSharedRequest<T>(
  request: SharedRequest<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(createAbortError());

  request.subscribers += 1;

  return new Promise<T>((resolve, reject) => {
    let finished = false;

    const finish = (): boolean => {
      if (finished) return false;
      finished = true;
      signal?.removeEventListener("abort", handleAbort);
      request.subscribers -= 1;
      if (!request.settled && request.subscribers === 0) request.controller.abort();
      return true;
    };

    const handleAbort = (): void => {
      if (finish()) reject(createAbortError());
    };

    signal?.addEventListener("abort", handleAbort, { once: true });
    if (signal?.aborted) {
      handleAbort();
      return;
    }

    request.promise.then(
      (value) => {
        if (finish()) resolve(value);
      },
      (error: unknown) => {
        if (finish()) reject(error);
      },
    );
  });
}

/**
 * Reads a single stream through an account/network-scoped LRU and a shared
 * in-flight request. A caller abort detaches only that caller; the underlying
 * request is cancelled only after every subscriber has detached.
 */
export function getOrFetchCachedStream<T>(
  apiBase: string,
  streamId: string,
  signal: AbortSignal | undefined,
  fetcher: StreamFetcher<T>,
): Promise<T> {
  if (signal?.aborted) return Promise.reject(createAbortError());

  const key = makeCacheKey(apiBase, streamId);
  const cached = readEntry<T>(key);
  if (
    cached &&
    cached.freshForMs > 0 &&
    Date.now() - cached.fetchedAt < cached.freshForMs
  ) {
    return Promise.resolve(cached.record);
  }

  const generationAtStart = contextGeneration;
  const requestKey = key + ":" + String(generationAtStart);
  let request = inFlight.get(requestKey) as SharedRequest<T> | undefined;

  if (!request) {
    const controller = new AbortController();
    const promise = Promise.resolve().then(async () => {
      let requestGeneration = generationAtStart;
      let requestCache = cached;
      let result: StreamCacheFetchResult<T>;

      // If a mutation/live event invalidates the read while it is in flight,
      // retry once per invalidation generation without sending the old ETag.
      while (true) {
        result = await fetcher(requestCache, controller.signal);
        if (controller.signal.aborted) throw createAbortError();
        if (requestGeneration === contextGeneration) break;
        requestGeneration = contextGeneration;
        requestCache = null;
      }

      const record = result.notModified ? requestCache?.record : result.record;

      if (result.notModified && !requestCache) {
        throw new Error("Received a not-modified response without a cached stream record.");
      }
      if (!result.notModified && !("record" in result)) {
        throw new Error("Stream fetcher returned no record.");
      }

      if (requestGeneration === contextGeneration && !controller.signal.aborted) {
        const cacheControl =
          result.cacheControl !== undefined
            ? result.cacheControl
            : requestCache?.cacheControl ?? null;
        const freshForMs = getFreshnessMs(cacheControl);
        if (freshForMs !== null && record !== null && record !== undefined) {
          const etag =
            result.etag !== undefined
              ? result.etag
              : result.notModified
                ? requestCache?.etag ?? null
                : null;
          storeEntry(key, {
            apiBase,
            account: activeAccount,
            network: activeNetwork,
            streamId,
            etag,
            cacheControl: cacheControl ?? "",
            fetchedAt: Date.now(),
            freshForMs,
            record,
          });
        } else {
          entries.delete(key);
        }
      }

      return record as T;
    });

    request = {
      controller,
      promise,
      subscribers: 0,
      settled: false,
    };
    inFlight.set(requestKey, request as SharedRequest<unknown>);

    const cleanup = (): void => {
      request!.settled = true;
      if (inFlight.get(requestKey) === request) inFlight.delete(requestKey);
    };
    promise.then(cleanup, cleanup);
  }

  return joinSharedRequest(request, signal);
}

/** Clear one stream or the entire in-memory cache. */
export function invalidateStreamCache(streamId?: string): void {
  contextGeneration += 1;

  if (streamId === undefined) {
    entries.clear();
    return;
  }

  for (const [key, entry] of entries) {
    if (entry.streamId === streamId) entries.delete(key);
  }
}

/** Clear cached records and notify readers when wallet identity or network changes. */
export function setStreamCacheAccountContext(
  account: string | null,
  network: string | null,
): void {
  if (account === activeAccount && network === activeNetwork) return;

  activeAccount = account;
  activeNetwork = network;
  for (const request of inFlight.values()) request.controller.abort();
  invalidateStreamCache();
  for (const listener of contextListeners) listener();
}

export function subscribeToStreamCacheContext(listener: () => void): () => void {
  contextListeners.add(listener);
  return () => contextListeners.delete(listener);
}

// Invalidate when an app-owned stream mutation is registered or resolved.
subscribeToOptimisticChanges(() => invalidateStreamCache());

// Live transports dispatch these events. Include { detail: { streamId } } to
// invalidate one stream, or omit it to clear the complete cache.
if (typeof window !== "undefined") {
  window.addEventListener(STREAM_UPDATED_EVENT, (event: Event) => {
    const detail = (event as CustomEvent<{ streamId?: unknown }>).detail;
    invalidateStreamCache(
      typeof detail?.streamId === "string" ? detail.streamId : undefined,
    );
  });
  window.addEventListener(STREAMS_UPDATED_EVENT, () => invalidateStreamCache());
}
