/**
 * Pure state machine, WebAuthn option builders, and PIN hashing helpers for
 * the recipient local security gate. All credential material stays in memory;
 * nothing in this module reads or writes browser storage.
 */

export const PIN_LENGTH = 4;
export const CREDENTIAL_USER_ID_BYTES = 16;
export const PIN_SALT_BYTES = 16;
export const WEBAUTHN_CHALLENGE_BYTES = 32;
export const WEBAUTHN_TIMEOUT_MS = 60_000;

export const SECURITY_GATE_ERRORS = {
  pinsDoNotMatch: "recipient.security.errors.pinsDoNotMatch",
  incorrectPin: "recipient.security.errors.incorrectPin",
  pinSetupFailed: "recipient.security.errors.pinSetupFailed",
  biometricRegistrationFailed:
    "recipient.security.errors.biometricRegistrationFailed",
  biometricRegistrationCancelled:
    "recipient.security.errors.biometricRegistrationCancelled",
  biometricRegistrationUnsupported:
    "recipient.security.errors.biometricRegistrationUnsupported",
  biometricVerificationFailed:
    "recipient.security.errors.biometricVerificationFailed",
  biometricVerificationUnsupported:
    "recipient.security.errors.biometricVerificationUnsupported",
  credentialMismatch: "recipient.security.errors.credentialMismatch",
} as const;

export type SecurityGateErrorKey =
  (typeof SECURITY_GATE_ERRORS)[keyof typeof SECURITY_GATE_ERRORS];

export type EnrollmentStep =
  | "check-support"
  | "set-pin"
  | "confirm-pin"
  | "success";

export type VerificationState =
  | "idle"
  | "prompt-active"
  | "prompt-succeeded"
  | "prompt-failed"
  | "prompt-cancelled"
  | "unsupported-device-fallback";

export type SecurityGateActionType = "withdraw" | "disable_gate";

export interface SecurityGateState {
  isBiometricSupported: boolean;
  isBiometricEnrolled: boolean;
  isSecurityGateEnabled: boolean;
  credentialId: string | null;
  pinSalt: string | null;
  pinHash: string | null;
  enrollmentStep: EnrollmentStep;
  enrollmentError: string | null;
  isEnrollmentModalOpen: boolean;
  verifyState: VerificationState;
  verifyActionType: SecurityGateActionType;
  verifyError: string | null;
  isVerifyModalOpen: boolean;
  verificationAttempt: number;
}

export type SecurityGateAction =
  | { type: "SET_BIOMETRIC_SUPPORT"; supported: boolean }
  | { type: "OPEN_ENROLLMENT"; step: EnrollmentStep }
  | { type: "CLOSE_ENROLLMENT" }
  | { type: "SET_ENROLLMENT_STEP"; step: EnrollmentStep }
  | { type: "SET_ENROLLMENT_ERROR"; error: string | null }
  | { type: "BIOMETRIC_ENROLLED"; credentialId: string }
  | { type: "GATE_ENABLED"; pinSalt: string; pinHash: string }
  | { type: "GATE_DISABLED" }
  | {
      type: "START_VERIFICATION";
      actionType: SecurityGateActionType;
      verificationState: VerificationState;
    }
  | {
      type: "SET_VERIFY_STATE";
      verificationState: VerificationState;
      error?: string | null;
    }
  | { type: "RETRY_BIOMETRIC_VERIFICATION" }
  | { type: "CLOSE_VERIFICATION" }
  | { type: "RESET" };

export function createInitialSecurityGateState(
  overrides: Partial<SecurityGateState> = {},
): SecurityGateState {
  return {
    isBiometricSupported: false,
    isBiometricEnrolled: false,
    isSecurityGateEnabled: false,
    credentialId: null,
    pinSalt: null,
    pinHash: null,
    enrollmentStep: "check-support",
    enrollmentError: null,
    isEnrollmentModalOpen: false,
    verifyState: "idle",
    verifyActionType: "withdraw",
    verifyError: null,
    isVerifyModalOpen: false,
    verificationAttempt: 0,
    ...overrides,
  };
}

export function canVerifyWithBiometrics(
  state: Pick<
    SecurityGateState,
    "isBiometricSupported" | "isBiometricEnrolled" | "credentialId"
  >,
): boolean {
  return (
    state.isBiometricSupported &&
    state.isBiometricEnrolled &&
    Boolean(state.credentialId)
  );
}

export function resolveInitialVerificationState(
  state: Pick<
    SecurityGateState,
    "isBiometricSupported" | "isBiometricEnrolled" | "credentialId"
  >,
): VerificationState {
  return canVerifyWithBiometrics(state)
    ? "prompt-active"
    : "unsupported-device-fallback";
}

export function securityGateReducer(
  state: SecurityGateState,
  action: SecurityGateAction,
): SecurityGateState {
  switch (action.type) {
    case "SET_BIOMETRIC_SUPPORT":
      return { ...state, isBiometricSupported: action.supported };

    case "OPEN_ENROLLMENT":
      return {
        ...state,
        enrollmentStep: action.step,
        enrollmentError: null,
        isEnrollmentModalOpen: true,
      };

    case "CLOSE_ENROLLMENT":
      return {
        ...state,
        isEnrollmentModalOpen: false,
        enrollmentError: null,
      };

    case "SET_ENROLLMENT_STEP":
      return { ...state, enrollmentStep: action.step, enrollmentError: null };

    case "SET_ENROLLMENT_ERROR":
      return { ...state, enrollmentError: action.error };

    case "BIOMETRIC_ENROLLED":
      return {
        ...state,
        isBiometricEnrolled: true,
        credentialId: action.credentialId,
        enrollmentStep: "set-pin",
        enrollmentError: null,
      };

    case "GATE_ENABLED":
      return {
        ...state,
        isSecurityGateEnabled: true,
        pinSalt: action.pinSalt,
        pinHash: action.pinHash,
        enrollmentStep: "success",
        enrollmentError: null,
      };

    case "GATE_DISABLED":
      return {
        ...state,
        isBiometricEnrolled: false,
        isSecurityGateEnabled: false,
        credentialId: null,
        pinSalt: null,
        pinHash: null,
        verifyState: "idle",
        verifyActionType: "withdraw",
        verifyError: null,
        isVerifyModalOpen: false,
      };

    case "START_VERIFICATION":
      return {
        ...state,
        isVerifyModalOpen: true,
        verifyActionType: action.actionType,
        verifyState: action.verificationState,
        verifyError: null,
        verificationAttempt:
          action.verificationState === "prompt-active"
            ? state.verificationAttempt + 1
            : state.verificationAttempt,
      };

    case "SET_VERIFY_STATE":
      return {
        ...state,
        verifyState: action.verificationState,
        verifyError: action.error ?? null,
        verificationAttempt:
          action.verificationState === "prompt-active"
            ? state.verificationAttempt + 1
            : state.verificationAttempt,
      };

    case "RETRY_BIOMETRIC_VERIFICATION":
      return {
        ...state,
        verifyState: "prompt-active",
        verifyError: null,
        verificationAttempt: state.verificationAttempt + 1,
      };

    case "CLOSE_VERIFICATION":
      return {
        ...state,
        isVerifyModalOpen: false,
        verifyState: "idle",
        verifyActionType: "withdraw",
        verifyError: null,
      };

    case "RESET":
      return createInitialSecurityGateState({
        isBiometricSupported: state.isBiometricSupported,
      });

    default:
      return state;
  }
}

export function appendPinDigit(
  current: string,
  key: string,
): { value: string; complete: boolean } {
  if (key === "backspace") {
    return { value: current.slice(0, -1), complete: false };
  }
  if (key === "clear") {
    return { value: "", complete: false };
  }
  if (!/^\d$/.test(key) || current.length >= PIN_LENGTH) {
    return { value: current, complete: false };
  }
  const value = current + key;
  return { value, complete: value.length === PIN_LENGTH };
}

function getGlobalScope(): Record<string, unknown> {
  if (typeof window !== "undefined")
    return window as unknown as Record<string, unknown>;
  return globalThis as unknown as Record<string, unknown>;
}

export interface PublicKeyCredentialConstructorLike {
  isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
}

export interface CredentialsContainerLike {
  create?: (options?: CredentialCreationOptions) => Promise<Credential | null>;
  get?: (options?: CredentialRequestOptions) => Promise<Credential | null>;
}

export function getPublicKeyCredentialCtor():
  | PublicKeyCredentialConstructorLike
  | undefined {
  const scope = getGlobalScope();
  const fromScope = scope.PublicKeyCredential;
  if (fromScope) {
    return fromScope as PublicKeyCredentialConstructorLike;
  }
  const fromGlobal =
    typeof globalThis !== "undefined"
      ? (globalThis as unknown as Record<string, unknown>).PublicKeyCredential
      : undefined;
  return fromGlobal as PublicKeyCredentialConstructorLike | undefined;
}

export function getCredentialsContainer():
  | CredentialsContainerLike
  | undefined {
  const navigators: Array<unknown> = [];
  if (typeof window !== "undefined" && window.navigator) {
    navigators.push(window.navigator);
  }
  if (typeof navigator !== "undefined") {
    navigators.push(navigator);
  }
  for (const candidate of navigators) {
    const credentials = (candidate as { credentials?: unknown } | null)
      ?.credentials;
    if (credentials) {
      return credentials as CredentialsContainerLike;
    }
  }
  return undefined;
}

export async function detectPlatformAuthenticatorSupport(): Promise<boolean> {
  const ctor = getPublicKeyCredentialCtor();
  const credentials = getCredentialsContainer();

  if (
    !ctor ||
    typeof ctor.isUserVerifyingPlatformAuthenticatorAvailable !== "function"
  ) {
    return false;
  }
  if (
    typeof credentials?.create !== "function" ||
    typeof credentials?.get !== "function"
  ) {
    return false;
  }

  try {
    return Boolean(await ctor.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export function generateRandomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  const cryptoApi = typeof crypto !== "undefined" ? crypto : undefined;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
    throw new Error("Secure random number generation is unavailable.");
  }
  cryptoApi.getRandomValues(bytes);
  return bytes;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const maxLength = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLength; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function generatePinSalt(): string {
  return base64UrlEncode(generateRandomBytes(PIN_SALT_BYTES));
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const subtle = typeof crypto !== "undefined" ? crypto.subtle : undefined;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error("Web Crypto is unavailable.");
  }
  const saltBytes = base64UrlDecode(salt);
  const pinBytes = new TextEncoder().encode(pin);
  const input = new Uint8Array(saltBytes.length + pinBytes.length);
  input.set(saltBytes, 0);
  input.set(pinBytes, saltBytes.length);
  const digest = await subtle.digest("SHA-256", input);
  return base64UrlEncode(new Uint8Array(digest));
}

export async function verifyPin(
  pin: string,
  salt: string,
  expectedHash: string,
): Promise<boolean> {
  if (!pin || !salt || !expectedHash) return false;
  try {
    const actualHash = await hashPin(pin, salt);
    return constantTimeEqualBytes(
      base64UrlDecode(actualHash),
      base64UrlDecode(expectedHash),
    );
  } catch {
    return false;
  }
}

export interface RegistrationOptionsInput {
  walletAddress?: string | null;
  challenge?: Uint8Array<ArrayBuffer>;
  userId?: Uint8Array<ArrayBuffer>;
  timeout?: number;
}

export function buildRegistrationOptions(
  input: RegistrationOptionsInput = {},
): PublicKeyCredentialCreationOptions {
  const challenge =
    input.challenge ?? generateRandomBytes(WEBAUTHN_CHALLENGE_BYTES);
  const userId = input.userId ?? generateRandomBytes(CREDENTIAL_USER_ID_BYTES);
  const walletAddress = input.walletAddress?.trim() || "recipient";

  return {
    challenge,
    rp: { name: "Fluxora" },
    user: {
      id: userId,
      name: walletAddress,
      displayName: "Recipient",
    },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }],
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "required",
    },
    timeout: input.timeout ?? WEBAUTHN_TIMEOUT_MS,
  };
}

export interface AssertionOptionsInput {
  credentialId: string;
  challenge?: Uint8Array<ArrayBuffer>;
  timeout?: number;
}

export function buildAssertionOptions(
  input: AssertionOptionsInput,
): PublicKeyCredentialRequestOptions {
  if (!input.credentialId) {
    throw new Error("An enrolled credential id is required.");
  }

  return {
    challenge: input.challenge ?? generateRandomBytes(WEBAUTHN_CHALLENGE_BYTES),
    timeout: input.timeout ?? WEBAUTHN_TIMEOUT_MS,
    userVerification: "required",
    allowCredentials: [
      {
        type: "public-key",
        id: base64UrlDecode(input.credentialId),
      },
    ],
  };
}

export function getCredentialRawId(credential: unknown): string | null {
  if (!credential || typeof credential !== "object") return null;

  const rawId = (credential as { rawId?: unknown }).rawId;
  let bytes: Uint8Array | null = null;

  if (rawId instanceof ArrayBuffer) {
    bytes = new Uint8Array(rawId);
  } else if (ArrayBuffer.isView(rawId)) {
    bytes = new Uint8Array(rawId.buffer, rawId.byteOffset, rawId.byteLength);
  }

  if (!bytes || bytes.length === 0) return null;
  return base64UrlEncode(bytes);
}

export function credentialMatchesId(
  credential: unknown,
  expectedCredentialId: string,
): boolean {
  const actualCredentialId = getCredentialRawId(credential);
  if (!actualCredentialId || !expectedCredentialId) return false;

  try {
    return constantTimeEqualBytes(
      base64UrlDecode(actualCredentialId),
      base64UrlDecode(expectedCredentialId),
    );
  } catch {
    return false;
  }
}

export function isCredentialCancellationError(error: unknown): boolean {
  const name = (error as { name?: string } | null | undefined)?.name;
  return name === "NotAllowedError" || name === "AbortError";
}
