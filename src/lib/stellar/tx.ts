import {
  Address,
  Contract,
  ScInt,
  TransactionBuilder,
  rpc as SorobanRpc,
  xdr,
} from "@stellar/stellar-sdk";
import { createConfig } from "../config";
import {
  getNetworkPassphrase as getRegistryNetworkPassphrase,
  normalizeStellarNetwork,
} from "../stellarNetwork";
import { logger } from "../logger";
import { WalletProviderError } from "../../components/wallet-connect/walletProvider";
import { getActiveWalletProvider } from "../../components/wallet-connect/walletProviders";
import { transactionConfig } from "../transactionConfig";

export type TransactionErrorType =
  | "rejected"
  | "network_mismatch"
  | "simulation"
  | "rpc"
  | "timeout"
  | "contract"
  | "unknown";

export type TransactionErrorCode =
  | "network_mismatch.unsupported_network"
  | "network_mismatch.wrong_network"
  | "rejected.signature_declined"
  | "rejected.popup_blocked"
  | "rejected.sender_required"
  | "timeout.wallet_response"
  | "timeout.operation"
  | "timeout.confirmation"
  | "rpc.wallet_unavailable"
  | "rpc.try_again_later"
  | "rpc.rpc_url_missing"
  | "rpc.address_failed"
  | "rpc.no_active_account"
  | "rpc.account_load_failed"
  | "rpc.simulation_failed"
  | "rpc.submit_failed"
  | "rpc.submission_rejected"
  | "simulation.encode_u64"
  | "simulation.encode_i128"
  | "simulation.invalid_address"
  | "simulation.contract_id_missing"
  | "simulation.failed"
  | "contract.authorization"
  | "contract.balance"
  | "contract.validation"
  | "contract.state"
  | "contract.unknown"
  | "unknown.wallet_signing_failed"
  | "unknown.generic";

export type TransactionErrorParams = Record<string, string | number>;

export interface TransactionErrorDetails {
  category?: ContractErrorCategory;
  code?: string;
  retryable?: boolean;
}

/**
 * Custom error class for wrapping and mapping Stellar/Soroban errors.
 *
 * `code` is a stable, locale-independent identifier used to look up a
 * user-facing message. `params` are interpolation values for that message.
 * `message` remains the English developer string for logs, while `detail`
 * carries technical payloads (raw XDR, RPC text) that must never be rendered
 * directly in the UI.
 */
export class TransactionError extends Error {
  readonly txHash?: string;

  constructor(
    public type: TransactionErrorType,
    message: string,
    public details: TransactionErrorDetails = {},
    public code: TransactionErrorCode = "unknown.generic",
    public params: TransactionErrorParams = {},
    public detail?: string,
  ) {
    super(message);
    this.name = "TransactionError";
    if (detail !== undefined) {
      logger.error("Transaction error", { type, code, message, detail });
    }
    public details: {
      category?: ContractErrorCategory;
      code?: string;
      retryable?: boolean;
      txHash?: string;
    } = {},
  ) {
    super(message);
    this.name = "TransactionError";
    this.txHash = details.txHash;
  }
}

export interface InvocationOptions {
  signal?: AbortSignal;
}

function createAbortError(): DOMException {
  return new DOMException("Transaction cancelled.", "AbortError");
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function throwIfAbortedAfterSubmit(signal: AbortSignal | undefined, hash: string): void {
  if (signal?.aborted) {
    throw new TransactionError(
      "timeout",
      "Transaction status is unknown because confirmation was cancelled. Check your explorer.",
      { retryable: false, txHash: hash },
    );
  }
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type ContractErrorCategory = "authorization" | "balance" | "validation" | "state" | "unknown";

/** Stable user-facing classification for named errors returned by the stream contract. */
export const CONTRACT_ERROR_CATEGORIES: Record<string, ContractErrorCategory> = {
  Unauthorized: "authorization",
  NotAdmin: "authorization",
  InsufficientBalance: "balance",
  InsufficientFunds: "balance",
  InvalidAmount: "validation",
  InvalidTime: "validation",
  StreamNotFound: "state",
  StreamAlreadyPaused: "state",
  StreamNotPaused: "state",
  StreamTerminated: "state",
};

const CONTRACT_ERROR_PATTERN = /(?:Error\(Contract,\s*#?([A-Za-z0-9_]+)\)|contract(?: error)?(?: code)?[:=\s]+#?([A-Za-z0-9_]+))/i;

function contractErrorText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.message;
  if (value && typeof value === "object") {
    const candidate = value as { error?: unknown; message?: unknown; toString?: () => string };
    if (typeof candidate.error === "string") return candidate.error;
    if (typeof candidate.message === "string") return candidate.message;
    if (candidate.toString && candidate.toString !== Object.prototype.toString) return candidate.toString();
  }
  return String(value);
}

/** Converts a contract failure into safe, actionable UI text without exposing raw RPC/XDR details. */
export function decodeContractError(value: unknown): TransactionError | null {
  const source = contractErrorText(value);
  const match = source.match(CONTRACT_ERROR_PATTERN);
  if (!match) return null;

  const contractCode = match[1] || match[2] || "unknown";
  const category = CONTRACT_ERROR_CATEGORIES[contractCode] || "unknown";
  const guidance = category === "authorization"
    ? "Check that the connected wallet is authorized for this action."
    : category === "balance"
      ? "Check your available balance and try again after funding the account."
      : category === "validation"
        ? "Check the transaction details and try again."
        : category === "state"
          ? "Refresh the stream state before trying again."
          : "Check the transaction details and try again if the problem persists.";

  return new TransactionError(
    "contract",
    `The smart contract rejected this transaction. ${guidance}`,
    { category, code: contractCode, retryable: category !== "authorization" && category !== "state" },
    `contract.${category}` as TransactionErrorCode,
    {},
    source,
  );
}

/**
 * Extracts a human-readable message from an unknown thrown value.
 */
export function toErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === "string") {
    return err;
  }
  if (err !== null && typeof err === "object") {
    if ("message" in err && typeof (err as { message?: unknown }).message === "string") {
      return (err as { message: string }).message;
    }
    if ("error" in err && typeof (err as { error?: unknown }).error === "string") {
      return (err as { error: string }).error;
    }
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err);
}

/**
 * Maps wallet signing errors to a TransactionError.
 * Checks the shared wallet error categories first (`user_rejected`, popup
 * blocked, timeout), then falls back to word-boundary-anchored keyword matching
 * against known rejection phrasing. Errors whose messages do not closely match
 * a known pattern are classified as `"unknown"` so non-rejection errors (e.g.
 * network timeouts surfaced through an extension bridge) are never misreported
 * as user-declined.
 */
function mapWalletSigningError(err: unknown, walletName: string): TransactionError {
  if (
    err !== null &&
    typeof err === "object" &&
    "code" in err &&
    (err as { code?: unknown }).code === "user_rejected"
  ) {
    return new TransactionError(
      "rejected",
      "Transaction signature request was declined by the user.",
      { retryable: true },
      "rejected.signature_declined",
    );
  }

  // Providers classify their own failures; plain vendor errors are matched by
  // message below so unrelated wording (e.g. "network timeout") is untouched.
  if (err instanceof WalletProviderError) {
    if (err.type === "rejected") {
      return new TransactionError(
        "rejected",
        "Transaction signature request was declined by the user.",
        { retryable: true },
        "rejected.signature_declined",
      );
    }
    if (err.type === "popup_blocked") {
      return new TransactionError(
        "rejected",
        `The ${walletName} popup was blocked by the browser. Allow popups and try again.`,
        { retryable: true },
        "rejected.popup_blocked",
        { wallet: walletName },
        err.message,
      );
    }
    if (err.type === "timeout") {
      return new TransactionError(
        "timeout",
        `${walletName} did not respond to the signature request in time.`,
        { retryable: true },
        "timeout.wallet_response",
        { wallet: walletName },
        err.message,
      );
    }
  }

  const errMsg = toErrorMessage(err);
  const rejectionKeywords = [/\breject(?:ed)?\b/i, /\bdecline\b/i, /\bcancel\b/i, /\bdismiss\b/i];
  if (rejectionKeywords.some((pattern) => pattern.test(errMsg))) {
    return new TransactionError(
      "rejected",
      "Transaction signature request was declined by the user.",
      { retryable: true },
      "rejected.signature_declined",
    );
  }
  return new TransactionError(
    "unknown",
    `${walletName} signing failed.`,
    {},
    "unknown.wallet_signing_failed",
    { wallet: walletName },
    errMsg,
  );
}

/**
 * Returns the appropriate network passphrase for a given network name.
 * @param networkName - The name of the network (e.g. "TESTNET", "PUBLIC", "FUTURENET", "STANDALONE").
 */
export function getNetworkPassphrase(networkName: string): string {
  const normalized = normalizeStellarNetwork(networkName);
  if (!normalized) {
    throw new TransactionError(
      "network_mismatch",
      `Unsupported network configuration: ${networkName}`,
      {},
      "network_mismatch.unsupported_network",
      { network: networkName },
    );
  }
  return getRegistryNetworkPassphrase(normalized);
}

const ONCHAIN_STREAM_ID_PATTERN = /^(0|[1-9]\d*)$/;

/**
 * Returns true when the value is a numeric u64 stream ID accepted by the
 * stream contract (a non-negative decimal integer without leading zeros).
 */
export function isValidOnChainStreamId(
  value: string | null | undefined,
): value is string {
  return typeof value === "string" && ONCHAIN_STREAM_ID_PATTERN.test(value);
}

/**
 * Validates that a stream ID is the numeric on-chain u64 ID rather than an
 * API/display identifier such as "STR-001".
 */
export function requireOnChainStreamId(
  streamId: string | null | undefined,
): string {
  if (!isValidOnChainStreamId(streamId)) {
    throw new TransactionError(
      "simulation",
      `Invalid on-chain stream ID: ${String(streamId)}. A numeric on-chain stream ID is required.`,
      { category: "validation" },
    );
  }
  return streamId;
}

/**
 * Encodes a string or numeric value to an ScVal u64.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for scaling rules and usage.
 */
function encodeU64(val: string | number): xdr.ScVal {
  try {
    return xdr.ScVal.scvU64(xdr.Uint64.fromString(String(val)));
  } catch (err: unknown) {
    throw new TransactionError(
      "simulation",
      `Failed to encode value as u64 ScVal: ${val}.`,
      {},
      "simulation.encode_u64",
      { value: String(val) },
      toErrorMessage(err),
    );
  }
}

/**
 * Encodes an integer string as an i128 ScVal for contract token amounts.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for scaling rules.
 */
function encodeI128(val: string): xdr.ScVal {
  try {
    return new ScInt(BigInt(val), { type: "i128" }).toI128();
  } catch (err: any) {
    throw new TransactionError(
      "simulation",
      `Failed to encode value as i128 ScVal: ${val}.`,
      {},
      "simulation.encode_i128",
      { value: val },
      toErrorMessage(err),
    );
  }
}

/**
 * Encodes a Stellar address string to an ScVal Address.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for ABI requirements.
 */
function encodeAddress(addr: string): xdr.ScVal {
  try {
    return Address.fromString(addr).toScVal();
  } catch (err: unknown) {
    throw new TransactionError(
      "simulation",
      `Invalid Stellar address format: ${addr}.`,
      {},
      "simulation.invalid_address",
      { address: addr },
      toErrorMessage(err),
    );
  }
}

/**
 * Timeout duration (in milliseconds) for Freighter extension API calls.
 * If the wallet extension does not respond within this window the call is
 * rejected to prevent the create-stream submit flow from hanging indefinitely.
 */
export const FREIGHTER_NETWORK_TIMEOUT_MS = 5_000;

/**
 * Wraps a promise with a timeout.  If the promise does not settle within the
 * given duration the returned promise rejects with a {@link TransactionError}
 * whose `type` is `"timeout"`.  The internal timer is always cleared on
 * settlement so no dangling timers remain.
 *
 * @param promise - The promise to wrap.
 * @param ms - Timeout duration in milliseconds.
 * @param label - Short description of the timed-out operation (included in the
 *   error message).
 * @returns A promise that settles with the original value or rejects with a
 *   timeout error.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  const timeoutResult = Symbol("timeout");
  let timer: ReturnType<typeof setTimeout> | undefined;

  const result = await Promise.race([
    promise,
    new Promise<typeof timeoutResult>((resolve) => {
      timer = setTimeout(() => resolve(timeoutResult), ms);
    }),
  ]);

  clearTimeout(timer);

  if (result === timeoutResult) {
    throw new TransactionError(
      "timeout",
      `${label} timed out after ${ms}ms.`,
      {},
      "timeout.operation",
      { label, ms },
    );
  }

  return result as T;
}

/**
 * Validates that the wallet's current connected network matches the expected network.
 */
async function validateNetwork(): Promise<void> {
  const appConfig = createConfig(import.meta.env);
  const expectedNet = appConfig.network;
  const wallet = getActiveWalletProvider();

  let connectedNet: string;
  try {
    connectedNet = await withTimeout(
      wallet.getNetwork(),
      FREIGHTER_NETWORK_TIMEOUT_MS,
      `${wallet.name} network check`,
    );
  } catch (err: unknown) {
    if (err instanceof TransactionError) {
      throw err;
    }
    throw new TransactionError(
      "rpc",
      `${wallet.name} not connected or unavailable.`,
      {},
      "rpc.wallet_unavailable",
      { wallet: wallet.name },
      toErrorMessage(err),
    );
  }

  // Normalize wallet-reported names through the registry (e.g. MAINNET -> PUBLIC)
  if (normalizeStellarNetwork(connectedNet) !== expectedNet) {
    const expected = expectedNet.toUpperCase();
    const actual = (connectedNet || "").toUpperCase() || "UNKNOWN";
    throw new TransactionError(
      "network_mismatch",
      `Wrong Stellar network. Expected ${expected}, but wallet is connected to ${actual}.`,
      {},
      "network_mismatch.wrong_network",
      { expected, actual },
    );
  }
}

/**
 * Helper to wait for a transaction to be confirmed on-chain by polling the Soroban RPC.
 *
 * Retry budget and inter-poll delay are read from {@link transactionConfig} so
 * they can be tuned per environment via env vars without code edits:
 * - `VITE_TX_CONFIRMATION_MAX_RETRIES` — maximum poll attempts (default: 15, clamped 1–300)
 * - `VITE_TX_CONFIRMATION_DELAY_MS`    — ms between attempts (default: 1500, clamped 100–30000)
 *
 * **Maximum total wait** ≈ `confirmationMaxRetries × confirmationDelayMs`
 *
 * Safe defaults are applied in case `transactionConfig` values are somehow absent.
 */
async function waitForTransaction(
  server: SorobanRpc.Server,
  hash: string,
  maxRetries = transactionConfig.confirmationMaxRetries ?? 15,
  delayMs = transactionConfig.confirmationDelayMs ?? 1500,
  signal?: AbortSignal
): Promise<SorobanRpc.Api.GetTransactionResponse> {
  for (let i = 0; i < maxRetries; i++) {
    throwIfAbortedAfterSubmit(signal, hash);
    try {
      const res = await server.getTransaction(hash);
      throwIfAbortedAfterSubmit(signal, hash);
      if (res.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
        return { ...res, txHash: res.txHash || hash };
      }
      if (res.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
        const contractError = decodeContractError(res.resultXdr);
        if (contractError) throw contractError;
        throw new TransactionError(
          "rpc",
          "Transaction execution failed on-chain. Check the transaction details and try again if the problem persists.",
          { retryable: true },
          "rpc.try_again_later",
        );
      }
    } catch (err: unknown) {
      if (err instanceof TransactionError) throw err;
      // Network or RPC server errors can be retried during polling
    }
    try {
      await sleepWithAbort(delayMs, signal);
    } catch (err) {
      throwIfAbortedAfterSubmit(signal, hash);
      throw err;
    }
  }
  throw new TransactionError(
    "timeout",
    "Transaction confirmation timed out. Please check your explorer.",
    {},
    "timeout.confirmation",
  );
}

/**
 * Reads the latest Soroban RPC status for a submitted transaction hash.
 */
export async function getTransactionStatus(
  hash: string,
): Promise<"pending" | "confirmed" | "failed"> {
  const rpcUrl = createConfig(import.meta.env).rpcUrl;

  if (!rpcUrl) {
    throw new TransactionError(
      "rpc",
      "VITE_RPC_URL is not configured in environment variables.",
      {},
      "rpc.rpc_url_missing",
    );
  }

  const server = new SorobanRpc.Server(rpcUrl);
  const res = await server.getTransaction(hash);

  if (res.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
    return "confirmed";
  }

  if (res.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
    return "failed";
  }

  return "pending";
}

/**
 * Core function to build, simulate, sign, and submit a Soroban contract invocation.
 */
async function executeInvocation(
  functionName: string,
  args: xdr.ScVal[],
  options?: InvocationOptions
): Promise<SorobanRpc.Api.GetTransactionResponse> {
  const signal = options?.signal;
  throwIfAborted(signal);

  // 1. Perform network validation
  await validateNetwork();
  throwIfAborted(signal);

  const appConfig = createConfig(import.meta.env);
  const rpcUrl = appConfig.rpcUrl;
  const contractId = appConfig.streamContractId;
  const passphrase = appConfig.networkPassphrase;

  if (!contractId) {
    throw new TransactionError(
      "simulation",
      "VITE_STREAM_CONTRACT_ID is not configured in environment variables.",
      {},
      "simulation.contract_id_missing",
    );
  }
  if (!rpcUrl) {
    throw new TransactionError(
      "rpc",
      "VITE_RPC_URL is not configured in environment variables.",
      {},
      "rpc.rpc_url_missing",
    );
  }

  // Instantiate RPC server
  const server = new SorobanRpc.Server(rpcUrl);

  // Retrieve the sender address from the active wallet (the transaction
  // source account).
  const wallet = getActiveWalletProvider();
  let senderAddress: string;
  try {
    senderAddress = await wallet.getAddress();
  } catch (err: unknown) {
    throw new TransactionError(
      "rpc",
      `Failed to get active address from ${wallet.name}.`,
      {},
      "rpc.address_failed",
      { wallet: wallet.name },
      toErrorMessage(err),
    );
  }

  if (!senderAddress) {
    throw new TransactionError(
      "rpc",
      `${wallet.name} returned address error: No active account`,
      {},
      "rpc.no_active_account",
      { wallet: wallet.name },
    );
  }

  // Retrieve account details
  let account;
  try {
    account = await server.getAccount(senderAddress);
  } catch (err: unknown) {
    throw new TransactionError(
      "rpc",
      "Failed to load account sequence from RPC. Account may not be funded.",
      {},
      "rpc.account_load_failed",
      {},
      toErrorMessage(err),
    );
  }

  // 2. Build transaction
  const contract = new Contract(contractId);
  const op = contract.call(functionName, ...args);

  const tx = new TransactionBuilder(account, {
    fee: String(transactionConfig.baseFee),
    networkPassphrase: passphrase,
  })
    .addOperation(op)
    .setTimeout(30)
    .build();

  // 3. Simulate transaction to estimate resource fees and footprint
  let sim: SorobanRpc.Api.SimulateTransactionResponse;
  try {
    sim = await server.simulateTransaction(tx);
  } catch (err: unknown) {
    throw new TransactionError(
      "rpc",
      "Soroban RPC simulation failed to execute.",
      { retryable: true },
      "rpc.simulation_failed",
      {},
      toErrorMessage(err),
    );
  }

  if (!SorobanRpc.Api.isSimulationSuccess(sim)) {
    const simError = SorobanRpc.Api.isSimulationError(sim) ? sim.error : undefined;
    const contractError = decodeContractError(simError);
    if (contractError) throw contractError;
    throw new TransactionError(
      "simulation",
      "Transaction simulation failed.",
      {},
      "simulation.failed",
      {},
      simError || "Simulation unsuccessful",
    );
  }

  // 4. Assemble transaction with simulation resource fees
  // assembleTransaction returns a TransactionBuilder (SDK 16); build() it to
  // get the fee-and-footprint-updated Transaction for signing.
  const assembledTx = SorobanRpc.assembleTransaction(tx, sim).build();

  // 5. Sign transaction with the active wallet provider (Freighter or Albedo)
  throwIfAborted(signal);
  let signedXdr: string;
  try {
    signedXdr = await wallet.signTransaction(assembledTx.toXDR(), {
      networkPassphrase: passphrase,
      address: senderAddress,
    });
  } catch (err: unknown) {
    if (signal?.aborted) throw createAbortError();
    throw mapWalletSigningError(err, wallet.name);
  }
  throwIfAborted(signal);

  // 6. Submit transaction to RPC
  let submitResponse;
  try {
    submitResponse = await server.sendTransaction(
      TransactionBuilder.fromXDR(signedXdr, passphrase)
    );
  } catch (err: unknown) {
    throw new TransactionError(
      "rpc",
      "Failed to submit signed transaction to RPC.",
      {},
      "rpc.submit_failed",
      {},
      toErrorMessage(err),
    );
  }

  switch (submitResponse.status) {
    case "ERROR":
      throw new TransactionError(
        "rpc",
        "Soroban RPC rejected the transaction.",
        {},
        "rpc.submission_rejected",
        {},
        submitResponse.errorResult?.toXDR("base64") || "unknown error",
      );
    case "TRY_AGAIN_LATER":
      throw new TransactionError(
        "rpc",
        "The network is busy and did not accept the transaction. Try again in a moment.",
        { retryable: true },
      );
    case "DUPLICATE":
      logger.debug("Soroban RPC reported a duplicate transaction; polling for confirmation.", {
        hash: submitResponse.hash,
      });
      break;
    case "PENDING":
      break;
    default:
      throw new TransactionError(
        "rpc",
        `Unexpected transaction submission status: ${String(submitResponse.status)}.`,
      );
  }

  // 7. Poll for confirmation status
  throwIfAbortedAfterSubmit(signal, submitResponse.hash);
  return await waitForTransaction(
    server,
    submitResponse.hash,
    undefined,
    undefined,
    signal,
  );
}

/**
 * Creates a stream on the Soroban smart contract.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for ABI specifications (types and 7-decimal scaling).
 * @param sender - The Stellar address of the sender.
 * @param recipient - The Stellar address of the recipient.
 * @param amount - The total amount to be deposited, as a string.
 * @param startTime - The unix timestamp (in seconds) when the stream starts.
 * @param endTime - The unix timestamp (in seconds) when the stream ends.
 * @param cliffTime - The unix timestamp (in seconds) of the cliff date. Optional. If absent, defaults to startTime.
 */
export async function createStream(
  sender: string,
  recipient: string,
  amount: string,
  startTime: number,
  endTime: number,
  cliffTime?: number,
  options?: InvocationOptions
): Promise<SorobanRpc.Api.GetTransactionResponse> {
  let cliff = cliffTime ?? startTime;
  if (cliff < startTime) {
    cliff = startTime;
  } else if (cliff > endTime) {
    cliff = endTime;
  }

  const args = [
    encodeAddress(sender),
    encodeAddress(recipient),
    encodeU64(amount),
    encodeU64(startTime),
    encodeU64(endTime),
    encodeU64(cliff),
  ];
  return await executeInvocation("create_stream", args, options);
}

/**
 * Withdraws accrued funds from a stream on the Soroban smart contract.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for ABI specifications (types and 7-decimal scaling).
 * @param recipient - The Stellar address of the recipient (withdrawer).
 * @param streamId - The ID of the stream to withdraw from.
 * @param amount - The amount to withdraw (as a string).
 */
export async function withdraw(
  recipient: string,
  streamId: string,
  amount: string,
  options?: InvocationOptions
): Promise<SorobanRpc.Api.GetTransactionResponse> {
  const validStreamId = requireOnChainStreamId(streamId);
  const args = [
    encodeAddress(recipient),
    encodeU64(validStreamId),
    encodeU64(amount),
  ];
  return await executeInvocation("withdraw", args, options);
}

/**
 * Adds funds to an existing stream on the Soroban smart contract.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for ABI specifications.
 * @param sender - The Stellar address authorizing the top-up.
 * @param streamId - The ID of the stream to top up.
 * @param amount - The amount in the token's smallest units, as an integer string.
 */
export async function topUpStream(
  sender: string,
  streamId: string,
  amount: string,
  options?: InvocationOptions
): Promise<SorobanRpc.Api.GetTransactionResponse> {
  if (!sender) {
    throw new TransactionError(
      "rejected",
      "A connected sender address is required for a top-up.",
      {},
      "rejected.sender_required",
    );
  }
  const validStreamId = requireOnChainStreamId(streamId);
  const args = [
    encodeU64(validStreamId),
    encodeI128(amount),
  ];
  return await executeInvocation("top_up", args, options);
}

/**
 * Pauses a stream on the Soroban smart contract.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for ABI specifications.
 * @param sender - The Stellar address of the sender/owner.
 * @param streamId - The ID of the stream to pause.
 */
export async function pauseStream(
  sender: string,
  streamId: string,
  options?: InvocationOptions
): Promise<SorobanRpc.Api.GetTransactionResponse> {
  const validStreamId = requireOnChainStreamId(streamId);
  const args = [
    encodeAddress(sender),
    encodeU64(validStreamId),
  ];
  return await executeInvocation("pause_stream", args, options);
}

/**
 * Cancels a stream on the Soroban smart contract.
 * @see {@link file:///../../../docs/soroban-contract-abi.md} for ABI specifications.
 * @param sender - The Stellar address of the sender/owner.
 * @param streamId - The ID of the stream to cancel.
 */
export async function cancelStream(
  sender: string,
  streamId: string,
  options?: InvocationOptions
): Promise<SorobanRpc.Api.GetTransactionResponse> {
  const validStreamId = requireOnChainStreamId(streamId);
  const args = [
    encodeAddress(sender),
    encodeU64(validStreamId),
  ];
  return await executeInvocation("cancel_stream", args, options);
}
