import { beforeEach, describe, expect, it, vi } from "vitest";
import { addOptimistic, clearAll } from "../../optimisticTransactions";
import {
  getOrFetchCachedStream,
  invalidateStreamCache,
  setStreamCacheAccountContext,
  STREAM_UPDATED_EVENT,
  STREAMS_UPDATED_EVENT,
  subscribeToStreamCacheContext,
  type StreamCacheEntry,
  type StreamCacheFetchResult,
} from "../streamCache";

interface RecordValue {
  id: string;
  owner?: string;
}

const publicResult = (
  record: RecordValue,
  maxAge = 30,
): StreamCacheFetchResult<RecordValue> => ({
  record,
  etag: '"' + record.id + '"',
  cacheControl: "public, max-age=" + String(maxAge),
});

describe("streamCache", () => {
  beforeEach(() => {
    clearAll();
    setStreamCacheAccountContext(null, null);
    invalidateStreamCache();
    vi.restoreAllMocks();
  });

  it("deduplicates concurrent reads and serves a fresh public record from memory", async () => {
    let resolveFetch!: (value: StreamCacheFetchResult<RecordValue>) => void;
    const fetcher = vi.fn(
      (_cached: StreamCacheEntry<RecordValue> | null, _signal: AbortSignal) =>
        new Promise<StreamCacheFetchResult<RecordValue>>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const first = getOrFetchCachedStream("https://api.test", "STR-1", undefined, fetcher);
    const second = getOrFetchCachedStream("https://api.test", "STR-1", undefined, fetcher);
    await Promise.resolve();

    expect(fetcher).toHaveBeenCalledTimes(1);
    resolveFetch(publicResult({ id: "STR-1" }));
    await expect(Promise.all([first, second])).resolves.toEqual([
      { id: "STR-1" },
      { id: "STR-1" },
    ]);

    await expect(
      getOrFetchCachedStream("https://api.test", "STR-1", undefined, fetcher),
    ).resolves.toEqual({ id: "STR-1" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not let one caller abort another caller's shared request", async () => {
    let resolveFetch!: (value: StreamCacheFetchResult<RecordValue>) => void;
    let requestSignal: AbortSignal | undefined;
    const fetcher = vi.fn(
      (_cached: StreamCacheEntry<RecordValue> | null, signal: AbortSignal) => {
        requestSignal = signal;
        return new Promise<StreamCacheFetchResult<RecordValue>>((resolve) => {
          resolveFetch = resolve;
        });
      },
    );
    const firstController = new AbortController();
    const secondController = new AbortController();

    const first = getOrFetchCachedStream("https://api.test", "STR-2", firstController.signal, fetcher);
    const second = getOrFetchCachedStream("https://api.test", "STR-2", secondController.signal, fetcher);
    await Promise.resolve();

    firstController.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(requestSignal?.aborted).toBe(false);

    resolveFetch(publicResult({ id: "STR-2" }));
    await expect(second).resolves.toEqual({ id: "STR-2" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("aborts the underlying request when every caller has cancelled", async () => {
    let requestSignal: AbortSignal | undefined;
    const fetcher = vi.fn(
      (_cached: StreamCacheEntry<RecordValue> | null, signal: AbortSignal) => {
        requestSignal = signal;
        return new Promise<StreamCacheFetchResult<RecordValue>>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        });
      },
    );
    const controller = new AbortController();
    const pending = getOrFetchCachedStream("https://api.test", "STR-3", controller.signal, fetcher);
    await Promise.resolve();

    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(requestSignal?.aborted).toBe(true);
  });

  it("reuses the cached record after a 304 and refreshes its freshness window", async () => {
    const fetcher = vi.fn(
      async (cached: StreamCacheEntry<RecordValue> | null) => {
        if (!cached) return publicResult({ id: "STR-4" }, 0);
        expect(cached.etag).toBe('"STR-4"');
        return { notModified: true, cacheControl: "public, max-age=20" };
      },
    );

    await expect(
      getOrFetchCachedStream("https://api.test", "STR-4", undefined, fetcher),
    ).resolves.toEqual({ id: "STR-4" });
    await expect(
      getOrFetchCachedStream("https://api.test", "STR-4", undefined, fetcher),
    ).resolves.toEqual({ id: "STR-4" });
    await expect(
      getOrFetchCachedStream("https://api.test", "STR-4", undefined, fetcher),
    ).resolves.toEqual({ id: "STR-4" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("uses a conservative default freshness for explicit public responses", async () => {
    const fetcher = vi.fn(async () => ({
      record: { id: "STR-DEFAULT" },
      cacheControl: "public",
    }));

    await getOrFetchCachedStream("https://api.test", "STR-DEFAULT", undefined, fetcher);
    await expect(
      getOrFetchCachedStream("https://api.test", "STR-DEFAULT", undefined, fetcher),
    ).resolves.toEqual({ id: "STR-DEFAULT" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("always revalidates responses marked no-cache", async () => {
    const fetcher = vi.fn(async (cached: StreamCacheEntry<RecordValue> | null) => {
      if (!cached) {
        return {
          record: { id: "STR-NO-CACHE" },
          etag: '"no-cache-v1"',
          cacheControl: "public, no-cache",
        };
      }
      return { notModified: true, cacheControl: "public, no-cache" };
    });

    await getOrFetchCachedStream("https://api.test", "STR-NO-CACHE", undefined, fetcher);
    await getOrFetchCachedStream("https://api.test", "STR-NO-CACHE", undefined, fetcher);
    await getOrFetchCachedStream("https://api.test", "STR-NO-CACHE", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[2]![0]?.etag).toBe('"no-cache-v1"');
  });

  it("invalidates cached reads when an app-owned optimistic mutation is registered", async () => {
    const fetcher = vi.fn(async () => publicResult({ id: "STR-MUTATION" }));

    await getOrFetchCachedStream("https://api.test", "STR-MUTATION", undefined, fetcher);
    await getOrFetchCachedStream("https://api.test", "STR-MUTATION", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);

    addOptimistic("top-up", { streamId: "STR-MUTATION", amount: 1 });
    await getOrFetchCachedStream("https://api.test", "STR-MUTATION", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects a 304 response when no cached record exists", async () => {
    await expect(
      getOrFetchCachedStream("https://api.test", "STR-5", undefined, async () => ({
        notModified: true,
      })),
    ).rejects.toThrow("without a cached stream record");
  });

  it("does not retain private or no-store responses", async () => {
    const fetcher = vi.fn(async () => ({
      record: { id: "STR-6" },
      etag: '"private"',
      cacheControl: "private, no-store",
    }));

    await getOrFetchCachedStream("https://api.test", "STR-6", undefined, fetcher);
    await getOrFetchCachedStream("https://api.test", "STR-6", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not retain responses without an explicit public cache policy", async () => {
    const fetcher = vi.fn(async () => ({ record: { id: "STR-7" } }));

    await getOrFetchCachedStream("https://api.test", "STR-7", undefined, fetcher);
    await getOrFetchCachedStream("https://api.test", "STR-7", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("isolates cached records when the account or network changes", async () => {
    const fetcher = vi.fn(async () =>
      publicResult({
        id: "STR-8",
        owner: "wallet-" + String(fetcher.mock.calls.length),
      }),
    );

    setStreamCacheAccountContext("GACCOUNT_A", "TESTNET");
    await getOrFetchCachedStream("https://api.test", "STR-8", undefined, fetcher);
    setStreamCacheAccountContext("GACCOUNT_B", "TESTNET");
    await expect(
      getOrFetchCachedStream("https://api.test", "STR-8", undefined, fetcher),
    ).resolves.toMatchObject({ owner: "wallet-2" });
    setStreamCacheAccountContext("GACCOUNT_B", "PUBLIC");
    await getOrFetchCachedStream("https://api.test", "STR-8", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("retries an in-flight response when a live update invalidates the stream", async () => {
    let resolveOld!: (value: StreamCacheFetchResult<RecordValue>) => void;
    const fetcher = vi.fn(
      async (_cached: StreamCacheEntry<RecordValue> | null, _signal: AbortSignal) => {
        if (fetcher.mock.calls.length === 1) {
          return await new Promise<StreamCacheFetchResult<RecordValue>>((resolve) => {
            resolveOld = resolve;
          });
        }
        return publicResult({ id: "STR-STALE", owner: "fresh" });
      },
    );

    const pending = getOrFetchCachedStream("https://api.test", "STR-STALE", undefined, fetcher);
    await Promise.resolve();
    window.dispatchEvent(
      new CustomEvent(STREAM_UPDATED_EVENT, { detail: { streamId: "STR-STALE" } }),
    );
    resolveOld(publicResult({ id: "STR-STALE", owner: "stale" }));

    await expect(pending).resolves.toMatchObject({ owner: "fresh" });
    await expect(
      getOrFetchCachedStream("https://api.test", "STR-STALE", undefined, fetcher),
    ).resolves.toMatchObject({ owner: "fresh" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("invalidates only the requested stream while retaining another fresh entry", async () => {
    const fetcher = vi.fn(async (_cached: StreamCacheEntry<RecordValue> | null, _signal: AbortSignal) => ({
      record: { id: "STR-" + String(fetcher.mock.calls.length) },
      cacheControl: "public, max-age=30",
    }));

    await getOrFetchCachedStream("https://api.test", "STR-A", undefined, fetcher);
    await getOrFetchCachedStream("https://api.test", "STR-B", undefined, fetcher);
    invalidateStreamCache("STR-A");
    await getOrFetchCachedStream("https://api.test", "STR-A", undefined, fetcher);
    await getOrFetchCachedStream("https://api.test", "STR-B", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("invalidates records from per-stream and all-stream live events", async () => {
    const fetcher = vi.fn(async () => publicResult({ id: "STR-9" }));
    await getOrFetchCachedStream("https://api.test", "STR-9", undefined, fetcher);
    window.dispatchEvent(
      new CustomEvent(STREAM_UPDATED_EVENT, { detail: { streamId: "STR-9" } }),
    );
    await getOrFetchCachedStream("https://api.test", "STR-9", undefined, fetcher);
    window.dispatchEvent(new CustomEvent(STREAMS_UPDATED_EVENT));
    await getOrFetchCachedStream("https://api.test", "STR-9", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("notifies stream consumers when wallet context changes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToStreamCacheContext(listener);

    setStreamCacheAccountContext("GACCOUNT_C", "TESTNET");
    setStreamCacheAccountContext("GACCOUNT_C", "TESTNET");
    setStreamCacheAccountContext("GACCOUNT_C", "PUBLIC");

    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("rejects an already-aborted caller before creating a request", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn();

    await expect(
      getOrFetchCachedStream("https://api.test", "STR-10", controller.signal, fetcher),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("caps public cache entries with the LRU limit", async () => {
    const fetcher = vi.fn(async (_cached: StreamCacheEntry<RecordValue> | null, _signal: AbortSignal) => ({
      record: { id: "STR-" + String(fetcher.mock.calls.length) },
      cacheControl: "public, max-age=30",
    }));

    for (let index = 0; index < 101; index += 1) {
      await getOrFetchCachedStream(
        "https://api.test",
        "STR-LRU-" + String(index),
        undefined,
        fetcher,
      );
    }
    await getOrFetchCachedStream("https://api.test", "STR-LRU-0", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(102);
  });
});
