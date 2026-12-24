import {
  Contract,
  TransactionBuilder,
  rpc as SorobanRpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { StreamRecord } from "../../data/streamRecords";
import { config } from "../config";
import { getNetworkPassphrase } from "../stellarNetwork";

export interface StreamMismatch {
  field: string;
  apiValue: string;
  chainValue: string;
}

export type StreamVerification =
  | { status: "verifying" }
  | { status: "verified" }
  | { status: "mismatch"; mismatches: StreamMismatch[] }
  | { status: "unavailable"; reason: string };

type ChainStream = Record<string, unknown>;

function field(stream: ChainStream, ...names: string[]): unknown {
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(stream, name)) return stream[name];
  }
  return undefined;
}

function asBigInt(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    try { return BigInt(value); } catch { return null; }
  }
  return null;
}

function decimalToStroops(value: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(value);
  if (!match) return null;
  return BigInt(match[1]) * 10_000_000n + BigInt((match[2] ?? "").padEnd(7, "0"));
}

function dateToSeconds(value: string): bigint | null {
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds)
    ? BigInt(Math.floor(milliseconds / 1000))
    : null;
}

function compareValue(
  mismatches: StreamMismatch[],
  name: string,
  apiValue: string | bigint | null,
  chainValue: unknown,
) {
  if (apiValue === null || chainValue === undefined || chainValue === null) return;
  const chain = typeof chainValue === "string" ? chainValue : String(chainValue);
  const api = String(apiValue);
  if (api.toLowerCase() !== chain.toLowerCase()) {
    mismatches.push({ field: name, apiValue: api, chainValue: chain });
  }
}

/** Compare only fields with a direct, documented API-to-contract mapping. */
export function compareStreamWithContract(
  api: StreamRecord,
  rawContractStream: unknown,
): StreamMismatch[] {
  if (!rawContractStream || typeof rawContractStream !== "object") {
    throw new Error("Unexpected get_stream response.");
  }
  const chain = rawContractStream as ChainStream;
  const mismatches: StreamMismatch[] = [];

  compareValue(mismatches, "sender", api.treasuryAddress, field(chain, "sender"));
  compareValue(mismatches, "recipient", api.recipientAddress, field(chain, "recipient"));

  const deposit = api.depositAmountRaw
    ? decimalToStroops(api.depositAmountRaw)
    : Number.isSafeInteger(api.depositAmount * 10_000_000)
      ? BigInt(Math.round(api.depositAmount * 10_000_000))
      : null;
  const chainDeposit = asBigInt(field(chain, "deposited"));
  if (deposit !== null && chainDeposit !== null && deposit !== chainDeposit) {
    mismatches.push({
      field: "deposit",
      apiValue: deposit.toString(),
      chainValue: chainDeposit.toString(),
    });
  }

  const start = dateToSeconds(api.startDate);
  const end = dateToSeconds(api.endDate);
  const chainStart = asBigInt(field(chain, "start_time", "startTime"));
  const chainEnd = asBigInt(field(chain, "end_time", "endTime"));
  if (start !== null && chainStart !== null && start !== chainStart) {
    mismatches.push({ field: "start time", apiValue: start.toString(), chainValue: chainStart.toString() });
  }
  if (end !== null && chainEnd !== null && end !== chainEnd) {
    mismatches.push({ field: "end time", apiValue: end.toString(), chainValue: chainEnd.toString() });
  }

  const statusValue = field(chain, "status");
  const chainStatus = typeof statusValue === "string"
    ? statusValue.toLowerCase()
    : statusValue === 0 ? "active"
      : statusValue === 1 ? "paused"
        : statusValue === 2 ? "cancelled"
          : statusValue === 3 ? "depleted" : "";
  const apiStatus = api.status === "Completed" ? "depleted" : api.status.toLowerCase();
  if (chainStatus && chainStatus !== apiStatus &&
      !(apiStatus === "completed" && chainStatus === "cancelled")) {
    mismatches.push({ field: "status", apiValue: api.status, chainValue: chainStatus });
  }

  return mismatches;
}

export interface OnChainReadOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export const ON_CHAIN_READ_TIMEOUT_MS = 10_000;
export const ON_CHAIN_STREAM_CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 50;

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const onChainStreamCache = new Map<string, CacheEntry>();

/** Clear the in-memory on-chain stream cache (primarily for tests). */
export function clearOnChainStreamCache(): void {
  onChainStreamCache.clear();
}

function getCacheKey(contractId: string, streamId: string): string {
  return `${contractId}:${streamId}`;
}

function getCachedStream(key: string): { hit: true; value: unknown } | { hit: false } {
  const entry = onChainStreamCache.get(key);
  if (!entry) return { hit: false };
  if (Date.now() >= entry.expiresAt) {
    onChainStreamCache.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value };
}

function setCachedStream(key: string, value: unknown): void {
  if (onChainStreamCache.size >= MAX_CACHE_ENTRIES && !onChainStreamCache.has(key)) {
    const oldestKey = onChainStreamCache.keys().next().value;
    if (oldestKey !== undefined) {
      onChainStreamCache.delete(oldestKey);
    }
  }
  onChainStreamCache.set(key, {
    value,
    expiresAt: Date.now() + ON_CHAIN_STREAM_CACHE_TTL_MS,
  });
}

class OnChainTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Soroban RPC request timed out after ${timeoutMs}ms.`);
    this.name = "TimeoutError";
  }
}

class OnChainAbortError extends Error {
  constructor() {
    super("Soroban RPC request was aborted.");
    this.name = "AbortError";
  }
}

async function runWithTimeoutAndAbort<T>(
  task: (isCancelled: () => boolean) => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    throw new OnChainAbortError();
  }

  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  const guardPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      cancelled = true;
      reject(new OnChainTimeoutError(timeoutMs));
    }, timeoutMs);

    if (signal) {
      onAbort = () => {
        cancelled = true;
        reject(new OnChainAbortError());
      };
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });

  try {
    return await Promise.race([task(() => cancelled), guardPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (signal && onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

/**
 * Read get_stream through Soroban simulation. No signing, submission, or state
 * mutation occurs. A funded treasury account supplies the simulation source.
 */
export async function getOnChainStream(
  streamId: string,
  sourceAddress: string,
  options: OnChainReadOptions = {},
): Promise<unknown> {
  if (!/^(0|[1-9]\d*)$/.test(streamId)) {
    throw new Error("A numeric on-chain stream ID is required.");
  }
  if (!config.rpcUrl || !config.streamContractId) {
    throw new Error("Soroban RPC or stream contract is not configured.");
  }

  const cacheKey = getCacheKey(config.streamContractId, streamId);
  const cached = getCachedStream(cacheKey);
  if (cached.hit) {
    return cached.value;
  }

  const rpcUrl = config.rpcUrl;
  const streamContractId = config.streamContractId;
  const timeoutMs = options.timeoutMs ?? ON_CHAIN_READ_TIMEOUT_MS;

  const result = await runWithTimeoutAndAbort(
    async (isCancelled) => {
      const server = new SorobanRpc.Server(rpcUrl);
      const account = await server.getAccount(sourceAddress);
      if (isCancelled()) {
        throw new OnChainAbortError();
      }
      const contract = new Contract(streamContractId);
      const operation = contract.call(
        "get_stream",
        xdr.ScVal.scvU64(xdr.Uint64.fromString(streamId)),
      );
      const transaction = new TransactionBuilder(account, {
        fee: "100",
        networkPassphrase:
          config.networkPassphrase ?? getNetworkPassphrase(config.network),
      })
        .addOperation(operation)
        .setTimeout(30)
        .build();
      const simulation = await server.simulateTransaction(transaction);
      if (isCancelled()) {
        throw new OnChainAbortError();
      }
      if (!SorobanRpc.Api.isSimulationSuccess(simulation) || !simulation.result?.retval) {
        throw new Error("Soroban get_stream simulation failed.");
      }
      return scValToNative(simulation.result.retval);
    },
    timeoutMs,
    options.signal,
  );

  setCachedStream(cacheKey, result);
  return result;
}

export async function verifyStreamOnChain(
  api: StreamRecord,
  options: OnChainReadOptions = {},
): Promise<StreamVerification> {
  if (!api.onChainStreamId) {
    return {
      status: "unavailable",
      reason: "The API record does not include the numeric on-chain stream ID required by get_stream.",
    };
  }
  try {
    const chainStream = await getOnChainStream(
      api.onChainStreamId,
      api.treasuryAddress,
      options,
    );
    const mismatches = compareStreamWithContract(api, chainStream);
    return mismatches.length > 0
      ? { status: "mismatch", mismatches }
      : { status: "verified" };
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      return {
        status: "unavailable",
        reason: "Soroban RPC verification timed out. The API details remain visible; check the network and try again later.",
      };
    }
    return {
      status: "unavailable",
      reason: "Soroban RPC could not verify this stream. The API details remain visible; check the network and try again later.",
    };
  }
}
