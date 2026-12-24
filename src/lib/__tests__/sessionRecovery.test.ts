import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSession,
  loadSession,
  purgeForeignSessions,
  saveSession,
  type RecoverableSession,
} from "../sessionRecovery";

const PREFIX = "fluxora:session-recovery:v1:";
const LEGACY_KEY = "fluxora:session-recovery";

const ACCOUNT_ALICE = "GALICE7777777777777777777777777777777777777777777777777ALICE";
const ACCOUNT_BOB = "GBOBBOB8888888888888888888888888888888888888888888888888BOB";

const keyFor = (accountId: string) => `${PREFIX}${encodeURIComponent(accountId)}`;

describe("sessionRecovery", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe("saveSession", () => {
    it("saves session data under the account-scoped key", () => {
      const now = 1_700_000_000_000;
      vi.spyOn(Date, "now").mockReturnValue(now);

      const state = { filters: { search: "alice" }, draft: { amount: "100" } };
      saveSession(ACCOUNT_ALICE, state);

      const raw = localStorage.getItem(keyFor(ACCOUNT_ALICE));
      expect(raw).not.toBeNull();
      expect(JSON.parse(raw as string)).toEqual({
        accountId: ACCOUNT_ALICE,
        savedAt: now,
        state,
      });
      expect(localStorage.length).toBe(1);
    });

    it("encodes account IDs with encodeURIComponent in the storage key", () => {
      const accountId = "acct/with spaces?x=1&y=2%f";

      saveSession(accountId, { ok: true });

      const expectedKey = `${PREFIX}${encodeURIComponent(accountId)}`;
      expect(expectedKey).not.toContain(" ");
      expect(localStorage.getItem(expectedKey)).not.toBeNull();
      expect(localStorage.key(0)).toBe(expectedKey);
    });

    it.each([null, undefined, ""])(
      "does nothing for falsy account ID %s",
      (accountId) => {
        saveSession(accountId, { ok: true });

        expect(localStorage.length).toBe(0);
      },
    );

    it("does not escape errors when localStorage.setItem throws", () => {
      vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
        throw new Error("quota exceeded");
      });

      expect(() => saveSession(ACCOUNT_ALICE, { ok: true })).not.toThrow();
    });
  });

  describe("loadSession", () => {
    it("loads a valid saved session", () => {
      const now = 1_700_000_000_000;
      vi.spyOn(Date, "now").mockReturnValue(now);
      const state = { step: 1, recipient: "GRECIPIENT" };

      saveSession(ACCOUNT_ALICE, state);

      expect(loadSession(ACCOUNT_ALICE)).toEqual({
        accountId: ACCOUNT_ALICE,
        savedAt: now,
        state,
      });
    });

    it("supports a null state value", () => {
      saveSession(ACCOUNT_BOB, null);

      expect(loadSession(ACCOUNT_BOB)?.state).toBeNull();
    });

    it("returns null for a missing key", () => {
      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
    });

    it("returns null for null or empty account IDs", () => {
      saveSession(ACCOUNT_ALICE, { ok: true });

      expect(loadSession(null)).toBeNull();
      expect(loadSession(undefined)).toBeNull();
      expect(loadSession("")).toBeNull();
      expect(localStorage.getItem(keyFor(ACCOUNT_ALICE))).not.toBeNull();
    });

    it("returns null and removes the key for invalid JSON", () => {
      const key = keyFor(ACCOUNT_ALICE);
      localStorage.setItem(key, "{not valid json");

      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("returns null and removes the key when savedAt is missing", () => {
      const key = keyFor(ACCOUNT_ALICE);
      localStorage.setItem(
        key,
        JSON.stringify({ accountId: ACCOUNT_ALICE, state: { ok: true } }),
      );

      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("returns null and removes the key when savedAt is not a number", () => {
      const key = keyFor(ACCOUNT_ALICE);
      localStorage.setItem(
        key,
        JSON.stringify({
          accountId: ACCOUNT_ALICE,
          savedAt: "1700000000000",
          state: { ok: true },
        }),
      );

      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("returns null and removes the key when state is missing", () => {
      const key = keyFor(ACCOUNT_ALICE);
      localStorage.setItem(
        key,
        JSON.stringify({
          accountId: ACCOUNT_ALICE,
          savedAt: Date.now(),
        }),
      );

      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("returns null and removes the key when the payload accountId does not match", () => {
      const key = keyFor(ACCOUNT_ALICE);
      localStorage.setItem(
        key,
        JSON.stringify({
          accountId: ACCOUNT_BOB,
          savedAt: Date.now(),
          state: { ok: true },
        }),
      );

      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("returns null and removes the key for a null JSON payload", () => {
      const key = keyFor(ACCOUNT_ALICE);
      localStorage.setItem(key, "null");

      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("rejects and removes a cross-account copy tampering attempt", () => {
      saveSession(ACCOUNT_ALICE, { secret: "alice-data" });

      const aliceKey = keyFor(ACCOUNT_ALICE);
      const bobKey = keyFor(ACCOUNT_BOB);
      const aliceSnapshot = localStorage.getItem(aliceKey);
      expect(aliceSnapshot).not.toBeNull();

      // Copy Alice's snapshot into Bob's key.
      localStorage.setItem(bobKey, aliceSnapshot as string);

      // Bob must not receive Alice's snapshot, and the copied key is removed.
      const loaded = loadSession<{ secret: string }>(ACCOUNT_BOB);
      expect(loaded).toBeNull();
      expect(localStorage.getItem(bobKey)).toBeNull();

      // Alice's own snapshot is untouched.
      const aliceLoaded = loadSession<{ secret: string }>(ACCOUNT_ALICE);
      expect(aliceLoaded?.accountId).toBe(ACCOUNT_ALICE);
      expect(aliceLoaded?.state).toEqual({ secret: "alice-data" });
      expect(localStorage.getItem(aliceKey)).not.toBeNull();
    });

    it("does not escape errors when localStorage.getItem throws", () => {
      vi.mocked(localStorage.getItem).mockImplementationOnce(() => {
        throw new Error("storage blocked");
      });

      expect(() => loadSession(ACCOUNT_ALICE)).not.toThrow();
      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
    });
  });

  describe("clearSession", () => {
    it("removes only the specified account's session", () => {
      saveSession(ACCOUNT_ALICE, { owner: "alice" });
      saveSession(ACCOUNT_BOB, { owner: "bob" });

      clearSession(ACCOUNT_ALICE);

      expect(localStorage.getItem(keyFor(ACCOUNT_ALICE))).toBeNull();
      expect(localStorage.getItem(keyFor(ACCOUNT_BOB))).not.toBeNull();
    });

    it("does nothing for null or empty account IDs", () => {
      saveSession(ACCOUNT_ALICE, { owner: "alice" });

      expect(() => {
        clearSession(null);
        clearSession(undefined);
        clearSession("");
      }).not.toThrow();

      expect(localStorage.getItem(keyFor(ACCOUNT_ALICE))).not.toBeNull();
      expect(localStorage.length).toBe(1);
    });

    it("does not escape errors when localStorage.removeItem throws", () => {
      saveSession(ACCOUNT_ALICE, { owner: "alice" });
      vi.mocked(localStorage.removeItem).mockImplementationOnce(() => {
        throw new Error("storage blocked");
      });

      expect(() => clearSession(ACCOUNT_ALICE)).not.toThrow();
    });
  });

  describe("purgeForeignSessions", () => {
    it("removes other accounts' session keys", () => {
      saveSession(ACCOUNT_ALICE, { owner: "alice" });
      saveSession(ACCOUNT_BOB, { owner: "bob" });
      saveSession("account-charlie", { owner: "charlie" });

      purgeForeignSessions(ACCOUNT_ALICE);

      expect(localStorage.getItem(keyFor(ACCOUNT_BOB))).toBeNull();
      expect(localStorage.getItem(keyFor("account-charlie"))).toBeNull();
      expect(localStorage.getItem(keyFor(ACCOUNT_ALICE))).not.toBeNull();
    });

    it("removes the legacy fluxora:session-recovery key", () => {
      localStorage.setItem(LEGACY_KEY, JSON.stringify({ old: true }));
      saveSession(ACCOUNT_ALICE, { owner: "alice" });

      purgeForeignSessions(ACCOUNT_ALICE);

      expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
    });

    it("preserves the caller's own session key", () => {
      saveSession(ACCOUNT_ALICE, { owner: "alice" });
      const aliceRaw = localStorage.getItem(keyFor(ACCOUNT_ALICE));

      purgeForeignSessions(ACCOUNT_ALICE);

      expect(localStorage.getItem(keyFor(ACCOUNT_ALICE))).toBe(aliceRaw);
    });

    it("preserves unrelated localStorage keys", () => {
      localStorage.setItem("unrelated:key", "keep-me");
      localStorage.setItem("fluxora:session-recovery:v2:other", "keep-me-too");
      saveSession(ACCOUNT_BOB, { owner: "bob" });

      purgeForeignSessions(ACCOUNT_ALICE);

      expect(localStorage.getItem("unrelated:key")).toBe("keep-me");
      expect(localStorage.getItem("fluxora:session-recovery:v2:other")).toBe(
        "keep-me-too",
      );
      expect(localStorage.getItem(keyFor(ACCOUNT_BOB))).toBeNull();
    });

    it("removes all account-scoped keys when no account is given", () => {
      saveSession(ACCOUNT_ALICE, { owner: "alice" });
      saveSession(ACCOUNT_BOB, { owner: "bob" });
      localStorage.setItem(LEGACY_KEY, "legacy");
      localStorage.setItem("unrelated:key", "keep-me");

      purgeForeignSessions(null);

      expect(localStorage.getItem(keyFor(ACCOUNT_ALICE))).toBeNull();
      expect(localStorage.getItem(keyFor(ACCOUNT_BOB))).toBeNull();
      expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
      expect(localStorage.getItem("unrelated:key")).toBe("keep-me");
    });

    it("does not escape errors when localStorage throws", () => {
      vi.mocked(localStorage.key).mockImplementationOnce(() => {
        throw new Error("storage blocked");
      });

      expect(() => purgeForeignSessions(ACCOUNT_ALICE)).not.toThrow();
    });

    it("does not escape errors when localStorage.removeItem throws", () => {
      localStorage.setItem(LEGACY_KEY, "legacy");
      vi.mocked(localStorage.removeItem).mockImplementationOnce(() => {
        throw new Error("storage blocked");
      });

      expect(() => purgeForeignSessions(ACCOUNT_ALICE)).not.toThrow();
    });
  });

  describe("throwing storage", () => {
    it("does not escape errors when setItem and getItem throw", () => {
      vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
        throw new Error("setItem failed");
      });
      vi.mocked(localStorage.getItem).mockImplementationOnce(() => {
        throw new Error("getItem failed");
      });

      expect(() => saveSession(ACCOUNT_ALICE, { ok: true })).not.toThrow();
      expect(() => loadSession(ACCOUNT_ALICE)).not.toThrow();
      expect(loadSession(ACCOUNT_ALICE)).toBeNull();
    });

    it("does not escape errors when all storage methods throw", () => {
      vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
        throw new Error("setItem failed");
      });
      vi.mocked(localStorage.getItem).mockImplementationOnce(() => {
        throw new Error("getItem failed");
      });
      vi.mocked(localStorage.removeItem).mockImplementationOnce(() => {
        throw new Error("removeItem failed");
      });
      vi.mocked(localStorage.key).mockImplementationOnce(() => {
        throw new Error("key failed");
      });

      expect(() => saveSession(ACCOUNT_ALICE, { ok: true })).not.toThrow();
      expect(() => loadSession(ACCOUNT_ALICE)).not.toThrow();
      expect(() => clearSession(ACCOUNT_ALICE)).not.toThrow();
      expect(() => purgeForeignSessions(ACCOUNT_ALICE)).not.toThrow();
    });
  });
});

// Type-level sanity check that the exported interface matches the loaded shape.
const _sample: RecoverableSession<{ ok: boolean }> = {
  accountId: ACCOUNT_ALICE,
  savedAt: 0,
  state: { ok: true },
};
void _sample;
