import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSecurityGate } from "../useSecurityGate";
import { SECURITY_GATE_ERRORS } from "../../lib/securityGate";

const ACCOUNT_A = "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN";
const ACCOUNT_B = "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT";

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

function credentialWithRawId(rawId: Uint8Array) {
  return {
    rawId: rawId.buffer.slice(
      rawId.byteOffset,
      rawId.byteOffset + rawId.byteLength,
    ),
    type: "public-key",
  } as unknown as PublicKeyCredential;
}

function setNavigatorCredentials(value: unknown) {
  Object.defineProperty(navigator, "credentials", {
    value,
    configurable: true,
    writable: true,
  });
}

async function flushAsync() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function enterDigits(
  result: { current: ReturnType<typeof useSecurityGate> },
  digits: string,
  handlerName: "handleEnrollPinKeyPress" | "handleVerifyPinKeyPress",
) {
  for (const digit of digits) {
    await act(async () => {
      await result.current[handlerName](digit);
    });
  }
}

async function completePinEnrollment(
  result: { current: ReturnType<typeof useSecurityGate> },
  pin = "1234",
) {
  await enterDigits(result, pin, "handleEnrollPinKeyPress");
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  expect(result.current.enrollmentStep).toBe("confirm-pin");

  await enterDigits(result, pin, "handleEnrollPinKeyPress");
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  expect(result.current.enrollmentStep).toBe("success");
  expect(result.current.isSecurityGateEnabled).toBe(true);
}

async function enrollWithPin(
  result: { current: ReturnType<typeof useSecurityGate> },
  pin = "1234",
) {
  await act(async () => {
    result.current.handleToggleSecurityGate();
  });

  if (result.current.enrollmentStep === "check-support") {
    await act(async () => {
      result.current.continueToPinSetup();
    });
  }

  await completePinEnrollment(result, pin);
}

async function enrollWithBiometricsAndPin(
  result: { current: ReturnType<typeof useSecurityGate> },
  pin = "1234",
) {
  await act(async () => {
    result.current.handleToggleSecurityGate();
  });
  expect(result.current.enrollmentStep).toBe("check-support");

  await act(async () => {
    await result.current.triggerBiometricEnrollment();
  });
  expect(result.current.enrollmentStep).toBe("set-pin");
  expect(result.current.isBiometricEnrolled).toBe(true);
  expect(result.current.credentialId).toBeTruthy();

  await completePinEnrollment(result, pin);
}

describe("useSecurityGate", () => {
  let createMock: ReturnType<typeof vi.fn>;
  let getMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    createMock = vi.fn();
    getMock = vi.fn();
    vi.stubGlobal("PublicKeyCredential", {
      isUserVerifyingPlatformAuthenticatorAvailable: vi
        .fn()
        .mockResolvedValue(true),
    });
    setNavigatorCredentials({ create: createMock, get: getMock });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    setNavigatorCredentials(undefined);
  });

  it("detects platform authenticator support and exposes it", async () => {
    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A }),
    );

    await flushAsync();

    expect(result.current.isBiometricSupported).toBe(true);
  });

  it("never auto-succeeds when WebAuthn is unsupported; falls back to PIN", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    setNavigatorCredentials(undefined);
    const onWithdrawVerified = vi.fn();

    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A, onWithdrawVerified }),
    );
    await flushAsync();

    expect(result.current.isBiometricSupported).toBe(false);
    await enrollWithPin(result);

    act(() => {
      result.current.beginVerification("withdraw");
    });

    expect(result.current.verifyState).toBe("unsupported-device-fallback");
    expect(result.current.isVerifyModalOpen).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    await flushAsync();

    expect(result.current.verifyState).toBe("unsupported-device-fallback");
    expect(onWithdrawVerified).not.toHaveBeenCalled();
  });

  it("does not auto-enroll biometrics when enrollment is unsupported", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    setNavigatorCredentials(undefined);

    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A }),
    );
    await flushAsync();

    act(() => {
      result.current.handleToggleSecurityGate();
    });
    expect(result.current.enrollmentStep).toBe("set-pin");

    await act(async () => {
      await result.current.triggerBiometricEnrollment();
    });

    expect(result.current.isBiometricEnrolled).toBe(false);
    expect(result.current.credentialId).toBeNull();
    expect(result.current.enrollmentError).toBe(
      SECURITY_GATE_ERRORS.biometricRegistrationUnsupported,
    );
  });

  it("enrolls with random user id and stores only a hashed PIN verifier", async () => {
    const enrolledRawId = bytes(1, 2, 3, 4, 5);
    createMock.mockResolvedValue(credentialWithRawId(enrolledRawId));

    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A }),
    );
    await flushAsync();

    act(() => {
      result.current.handleToggleSecurityGate();
    });
    expect(result.current.enrollmentStep).toBe("check-support");

    await act(async () => {
      await result.current.triggerBiometricEnrollment();
    });

    expect(createMock).toHaveBeenCalledTimes(1);
    const createOptions = createMock.mock
      .calls[0][0] as CredentialCreationOptions;
    expect(createOptions.publicKey?.user.id).toHaveLength(16);
    expect(Array.from(createOptions.publicKey?.user.id ?? [])).not.toEqual([
      1, 2, 3, 4,
    ]);
    expect(createOptions.publicKey?.user.name).toBe(ACCOUNT_A);
    expect(result.current.enrollmentStep).toBe("set-pin");
    expect(result.current.isBiometricEnrolled).toBe(true);
    expect(result.current.credentialId).toBeTruthy();

    await enterDigits(result, "1234", "handleEnrollPinKeyPress");
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    await enterDigits(result, "1234", "handleEnrollPinKeyPress");
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    expect(result.current.enrollmentStep).toBe("success");
    expect(result.current.isSecurityGateEnabled).toBe(true);
    expect(result.current.pinValue).toBe("");
    expect(result.current.confirmPinValue).toBe("");
    expect(result.current.pinHash).not.toBe("1234");
    expect(result.current.pinSalt).toBeTruthy();
  });

  it("rejects a credential id that does not match the enrolled credential", async () => {
    const enrolledRawId = bytes(1, 2, 3, 4, 5);
    createMock.mockResolvedValue(credentialWithRawId(enrolledRawId));
    getMock.mockResolvedValue(credentialWithRawId(bytes(5, 4, 3, 2, 1)));
    const onWithdrawVerified = vi.fn();

    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A, onWithdrawVerified }),
    );
    await flushAsync();
    await enrollWithBiometricsAndPin(result);

    act(() => {
      result.current.beginVerification("withdraw");
    });
    await flushAsync();

    expect(getMock).toHaveBeenCalledTimes(1);
    expect(result.current.verifyState).toBe("prompt-failed");
    expect(result.current.verifyError).toBe(
      SECURITY_GATE_ERRORS.credentialMismatch,
    );

    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    expect(onWithdrawVerified).not.toHaveBeenCalled();
  });

  it("passes allowCredentials for the enrolled credential and succeeds only after matching rawId", async () => {
    const enrolledRawId = bytes(1, 2, 3, 4, 5);
    createMock.mockResolvedValue(credentialWithRawId(enrolledRawId));
    getMock.mockResolvedValue(credentialWithRawId(enrolledRawId));
    const onWithdrawVerified = vi.fn();

    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A, onWithdrawVerified }),
    );
    await flushAsync();
    await enrollWithBiometricsAndPin(result);

    act(() => {
      result.current.beginVerification("withdraw");
    });
    await flushAsync();

    expect(getMock).toHaveBeenCalledTimes(1);
    const getOptions = getMock.mock.calls[0][0] as CredentialRequestOptions;
    expect(getOptions.publicKey?.allowCredentials).toHaveLength(1);
    expect(
      Array.from(getOptions.publicKey?.allowCredentials?.[0].id as Uint8Array),
    ).toEqual(Array.from(enrolledRawId));
    expect(result.current.verifyState).toBe("prompt-succeeded");

    await act(async () => {
      vi.advanceTimersByTime(999);
    });
    expect(onWithdrawVerified).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(onWithdrawVerified).toHaveBeenCalledTimes(1);
  });

  it("maps NotAllowedError to prompt-cancelled without succeeding", async () => {
    const enrolledRawId = bytes(1, 2, 3, 4, 5);
    createMock.mockResolvedValue(credentialWithRawId(enrolledRawId));
    getMock.mockRejectedValue(
      Object.assign(new Error("user cancelled"), { name: "NotAllowedError" }),
    );
    const onWithdrawVerified = vi.fn();

    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A, onWithdrawVerified }),
    );
    await flushAsync();
    await enrollWithBiometricsAndPin(result);

    act(() => {
      result.current.beginVerification("withdraw");
    });
    await flushAsync();

    expect(result.current.verifyState).toBe("prompt-cancelled");
    expect(result.current.verifyError).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    expect(onWithdrawVerified).not.toHaveBeenCalled();
  });

  it("keeps the gate locked on a PIN mismatch and unlocks only on the correct PIN", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    setNavigatorCredentials(undefined);
    const onWithdrawVerified = vi.fn();

    const { result } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A, onWithdrawVerified }),
    );
    await flushAsync();
    await enrollWithPin(result, "1234");

    act(() => {
      result.current.beginVerification("withdraw");
    });
    expect(result.current.verifyState).toBe("unsupported-device-fallback");

    await enterDigits(result, "0000", "handleVerifyPinKeyPress");

    expect(result.current.verifyState).toBe("unsupported-device-fallback");
    expect(result.current.verifyError).toBe(SECURITY_GATE_ERRORS.incorrectPin);
    expect(result.current.isSecurityGateEnabled).toBe(true);
    expect(result.current.verifyPinValue).toBe("");

    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    expect(onWithdrawVerified).not.toHaveBeenCalled();

    await enterDigits(result, "1234", "handleVerifyPinKeyPress");
    expect(result.current.verifyState).toBe("prompt-succeeded");

    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(onWithdrawVerified).toHaveBeenCalledTimes(1);
    expect(result.current.isVerifyModalOpen).toBe(false);
  });

  it("resets enrollment, enabled state, and modals when the account changes", async () => {
    const enrolledRawId = bytes(1, 2, 3, 4, 5);
    createMock.mockResolvedValue(credentialWithRawId(enrolledRawId));

    const { result, rerender } = renderHook(
      ({ accountId }: { accountId: string }) => useSecurityGate({ accountId }),
      { initialProps: { accountId: ACCOUNT_A } },
    );
    await flushAsync();
    await enrollWithPin(result);

    expect(result.current.isSecurityGateEnabled).toBe(true);
    expect(result.current.pinHash).toBeTruthy();

    rerender({ accountId: ACCOUNT_B });
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.isSecurityGateEnabled).toBe(false);
    expect(result.current.isBiometricEnrolled).toBe(false);
    expect(result.current.credentialId).toBeNull();
    expect(result.current.pinHash).toBeNull();
    expect(result.current.pinSalt).toBeNull();
    expect(result.current.isEnrollmentModalOpen).toBe(false);
    expect(result.current.isVerifyModalOpen).toBe(false);
  });

  it("clears pending success timers when the modal closes or the hook unmounts", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    setNavigatorCredentials(undefined);
    const onWithdrawVerified = vi.fn();

    const { result, unmount } = renderHook(() =>
      useSecurityGate({ accountId: ACCOUNT_A, onWithdrawVerified }),
    );
    await flushAsync();
    await enrollWithPin(result);

    act(() => {
      result.current.beginVerification("withdraw");
    });
    await enterDigits(result, "1234", "handleVerifyPinKeyPress");
    expect(result.current.verifyState).toBe("prompt-succeeded");

    act(() => {
      result.current.closeVerification();
    });
    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    expect(onWithdrawVerified).not.toHaveBeenCalled();

    act(() => {
      result.current.beginVerification("withdraw");
    });
    await enterDigits(result, "1234", "handleVerifyPinKeyPress");
    expect(result.current.verifyState).toBe("prompt-succeeded");

    unmount();
    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });
    expect(onWithdrawVerified).not.toHaveBeenCalled();
  });
});
