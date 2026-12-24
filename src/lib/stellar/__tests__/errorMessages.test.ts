// @vitest-environment node
import { describe, expect, it } from "vitest";
import { en } from "../../../i18n/en";
import { es } from "../../../i18n/es";
import {
  getTransactionErrorKey,
  TRANSACTION_ERROR_CODES,
  TRANSACTION_ERROR_I18N_KEYS,
} from "../errorMessages";
import {
  decodeContractError,
  TransactionError,
  type TransactionErrorCode,
} from "../tx";

describe("transaction error message catalog", () => {
  const cases = TRANSACTION_ERROR_CODES.map((code) => [
    code,
    TRANSACTION_ERROR_I18N_KEYS[code],
  ]) as Array<[TransactionErrorCode, keyof typeof en]>;

  it("covers every TransactionError code", () => {
    expect(cases.length).toBeGreaterThan(0);
    expect(new Set(cases.map(([code]) => code)).size).toBe(cases.length);
  });

  it.each(cases)(
    "%s maps to a key present in both en and es",
    (code, key) => {
      const error = new TransactionError("unknown", "developer message", {}, code);
      expect(getTransactionErrorKey(error)).toBe(key);
      expect(en[key]).toBeTruthy();
      expect(es[key]).toBeTruthy();
    },
  );

  it("maps decoded contract errors to their named keys when available", () => {
    const decoded = new TransactionError(
      "contract",
      "contract rejected",
      { category: "authorization", code: "Unauthorized" },
      "contract.authorization",
      {},
      "HostError: Error(Contract, #Unauthorized)",
    );

    expect(getTransactionErrorKey(decoded)).toBe("txError.contract.Unauthorized");
  });

  it("falls back to txError.unknown for unrecognized errors", () => {
    expect(getTransactionErrorKey(new Error("boom"))).toBe("txError.unknown");
    expect(getTransactionErrorKey("not an error")).toBe("txError.unknown");
    expect(getTransactionErrorKey(null)).toBe("txError.unknown");
    expect(
      getTransactionErrorKey(new TransactionError("rejected", "legacy")),
    ).toBe("txError.unknown");
  });

  it("maps decoded contract errors without leaking raw details into the message", () => {
    const decoded = decodeContractError(
      "HostError: Error(Contract, #InsufficientBalance) raw-xdr=AAAA",
    );
    expect(decoded?.code).toBe("contract.balance");
    expect(decoded?.message).not.toContain("AAAA");
    expect(decoded?.detail).toContain("AAAA");
    expect(getTransactionErrorKey(decoded)).toBe("txError.contract.balance");
  });
});
