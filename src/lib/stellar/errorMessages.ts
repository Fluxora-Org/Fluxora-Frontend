import type { TranslationKey } from "../../i18n";
import { TransactionError, type TransactionErrorCode } from "./tx";

/**
 * Exhaustive map from every stable TransactionError code to its catalog key.
 * Adding a new code to `TransactionErrorCode` without a matching entry here is
 * a compile-time error.
 */
export const TRANSACTION_ERROR_I18N_KEYS = {
  "network_mismatch.unsupported_network": "txError.network_mismatch.unsupported_network",
  "network_mismatch.wrong_network": "txError.network_mismatch.wrong_network",
  "rejected.signature_declined": "txError.rejected.signature_declined",
  "rejected.popup_blocked": "txError.rejected.popup_blocked",
  "rejected.sender_required": "txError.rejected.sender_required",
  "timeout.wallet_response": "txError.timeout.wallet_response",
  "timeout.operation": "txError.timeout.operation",
  "timeout.confirmation": "txError.timeout.confirmation",
  "rpc.wallet_unavailable": "txError.rpc.wallet_unavailable",
  "rpc.try_again_later": "txError.rpc.try_again_later",
  "rpc.rpc_url_missing": "txError.rpc.rpc_url_missing",
  "rpc.address_failed": "txError.rpc.address_failed",
  "rpc.no_active_account": "txError.rpc.no_active_account",
  "rpc.account_load_failed": "txError.rpc.account_load_failed",
  "rpc.simulation_failed": "txError.rpc.simulation_failed",
  "rpc.submit_failed": "txError.rpc.submit_failed",
  "rpc.submission_rejected": "txError.rpc.submission_rejected",
  "simulation.encode_u64": "txError.simulation.encode_u64",
  "simulation.encode_i128": "txError.simulation.encode_i128",
  "simulation.invalid_address": "txError.simulation.invalid_address",
  "simulation.contract_id_missing": "txError.simulation.contract_id_missing",
  "simulation.failed": "txError.simulation.failed",
  "contract.authorization": "txError.contract.authorization",
  "contract.balance": "txError.contract.balance",
  "contract.validation": "txError.contract.validation",
  "contract.state": "txError.contract.state",
  "contract.unknown": "txError.contract.unknown",
  "unknown.wallet_signing_failed": "txError.unknown.wallet_signing_failed",
  "unknown.generic": "txError.unknown",
} as const satisfies Record<TransactionErrorCode, TranslationKey>;

const CONTRACT_ERROR_NAME_KEYS: Record<string, TranslationKey> = {
  Unauthorized: "txError.contract.Unauthorized",
  NotAdmin: "txError.contract.NotAdmin",
  StreamNotFound: "txError.contract.StreamNotFound",
  StreamAlreadyPaused: "txError.contract.StreamAlreadyPaused",
  StreamNotPaused: "txError.contract.StreamNotPaused",
  StreamTerminated: "txError.contract.StreamTerminated",
};

export const TRANSACTION_ERROR_CODES = Object.keys(
  TRANSACTION_ERROR_I18N_KEYS,
) as TransactionErrorCode[];

/**
 * Resolves the catalog key for a TransactionError. Falls back to
 * `txError.unknown` for unrecognized values or codes.
 */
export function getTransactionErrorKey(err: unknown): TranslationKey {
  if (!(err instanceof TransactionError)) {
    return "txError.unknown";
  }

  if (err.type === "contract" && err.details.code) {
    const namedKey = CONTRACT_ERROR_NAME_KEYS[err.details.code];
    if (namedKey) return namedKey;
  }

  return TRANSACTION_ERROR_I18N_KEYS[err.code] ?? "txError.unknown";
}
