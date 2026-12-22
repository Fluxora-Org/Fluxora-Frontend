import { describe, expect, it } from "vitest";
import {
  CREDENTIAL_USER_ID_BYTES,
  PIN_LENGTH,
  PIN_SALT_BYTES,
  SECURITY_GATE_ERRORS,
  WEBAUTHN_CHALLENGE_BYTES,
  appendPinDigit,
  base64UrlDecode,
  base64UrlEncode,
  buildAssertionOptions,
  buildRegistrationOptions,
  constantTimeEqualBytes,
  createInitialSecurityGateState,
  credentialMatchesId,
  getCredentialRawId,
  hashPin,
  isCredentialCancellationError,
  resolveInitialVerificationState,
  securityGateReducer,
  verifyPin,
} from "../securityGate";

function credentialWithRawId(credentialId: Uint8Array) {
  return {
    rawId: credentialId.buffer.slice(
      credentialId.byteOffset,
      credentialId.byteOffset + credentialId.byteLength,
    ),
    type: "public-key",
  };
}

describe("securityGate WebAuthn option builders", () => {
  it("builds registration options with random user id and wallet-derived name", () => {
    const walletAddress =
      "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN";
    const options = buildRegistrationOptions({ walletAddress });

    expect(options.challenge).toBeInstanceOf(Uint8Array);
    expect(options.challenge?.length).toBe(WEBAUTHN_CHALLENGE_BYTES);
    expect(options.user.id).toBeInstanceOf(Uint8Array);
    expect(options.user.id.length).toBe(CREDENTIAL_USER_ID_BYTES);
    expect(Array.from(options.user.id)).not.toEqual([1, 2, 3, 4]);
    expect(options.user.name).toBe(walletAddress);
    expect(options.rp.name).toBe("Fluxora");
    expect(options.authenticatorSelection?.authenticatorAttachment).toBe(
      "platform",
    );
    expect(options.authenticatorSelection?.userVerification).toBe("required");
    expect(options.pubKeyCredParams).toEqual([{ type: "public-key", alg: -7 }]);
  });

  it("generates a fresh user id per registration attempt", () => {
    const first = buildRegistrationOptions({ walletAddress: "GADDR" });
    const second = buildRegistrationOptions({ walletAddress: "GADDR" });

    expect(base64UrlEncode(first.user.id)).not.toBe(
      base64UrlEncode(second.user.id),
    );
  });

  it("builds assertion options bound to the enrolled credential id", () => {
    const credentialBytes = new Uint8Array([9, 8, 7, 6, 5]);
    const credentialId = base64UrlEncode(credentialBytes);
    const options = buildAssertionOptions({ credentialId });

    expect(options.userVerification).toBe("required");
    expect(options.challenge?.length).toBe(WEBAUTHN_CHALLENGE_BYTES);
    expect(options.allowCredentials).toHaveLength(1);
    expect(options.allowCredentials?.[0].type).toBe("public-key");
    expect(options.allowCredentials?.[0].id).toBeInstanceOf(Uint8Array);
    expect(Array.from(options.allowCredentials?.[0].id as Uint8Array)).toEqual(
      Array.from(credentialBytes),
    );
  });

  it("rejects assertion options without an enrolled credential id", () => {
    expect(() => buildAssertionOptions({ credentialId: "" })).toThrow();
  });
});

describe("securityGate credential matching", () => {
  it("extracts and matches rawId from ArrayBuffer and ArrayBufferView credentials", () => {
    const bytes = new Uint8Array([1, 3, 3, 7]);
    const id = base64UrlEncode(bytes);

    expect(getCredentialRawId(credentialWithRawId(bytes))).toBe(id);
    expect(getCredentialRawId({ rawId: bytes })).toBe(id);
    expect(credentialMatchesId(credentialWithRawId(bytes), id)).toBe(true);
    expect(credentialMatchesId({ rawId: bytes }, id)).toBe(true);
  });

  it("rejects credentials with a different or missing rawId", () => {
    const enrolled = base64UrlEncode(new Uint8Array([1, 2, 3, 4]));
    const wrong = credentialWithRawId(new Uint8Array([4, 3, 2, 1]));

    expect(credentialMatchesId(wrong, enrolled)).toBe(false);
    expect(credentialMatchesId({}, enrolled)).toBe(false);
    expect(credentialMatchesId(null, enrolled)).toBe(false);
    expect(getCredentialRawId({ rawId: new Uint8Array() })).toBeNull();
  });

  it("classifies NotAllowedError and AbortError as cancellation", () => {
    expect(isCredentialCancellationError({ name: "NotAllowedError" })).toBe(
      true,
    );
    expect(isCredentialCancellationError({ name: "AbortError" })).toBe(true);
    expect(isCredentialCancellationError({ name: "SecurityError" })).toBe(
      false,
    );
    expect(isCredentialCancellationError(new Error("boom"))).toBe(false);
  });
});

describe("securityGate PIN hashing", () => {
  it("hashes with a per-session salt and verifies only the matching PIN", async () => {
    const salt = base64UrlEncode(new Uint8Array(PIN_SALT_BYTES).fill(7));
    const hash = await hashPin("1234", salt);

    expect(hash).not.toBe("1234");
    expect(hash).not.toContain("1234");
    await expect(verifyPin("1234", salt, hash)).resolves.toBe(true);
    await expect(verifyPin("4321", salt, hash)).resolves.toBe(false);
    await expect(verifyPin("", salt, hash)).resolves.toBe(false);
  });

  it("produces different hashes for the same PIN under different salts", async () => {
    const saltA = base64UrlEncode(new Uint8Array(PIN_SALT_BYTES).fill(1));
    const saltB = base64UrlEncode(new Uint8Array(PIN_SALT_BYTES).fill(2));

    const hashA = await hashPin("1234", saltA);
    const hashB = await hashPin("1234", saltB);

    expect(hashA).not.toBe(hashB);
    await expect(verifyPin("1234", saltA, hashA)).resolves.toBe(true);
    await expect(verifyPin("1234", saltA, hashB)).resolves.toBe(false);
  });

  it("compares byte arrays without short-circuiting on content", () => {
    expect(
      constantTimeEqualBytes(
        new Uint8Array([1, 2, 3]),
        new Uint8Array([1, 2, 3]),
      ),
    ).toBe(true);
    expect(
      constantTimeEqualBytes(
        new Uint8Array([1, 2, 3]),
        new Uint8Array([1, 2, 4]),
      ),
    ).toBe(false);
    expect(
      constantTimeEqualBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])),
    ).toBe(false);
  });

  it("round-trips base64url without padding", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = base64UrlEncode(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(Array.from(base64UrlDecode(encoded))).toEqual(Array.from(bytes));
  });
});

describe("securityGate pure state machine", () => {
  it("resolves initial verification state fail-closed", () => {
    expect(
      resolveInitialVerificationState(createInitialSecurityGateState()),
    ).toBe("unsupported-device-fallback");

    const enrolled = createInitialSecurityGateState({
      isBiometricSupported: true,
      isBiometricEnrolled: true,
      credentialId: base64UrlEncode(new Uint8Array([1, 2, 3])),
    });
    expect(resolveInitialVerificationState(enrolled)).toBe("prompt-active");
  });

  it("tracks enrollment -> enabled -> disabled transitions", () => {
    let state = createInitialSecurityGateState();
    state = securityGateReducer(state, {
      type: "SET_BIOMETRIC_SUPPORT",
      supported: true,
    });
    state = securityGateReducer(state, {
      type: "OPEN_ENROLLMENT",
      step: "check-support",
    });
    expect(state.isEnrollmentModalOpen).toBe(true);

    state = securityGateReducer(state, {
      type: "BIOMETRIC_ENROLLED",
      credentialId: "cred-1",
    });
    expect(state.isBiometricEnrolled).toBe(true);
    expect(state.credentialId).toBe("cred-1");
    expect(state.enrollmentStep).toBe("set-pin");

    state = securityGateReducer(state, {
      type: "GATE_ENABLED",
      pinSalt: "salt",
      pinHash: "hash",
    });
    expect(state.isSecurityGateEnabled).toBe(true);
    expect(state.enrollmentStep).toBe("success");

    state = securityGateReducer(state, { type: "GATE_DISABLED" });
    expect(state.isSecurityGateEnabled).toBe(false);
    expect(state.isBiometricEnrolled).toBe(false);
    expect(state.credentialId).toBeNull();
    expect(state.pinHash).toBeNull();
  });

  it("increments the verification attempt across retries", () => {
    let state = createInitialSecurityGateState({
      isBiometricSupported: true,
      isBiometricEnrolled: true,
      credentialId: "cred-1",
    });
    state = securityGateReducer(state, {
      type: "START_VERIFICATION",
      actionType: "withdraw",
      verificationState: "prompt-active",
    });
    expect(state.verificationAttempt).toBe(1);
    expect(state.isVerifyModalOpen).toBe(true);

    state = securityGateReducer(state, {
      type: "RETRY_BIOMETRIC_VERIFICATION",
    });
    expect(state.verificationAttempt).toBe(2);

    state = securityGateReducer(state, {
      type: "SET_VERIFY_STATE",
      verificationState: "prompt-failed",
      error: SECURITY_GATE_ERRORS.credentialMismatch,
    });
    expect(state.verifyState).toBe("prompt-failed");
    expect(state.verifyError).toBe(SECURITY_GATE_ERRORS.credentialMismatch);
    expect(state.verificationAttempt).toBe(2);
  });

  it("reset clears enrollment and verification state but keeps device support", () => {
    let state = createInitialSecurityGateState({
      isBiometricSupported: true,
      isBiometricEnrolled: true,
      isSecurityGateEnabled: true,
      credentialId: "cred-1",
      pinSalt: "salt",
      pinHash: "hash",
      isEnrollmentModalOpen: true,
      isVerifyModalOpen: true,
      verifyState: "prompt-active",
    });

    state = securityGateReducer(state, { type: "RESET" });

    expect(state.isBiometricSupported).toBe(true);
    expect(state.isBiometricEnrolled).toBe(false);
    expect(state.isSecurityGateEnabled).toBe(false);
    expect(state.credentialId).toBeNull();
    expect(state.pinSalt).toBeNull();
    expect(state.pinHash).toBeNull();
    expect(state.isEnrollmentModalOpen).toBe(false);
    expect(state.isVerifyModalOpen).toBe(false);
    expect(state.verifyState).toBe("idle");
  });

  it("appends digits up to the PIN length and handles utility keys", () => {
    let result = appendPinDigit("", "1");
    expect(result).toEqual({ value: "1", complete: false });

    result = appendPinDigit("123", "4");
    expect(result).toEqual({ value: "1234", complete: true });

    expect(appendPinDigit("1234", "5")).toEqual({
      value: "1234",
      complete: false,
    });
    expect(appendPinDigit("1234", "backspace").value).toBe("123");
    expect(appendPinDigit("12", "clear").value).toBe("");
    expect(PIN_LENGTH).toBe(4);
  });
});
