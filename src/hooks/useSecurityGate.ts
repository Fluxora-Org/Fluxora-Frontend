import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  SECURITY_GATE_ERRORS,
  appendPinDigit,
  buildAssertionOptions,
  buildRegistrationOptions,
  canVerifyWithBiometrics,
  credentialMatchesId,
  createInitialSecurityGateState,
  detectPlatformAuthenticatorSupport,
  generatePinSalt,
  getCredentialRawId,
  getCredentialsContainer,
  getPublicKeyCredentialCtor,
  hashPin,
  isCredentialCancellationError,
  resolveInitialVerificationState,
  securityGateReducer,
  verifyPin,
  type SecurityGateActionType,
} from "../lib/securityGate";

export interface UseSecurityGateOptions {
  accountId?: string | null;
  onWithdrawVerified?: () => void;
  onGateDisabled?: () => void;
}

const SUCCESS_DELAY_MS = 1000;
const PIN_STEP_DELAY_MS = 300;

export function useSecurityGate(options: UseSecurityGateOptions = {}) {
  const { accountId = null, onWithdrawVerified, onGateDisabled } = options;

  const [state, dispatch] = useReducer(
    securityGateReducer,
    undefined,
    createInitialSecurityGateState,
  );
  const [pinValue, setPinValue] = useState("");
  const [confirmPinValue, setConfirmPinValue] = useState("");
  const [verifyPinValue, setVerifyPinValue] = useState("");

  const stateRef = useRef(state);
  stateRef.current = state;
  const accountIdRef = useRef(accountId);
  accountIdRef.current = accountId;
  const callbacksRef = useRef({ onWithdrawVerified, onGateDisabled });
  callbacksRef.current = { onWithdrawVerified, onGateDisabled };

  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const operationIdRef = useRef(0);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();
  }, []);

  const schedule = useCallback((callback: () => void, delayMs: number) => {
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      callback();
    }, delayMs);
    timersRef.current.add(timer);
    return timer;
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      operationIdRef.current += 1;
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void detectPlatformAuthenticatorSupport().then((supported) => {
      if (!cancelled) {
        dispatch({ type: "SET_BIOMETRIC_SUPPORT", supported });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const resetGate = useCallback(() => {
    clearTimers();
    operationIdRef.current += 1;
    setPinValue("");
    setConfirmPinValue("");
    setVerifyPinValue("");
    dispatch({ type: "RESET" });
  }, [clearTimers]);

  const previousAccountIdRef = useRef(accountId);
  useEffect(() => {
    if (previousAccountIdRef.current === accountId) return;
    previousAccountIdRef.current = accountId;
    resetGate();
  }, [accountId, resetGate]);

  const finishVerification = useCallback(
    (actionType: SecurityGateActionType) => {
      clearTimers();
      operationIdRef.current += 1;
      setVerifyPinValue("");
      dispatch({ type: "CLOSE_VERIFICATION" });
      if (actionType === "withdraw") {
        callbacksRef.current.onWithdrawVerified?.();
      } else {
        dispatch({ type: "GATE_DISABLED" });
        callbacksRef.current.onGateDisabled?.();
      }
    },
    [clearTimers],
  );

  const scheduleVerificationSuccess = useCallback(
    (operationId: number) => {
      dispatch({
        type: "SET_VERIFY_STATE",
        verificationState: "prompt-succeeded",
      });
      const actionType = stateRef.current.verifyActionType;
      schedule(() => {
        if (operationIdRef.current !== operationId) return;
        if (!stateRef.current.isVerifyModalOpen) return;
        if (stateRef.current.verifyActionType !== actionType) return;
        finishVerification(actionType);
      }, SUCCESS_DELAY_MS);
    },
    [finishVerification, schedule],
  );

  const runBiometricVerification = useCallback(async () => {
    const current = stateRef.current;
    if (!current.isVerifyModalOpen || current.verifyState !== "prompt-active") {
      return;
    }

    if (!current.credentialId || !canVerifyWithBiometrics(current)) {
      dispatch({
        type: "SET_VERIFY_STATE",
        verificationState: "unsupported-device-fallback",
      });
      return;
    }

    const credentials = getCredentialsContainer();
    const publicKeyCredentialCtor = getPublicKeyCredentialCtor();
    if (!publicKeyCredentialCtor || typeof credentials?.get !== "function") {
      dispatch({
        type: "SET_VERIFY_STATE",
        verificationState: "unsupported-device-fallback",
      });
      return;
    }

    const attempt = current.verificationAttempt;
    const operationId = operationIdRef.current;
    const credentialId = current.credentialId;

    let options: PublicKeyCredentialRequestOptions;
    try {
      options = buildAssertionOptions({ credentialId });
    } catch {
      dispatch({
        type: "SET_VERIFY_STATE",
        verificationState: "prompt-failed",
        error: SECURITY_GATE_ERRORS.biometricVerificationFailed,
      });
      return;
    }

    try {
      const assertion = await credentials.get({ publicKey: options });
      if (
        operationIdRef.current !== operationId ||
        stateRef.current.verificationAttempt !== attempt ||
        !stateRef.current.isVerifyModalOpen ||
        stateRef.current.verifyState !== "prompt-active"
      ) {
        return;
      }

      if (!credentialMatchesId(assertion, credentialId)) {
        dispatch({
          type: "SET_VERIFY_STATE",
          verificationState: "prompt-failed",
          error: SECURITY_GATE_ERRORS.credentialMismatch,
        });
        return;
      }

      scheduleVerificationSuccess(operationId);
    } catch (error) {
      if (
        operationIdRef.current !== operationId ||
        stateRef.current.verificationAttempt !== attempt ||
        !stateRef.current.isVerifyModalOpen
      ) {
        return;
      }

      if (isCredentialCancellationError(error)) {
        dispatch({
          type: "SET_VERIFY_STATE",
          verificationState: "prompt-cancelled",
        });
      } else {
        dispatch({
          type: "SET_VERIFY_STATE",
          verificationState: "prompt-failed",
          error: SECURITY_GATE_ERRORS.biometricVerificationFailed,
        });
      }
    }
  }, [scheduleVerificationSuccess]);

  useEffect(() => {
    if (state.isVerifyModalOpen && state.verifyState === "prompt-active") {
      void runBiometricVerification();
    }
  }, [
    state.isVerifyModalOpen,
    state.verifyState,
    state.verificationAttempt,
    runBiometricVerification,
  ]);

  const beginVerification = useCallback(
    (actionType: SecurityGateActionType) => {
      clearTimers();
      operationIdRef.current += 1;
      setVerifyPinValue("");
      const verificationState = resolveInitialVerificationState(
        stateRef.current,
      );
      dispatch({
        type: "START_VERIFICATION",
        actionType,
        verificationState,
      });
    },
    [clearTimers],
  );

  const handleToggleSecurityGate = useCallback(() => {
    const current = stateRef.current;
    if (current.isSecurityGateEnabled) {
      beginVerification("disable_gate");
      return;
    }

    clearTimers();
    operationIdRef.current += 1;
    setPinValue("");
    setConfirmPinValue("");
    dispatch({
      type: "OPEN_ENROLLMENT",
      step: current.isBiometricSupported ? "check-support" : "set-pin",
    });
  }, [beginVerification, clearTimers]);

  const handleUpdatePIN = useCallback(() => {
    clearTimers();
    operationIdRef.current += 1;
    setPinValue("");
    setConfirmPinValue("");
    dispatch({ type: "OPEN_ENROLLMENT", step: "set-pin" });
  }, [clearTimers]);

  const continueToPinSetup = useCallback(() => {
    const current = stateRef.current;
    if (!current.isEnrollmentModalOpen) return;
    if (current.enrollmentStep !== "check-support") return;
    clearTimers();
    setPinValue("");
    setConfirmPinValue("");
    dispatch({ type: "SET_ENROLLMENT_STEP", step: "set-pin" });
  }, [clearTimers]);

  const closeEnrollment = useCallback(() => {
    clearTimers();
    operationIdRef.current += 1;
    setPinValue("");
    setConfirmPinValue("");
    dispatch({ type: "CLOSE_ENROLLMENT" });
  }, [clearTimers]);

  const closeVerification = useCallback(() => {
    clearTimers();
    operationIdRef.current += 1;
    setVerifyPinValue("");
    dispatch({ type: "CLOSE_VERIFICATION" });
  }, [clearTimers]);

  const triggerBiometricEnrollment = useCallback(async () => {
    const current = stateRef.current;
    const operationId = operationIdRef.current;
    dispatch({ type: "SET_ENROLLMENT_ERROR", error: null });

    const credentials = getCredentialsContainer();
    const publicKeyCredentialCtor = getPublicKeyCredentialCtor();
    if (
      !current.isBiometricSupported ||
      !publicKeyCredentialCtor ||
      typeof credentials?.create !== "function"
    ) {
      dispatch({
        type: "SET_ENROLLMENT_ERROR",
        error: SECURITY_GATE_ERRORS.biometricRegistrationUnsupported,
      });
      return;
    }

    try {
      const publicKey = buildRegistrationOptions({
        walletAddress: accountIdRef.current,
      });
      const credential = await credentials.create({ publicKey });
      if (operationIdRef.current !== operationId) return;

      const credentialId = getCredentialRawId(credential);
      if (!credentialId) {
        throw new Error("Credential creation returned no credential id.");
      }
      dispatch({ type: "BIOMETRIC_ENROLLED", credentialId });
    } catch (error) {
      if (operationIdRef.current !== operationId) return;
      dispatch({
        type: "SET_ENROLLMENT_ERROR",
        error: isCredentialCancellationError(error)
          ? SECURITY_GATE_ERRORS.biometricRegistrationCancelled
          : SECURITY_GATE_ERRORS.biometricRegistrationFailed,
      });
    }
  }, []);

  const switchToPinFallback = useCallback(() => {
    const current = stateRef.current;
    if (!current.isVerifyModalOpen) return;
    clearTimers();
    setVerifyPinValue("");
    dispatch({
      type: "SET_VERIFY_STATE",
      verificationState: "unsupported-device-fallback",
    });
  }, [clearTimers]);

  const triggerBiometricVerification = useCallback(() => {
    const current = stateRef.current;
    if (!current.isVerifyModalOpen) return;
    if (!canVerifyWithBiometrics(current)) {
      dispatch({
        type: "SET_VERIFY_STATE",
        verificationState: "unsupported-device-fallback",
      });
      return;
    }
    dispatch({ type: "RETRY_BIOMETRIC_VERIFICATION" });
  }, []);

  const handleEnrollPinKeyPress = useCallback(
    async (key: string) => {
      const current = stateRef.current;
      if (!current.isEnrollmentModalOpen) return;
      if (
        current.enrollmentStep !== "set-pin" &&
        current.enrollmentStep !== "confirm-pin"
      ) {
        return;
      }

      dispatch({ type: "SET_ENROLLMENT_ERROR", error: null });

      if (current.enrollmentStep === "set-pin") {
        const { value, complete } = appendPinDigit(pinValue, key);
        setPinValue(value);
        if (complete) {
          schedule(() => {
            if (
              stateRef.current.isEnrollmentModalOpen &&
              stateRef.current.enrollmentStep === "set-pin"
            ) {
              dispatch({ type: "SET_ENROLLMENT_STEP", step: "confirm-pin" });
            }
          }, PIN_STEP_DELAY_MS);
        }
        return;
      }

      const { value, complete } = appendPinDigit(confirmPinValue, key);
      setConfirmPinValue(value);
      if (!complete) return;

      if (value !== pinValue) {
        dispatch({
          type: "SET_ENROLLMENT_ERROR",
          error: SECURITY_GATE_ERRORS.pinsDoNotMatch,
        });
        setConfirmPinValue("");
        return;
      }

      const operationId = operationIdRef.current;
      try {
        const salt = generatePinSalt();
        const hash = await hashPin(pinValue, salt);
        if (operationIdRef.current !== operationId) return;
        if (!stateRef.current.isEnrollmentModalOpen) return;

        dispatch({ type: "GATE_ENABLED", pinSalt: salt, pinHash: hash });
        setPinValue("");
        setConfirmPinValue("");
        schedule(() => {
          if (stateRef.current.isEnrollmentModalOpen) {
            dispatch({ type: "SET_ENROLLMENT_STEP", step: "success" });
          }
        }, PIN_STEP_DELAY_MS);
      } catch {
        if (operationIdRef.current !== operationId) return;
        dispatch({
          type: "SET_ENROLLMENT_ERROR",
          error: SECURITY_GATE_ERRORS.pinSetupFailed,
        });
        setConfirmPinValue("");
      }
    },
    [pinValue, confirmPinValue, schedule],
  );

  const handleVerifyPinKeyPress = useCallback(
    async (key: string) => {
      const current = stateRef.current;
      if (
        !current.isVerifyModalOpen ||
        current.verifyState !== "unsupported-device-fallback"
      ) {
        return;
      }

      const { value, complete } = appendPinDigit(verifyPinValue, key);
      setVerifyPinValue(value);

      if (!complete) {
        if (current.verifyError) {
          dispatch({
            type: "SET_VERIFY_STATE",
            verificationState: "unsupported-device-fallback",
          });
        }
        return;
      }

      const operationId = operationIdRef.current;
      const { pinSalt, pinHash } = current;
      let matched = false;
      if (pinSalt && pinHash) {
        matched = await verifyPin(value, pinSalt, pinHash);
      }

      if (
        operationIdRef.current !== operationId ||
        !stateRef.current.isVerifyModalOpen ||
        stateRef.current.verifyState !== "unsupported-device-fallback"
      ) {
        return;
      }

      if (!matched) {
        setVerifyPinValue("");
        dispatch({
          type: "SET_VERIFY_STATE",
          verificationState: "unsupported-device-fallback",
          error: SECURITY_GATE_ERRORS.incorrectPin,
        });
        return;
      }

      setVerifyPinValue("");
      scheduleVerificationSuccess(operationId);
    },
    [verifyPinValue, scheduleVerificationSuccess],
  );

  return {
    ...state,
    pinValue,
    confirmPinValue,
    verifyPinValue,
    handleToggleSecurityGate,
    handleUpdatePIN,
    continueToPinSetup,
    closeEnrollment,
    closeVerification,
    beginVerification,
    switchToPinFallback,
    triggerBiometricEnrollment,
    triggerBiometricVerification,
    handleEnrollPinKeyPress,
    handleVerifyPinKeyPress,
    reset: resetGate,
    // Compatibility setters for callers that render the enrollment modal
    // themselves; all state transitions still pass through the reducer.
    setPinValue,
    setConfirmPinValue,
    setEnrollmentError: (error: string | null) =>
      dispatch({ type: "SET_ENROLLMENT_ERROR", error }),
    setEnrollmentStep: (
      step: "check-support" | "set-pin" | "confirm-pin" | "success",
    ) => dispatch({ type: "SET_ENROLLMENT_STEP", step }),
    setIsEnrollmentModalOpen: (open: boolean) =>
      open
        ? dispatch({
            type: "OPEN_ENROLLMENT",
            step: stateRef.current.enrollmentStep,
          })
        : dispatch({ type: "CLOSE_ENROLLMENT" }),
    setIsSecurityGateEnabled: (enabled: boolean) => {
      if (!enabled) dispatch({ type: "GATE_DISABLED" });
    },
  };
}

export type UseSecurityGateReturn = ReturnType<typeof useSecurityGate>;
