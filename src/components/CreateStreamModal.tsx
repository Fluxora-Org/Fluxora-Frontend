import { useState, useRef, useEffect } from 'react';
import './CreateStreamModal.css';
import {
  formatAmountString,
  multiplyAmountStrings,
  parseAmountString,
  toSmallestUnitsString,
} from '../lib/amountPrecision';
import { RecipientAmountSection } from './create-stream/RecipientAmountSection';
import { RateScheduleSection } from './create-stream/RateScheduleSection';
import { StreamReviewSummary } from './create-stream/StreamReviewSummary';
import { useModalAccessibility } from './useModalAccessibility';
import { useWallet } from './wallet-connect/Walletcontext';
import { useToast } from './toast/ToastProvider';
import { useTransactionSubmission } from '../hooks/useTransactionSubmission';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { createStream } from '../lib/stellar/tx';
import { addOptimistic, confirmOptimistic, patchOptimisticData, rollbackOptimistic } from '../lib/optimisticTransactions';
import {
  clearPendingStreamRegistration,
  savePendingStreamRegistration,
  updatePendingStreamRegistrationTxHash,
} from '../lib/api/pendingStreamRegistration';
import { generateIdempotencyKey } from '../lib/stellar/idempotency';
import { registerConfirmedStreamCreation } from '../lib/api/registerConfirmedStream';
import { getBackendSessionToken, type CreateStreamInput } from '../lib/api/streamsService';
import {
  dailyRateToPerSecondString,
  depositToPerSecondString,
  parseAmountExact,
  smallestUnitsToDecimalString,
} from '../lib/createStreamAmounts';
import { isValidStellarAddress } from '../lib/stellar';
import {
  dequeueAction,
  enqueueAction,
  getQueueLength,
  getQueuePosition,
  subscribeToQueue,
  getNextEligibleAction,
  updateActionStatus,
  isActionProcessed,
} from '../lib/offlineActionQueue';
import {
  computeStreamEndDate,
  validateCliffBeforeEnd,
  isBeforeLocalDateTime,
  isDateTimeInPast,
} from '../lib/createStreamDates';
import { useI18n } from '../i18n';
import BulkCreateStreamFlow from './csv-upload/BulkCreateStreamFlow';
import TruncatedAddress from './common/TruncatedAddress';
// ── Bulk CSV imports ──────────────────────────────────────────────────────────
import { CsvDropZone } from './csv-upload/CsvDropZone';
import ColumnMappingStep from './csv-upload/ColumnMappingStep';
import PreviewValidateStep from './csv-upload/PreviewValidateStep';
import AccrualPreview from './AccrualPreview';
import {
  DEFAULT_STREAM_DRAFT_ACCRUAL_RATE,
  DEFAULT_STREAM_DRAFT_DURATION,
  type StreamDraftSnapshot,
} from '../lib/streamsSessionRecovery';
import { LabelColorPicker, LABEL_COLOR_SWATCHES as _LABEL_COLOR_SWATCHES } from './LabelColorPicker';
// Re-export so any existing import path `from './CreateStreamModal'` keeps working.
export { _LABEL_COLOR_SWATCHES as LABEL_COLOR_SWATCHES };
import { formatReceiptAmount } from '../utils/receiptGenerator';
import { amountToSmallestUnits } from '../lib/formatters';

/** Top-level flow mode: choose between single-stream or bulk-CSV. */
type FlowMode = 'choose' | 'single' | 'bulk';


const USDC_DECIMAL_PLACES = 7;

const STEPPER_TOTAL_STEPS = 3;
const STEPPER_LABEL_KEYS = [
  "createStream.steps.recipientAmount",
  "createStream.steps.rateSchedule",
  "createStream.steps.reviewCreate",
] as const;

export function sanitizeDepositAmountInput(value: string): string {
  const digitsAndDots = value.replace(/[^0-9.]/g, "");
  const [rawInteger = "", ...fractionParts] = digitsAndDots.split(".");
  const hasDecimal = digitsAndDots.includes(".");
  const integerPart = rawInteger.replace(/^0+(?=\d)/, "");
  const normalizedInteger = integerPart || (hasDecimal ? "0" : "");
  const fractionPart = fractionParts
    .join("")
    .slice(0, USDC_DECIMAL_PLACES);

  return hasDecimal ? `${normalizedInteger}.${fractionPart}` : normalizedInteger;
}

// Keep demo stream math below JS safe-integer territory while still allowing large institutional schedules.
export const MAX_ACCRUAL_RATE = 100_000;
export const MIN_DURATION_DAYS = 1;
export const MAX_DURATION_DAYS = 3_650;
export const MAX_REQUIRED_DEPOSIT = MAX_ACCRUAL_RATE * MAX_DURATION_DAYS;

/**
 * Converts a user-entered decimal string into a numeric value.
 *
 * Used only for range/threshold checks (rate and duration bounds, unit counts).
 * The value that is presented or submitted to the contract must go through the
 * exact, string-based helpers below so it never round-trips through a
 * floating-point number.
 */
function parseStreamNumber(value: string): number {
  const exact = parseAmountString(value.replace(/,/g, ""));
  return exact === "" ? NaN : Number(exact);
}

/**
 * Calculates the total USDC deposit required for a daily stream rate across the
 * entered duration in days using exact decimal arithmetic (no `number`).
 */
function calculateRequiredDeposit(
  dailyRate: string,
  durationDays: string,
): string {
  const rate = parseAmountString(dailyRate || "0");
  const days = parseAmountString(durationDays || "0");
  if (rate === "" || days === "") return "0.00";
  return multiplyAmountStrings(rate, days, 2);
}

/**
 * Formats a validated deposit amount for the review step without substituting
 * fabricated placeholder values. The amount is never converted through a
 * floating-point number, so the presented value matches what was stored.
 */
function formatReviewDeposit(value: string): string {
  const exact = parseAmountString(value.replace(/,/g, ""));
  return exact === "" ? "0.00" : formatAmountString(exact, 2);
}

/** Formats the daily duration unit with singular/plural copy. */
function formatDurationUnit(value: string, t: any): string {
  const count = parseStreamNumber(value);
  return t("createStream.duration.day", { count });
}

function validateAccrualRate(value: string, t: any): string | undefined {
  const numericValue = parseFloat(value);

  if (!value.trim() || isNaN(numericValue) || numericValue <= 0) {
    return t("createStream.validation.ratePositive");
  }

  if (numericValue > MAX_ACCRUAL_RATE) {
    return t("createStream.validation.rateMax", { max: MAX_ACCRUAL_RATE.toLocaleString() });
  }

  return undefined;
}

function validateDuration(value: string, t: any): string | undefined {
  const numericValue = parseFloat(value);

  if (!value.trim() || isNaN(numericValue) || numericValue <= 0) {
    return t("createStream.validation.durationPositive");
  }

  if (numericValue < MIN_DURATION_DAYS) {
    return t("createStream.validation.durationMin", { min: MIN_DURATION_DAYS });
  }

  if (numericValue > MAX_DURATION_DAYS) {
    return t("createStream.validation.durationMax", { max: MAX_DURATION_DAYS.toLocaleString() });
  }

  return undefined;
}

/** Snapshot of everything `createStream` needs, captured at submit time so a
 * queued (offline) submission replays with the exact values the user reviewed. */
/** Data passed to the parent when a stream is successfully created. Used by the
 * success modal to display a branded downloadable transaction receipt. */
export interface StreamCreatedData {
  txHash?: string | null;
  amount: string;
  rate: string;
  sender: string;
  recipient: string;
}

interface StreamSubmissionPayload {
  sender: string;
  recipient: string;
  amount: string;
  start: number;
  end: number;
  cliffTime?: number;
  /** Exact decimal form values used for the backend registration payload. */
  depositAmountDecimal?: string;
  ratePerSecond?: string;
}

/** Build an exact-decimal backend registration input from a captured submission. */
function createStreamInputFromSubmission(payload: StreamSubmissionPayload): CreateStreamInput {
  const depositAmount =
    payload.depositAmountDecimal ??
    smallestUnitsToDecimalString(payload.amount, USDC_DECIMAL_PLACES);
  return {
    sender: payload.sender,
    recipient: payload.recipient,
    depositAmount,
    ratePerSecond:
      payload.ratePerSecond ??
      depositToPerSecondString(depositAmount, payload.end - payload.start),
    startTime: payload.start,
    endTime: payload.end,
  };
}

interface CreateStreamModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called when user completes the flow and clicks "Create stream" on step 3. Use to show success modal.
   * Receives transaction data (txHash, amount, rate, sender, recipient) for the downloadable receipt. */
  onStreamCreated?: (data?: StreamCreatedData) => void | Promise<void>;
  /** Called when stream creation fails after the user confirms the review step. */
  onStreamError?: (err: unknown) => void;
  /**
   * Restores step 1/2 field values when the modal opens — used by the Streams
   * session-recovery banner to resume an unsubmitted draft. Never applied past
   * step 2 (see docs/STREAMS_SESSION_RECOVERY_SPEC.md §2).
   */
  initialDraft?: StreamDraftSnapshot | null;
  /**
   * Fires with the current safe-to-persist draft fields while the modal is
   * open on step 1/2, and with `null` the instant the modal closes (any path)
   * so a completed or abandoned draft is never left resumable.
   */
  onDraftChange?: (draft: StreamDraftSnapshot | null) => void;
  /** Backend session bearer token used to register confirmed creations. */
  authToken?: string | null;
}

export default function CreateStreamModal({
  isOpen,
  onClose,
  onStreamCreated,
  onStreamError,
  authToken,
  initialDraft,
  onDraftChange,
}: CreateStreamModalProps) {
  const wallet = useWallet();
  const { addToast } = useToast();
  const { t } = useI18n();
  const isOnline = useOnlineStatus();

  // ── Flow mode ─────────────────────────────────────────────────────────────
  const [flowMode, setFlowMode] = useState<FlowMode>('choose');
  const [wizardMode, setWizardMode] = useState(true);

  // ── Single-stream state ───────────────────────────────────────────────────
  const [recipient, setRecipient] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [accrualRate, setAccrualRate] = useState(DEFAULT_STREAM_DRAFT_ACCRUAL_RATE);
  const [duration, setDuration] = useState(DEFAULT_STREAM_DRAFT_DURATION);
  const [startTimeOption, setStartTimeOption] = useState<"now" | "custom">(
    "now",
  );
  const [customStartDate, setCustomStartDate] = useState("");
  const [cliffEnabled, setCliffEnabled] = useState(false);
  const [cliffDate, setCliffDate] = useState("");

  // Stream Label Color — only the selected hex lives here; all UI state
  // (custom input, override, theme, focus) lives inside LabelColorPicker.
  const [labelColor, setLabelColor] = useState<string>("");
  // Track the contrast gate state so validators can block submission.
  const [contrastState, setContrastState] = useState<
    'no-selection' | 'AA-pass' | 'AA-fail-blocked' | 'AA-fail-overridden'
  >('no-selection');

  const [currentStep, setCurrentStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [streamError, setStreamError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [hasCompletedConfirmation, setHasCompletedConfirmation] =
    useState(false);
  const [queuedSubmission, setQueuedSubmission] = useState<
    { id: string; position: number } | null
  >(null);
  const [queueLength, setQueueLength] = useState(0);
  const [queueFlushError, setQueueFlushError] = useState<string | null>(null);
  const [submittedTxHash, setSubmittedTxHash] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const recipientInputRef = useRef<HTMLInputElement>(null);
  const submitInFlightRef = useRef<boolean>(false);
  const pendingSubmissionRef = useRef<StreamSubmissionPayload | null>(null);
  const flushedFromQueueRef = useRef<boolean>(false);

  const handleBlur = (field: string) => {
    setTouched(prev => ({ ...prev, [field]: true }));
  };
  const userDeposit = 200.0;
  const accrualRateValue = parseFloat(accrualRate || "0");
  const durationValue = parseFloat(duration || "0");
  const requiredDepositValue = accrualRateValue * durationValue;
  const requiredDeposit = calculateRequiredDeposit(accrualRate, duration);
  // Ref to track the current optimistic operation so onResolved can resolve it.
  const optimisticOpIdRef = useRef<string | null>(null);
  // Set while a queued offline submission is being flushed so the shared
  // submit pipeline sends the payload captured at queue time, not live form state.
  const flushPayloadRef = useRef<StreamSubmissionPayload | null>(null);
  // Backend registration kicked off on on-chain confirmation; the confirm
  // effect awaits it so the optimistic row is reconciled before modal close.
  const registrationPromiseRef = useRef<Promise<void> | null>(null);

  const txSubmission = useTransactionSubmission({
    submit: async (idempotencyKey) => {
      const sender = wallet.address!;
      const parsedAmount = parseStreamNumber(depositAmount) || 0;
      // Convert the exact entered decimal string into USDC smallest units
      // without ever passing it through a floating-point number.
      const amountStr = toSmallestUnitsString(depositAmount, 7);
      const start = startTimeOption === "now"
        ? Math.floor(Date.now() / 1000)
        : Math.floor(new Date(customStartDate).getTime() / 1000);
      const durationDays = parseFloat(duration) || 0;
      const durationSeconds = Math.floor(durationDays * 24 * 60 * 60);
      const end = start + durationSeconds;
      const cliffTime = cliffEnabled && cliffDate
        ? Math.floor(new Date(cliffDate).getTime() / 1000)
        : undefined;
      const queued = flushPayloadRef.current;
      flushPayloadRef.current = null;
      const registrationPayload: CreateStreamInput = queued
        ? createStreamInputFromSubmission(queued)
        : {
            sender,
            recipient: recipient.trim(),
            depositAmount: parseAmountExact(depositAmount) || "0",
            ratePerSecond: dailyRateToPerSecondString(accrualRate),
            startTime: start,
            endTime: end,
          };
      // Persist the registration with the same Idempotency-Key as the pending
      // tx so retries/reloads reuse it and never create duplicate backend rows.
      savePendingStreamRegistration({
        idempotencyKey,
        payload: registrationPayload,
        txHash: null,
        createdAt: Date.now(),
      });
      let response;
      try {
        response = queued
          ? await createStream(
              queued.sender,
              queued.recipient,
              queued.amount,
              queued.start,
              queued.end,
              queued.cliffTime,
            )
          : await createStream(
              sender,
              recipient.trim(),
              amountStr,
              start,
              end,
              cliffTime,
            );
        if (!response.txHash) {
          throw new Error("Missing transaction hash from Stellar RPC.");
        }
      } catch (error) {
        clearPendingStreamRegistration();
        throw error;
      }
      updatePendingStreamRegistrationTxHash(response.txHash);
      // Register an optimistic row so the stream list immediately shows
      // the new stream.  The row is rolled back if the receipt polling
      // reports rejection or timeout, or confirmed when it succeeds.
      const now = new Date().toISOString().split("T")[0]!;
      const optimisticRecord = {
        id: `STR-NEW-${Date.now()}`,
        name: `New stream → ${recipient.trim().slice(0, 8)}…`,
        recipientName: "Pending…",
        recipientAddress: recipient.trim(),
        treasuryName: "Current treasury",
        treasuryAddress: sender,
        asset: "USDC",
        status: "Active" as const,
        monthlyRate: parseFloat(accrualRate || "0"),
        depositAmount: parsedAmount,
        streamedAmount: 0,
        withdrawableAmount: 0,
        remainingAmount: parsedAmount,
        progress: 0,
        startDate: now,
        endDate: new Date(end * 1000).toISOString().split("T")[0]!,
        summary: "Optimistic row — awaiting on-chain confirmation.",
        health: "Healthy" as const,
        healthNote: "Awaiting confirmation.",
        auditNote: "Created via Fluxora UI.",
        tags: ["Optimistic", "Pending confirmation"],
        timeline: [
          {
            date: now,
            title: "Stream created",
            detail: "Transaction submitted, awaiting on-chain confirmation.",
          },
        ],
      };
      const op = addOptimistic("create", optimisticRecord as unknown as Record<string, unknown>, response.txHash);
      optimisticOpIdRef.current = op.id;
      return { txHash: response.txHash };
    },
    params: {
      recipient: recipient.trim(),
      depositAmount,
      accrualRate,
      duration,
      startTimeOption,
      customStartDate,
      cliffEnabled,
      cliffDate,
    },
    onResolved: (outcome, resolvedTxHash) => {
      const opId = optimisticOpIdRef.current;
      if (outcome === "confirmed") {
        setSubmittedTxHash(resolvedTxHash);
        // Only confirmed on-chain creations are registered with the backend,
        // reusing the idempotency key stored with the pending tx.
        registrationPromiseRef.current = (async () => {
          try {
            const registered = await registerConfirmedStreamCreation({
              authToken: authToken ?? getBackendSessionToken(),
            });
            if (registered?.status === "registered" || registered?.status === "replayed") {
              if (opId) {
                patchOptimisticData(opId, {
                  id: registered.result.stream.id,
                  backendStreamId: registered.result.stream.id,
                });
                confirmOptimistic(opId);
              }
            } else if (registered?.status === "conflict_mismatch") {
              const message = registered.error.message;
              setStreamError(message);
              addToast(t("createStream.error.failedWithMessage", { message }), "error", {
                timeout: 0,
                persist: { kind: "transaction-failed" },
              });
              onStreamError?.(registered.error);
              if (opId) {
                confirmOptimistic(opId);
              }
            }
            // `queued` keeps the pending registration and optimistic row for
            // retry (e.g. 503 idempotency-store unavailable).
          } finally {
            if (opId) optimisticOpIdRef.current = null;
          }
        })();
      } else {
        if (opId) {
          rollbackOptimistic(opId, `Transaction ${outcome}: ${resolvedTxHash}`);
        }
        // Also record the hash on failure/timeout so the failed-status effect
        // below can surface the error and offer a retry.
        setSubmittedTxHash(resolvedTxHash);
        optimisticOpIdRef.current = null;
      }
    },
  });
  // A dropped wallet connection keeps the form mounted (#1678) but must not
  // start a new signing/submission until the wallet is reachable again.
  const walletConnectionLost =
    wallet.connectionStatus === "dropped" ||
    wallet.connectionStatus === "reconnecting";
  const isConfirmationPending = txSubmission.status === "pending";
  const isBusyCreating = txSubmission.isSubmitting;
  const submitButtonLabel =
    currentStep === 3 && txSubmission.status === "submitting"
      ? t("createStream.button.submitting")
      : currentStep === 3 && isConfirmationPending
        ? t("createStream.button.confirming")
        : currentStep === 3 &&
            (txSubmission.status === "timeout" ||
              txSubmission.status === "failed")
          ? t("createStream.button.retry")
          : currentStep === 2
            ? t("createStream.button.next")
            : t("createStream.button.create");

  const handleClose = () => {
    if (isBusyCreating) return;
    onClose();
  };

  useModalAccessibility({
    isOpen,
    onClose: handleClose,
    modalRef,
    initialFocusRef: recipientInputRef,
  });

  // Apply a restored draft when the modal is opened for it. Capped at step 2 —
  // never resume directly into step 3 (review/create); see spec §2.
  useEffect(() => {
    if (!isOpen || !initialDraft) return;

    setRecipient(initialDraft.recipient);
    setDepositAmount(initialDraft.depositAmount);
    setAccrualRate(initialDraft.accrualRate);
    setDuration(initialDraft.duration);
    setStartTimeOption(initialDraft.startTimeOption);
    setCustomStartDate(initialDraft.customStartDate);
    setCliffEnabled(initialDraft.cliffEnabled);
    setCliffDate(initialDraft.cliffDate);
    setCurrentStep(initialDraft.step);
    // Only re-apply when the modal transitions open; initialDraft is a one-shot
    // seed, not a controlled value the modal should keep resyncing to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Report the safe-to-persist draft fields upward while unsubmitted (step 1/2
  // only). The parent clears this to null on every close path and on success —
  // see docs/STREAMS_SESSION_RECOVERY_SPEC.md §2.
  useEffect(() => {
    if (!isOpen || currentStep > 2 || !onDraftChange) return;

    onDraftChange({
      step: currentStep === 2 ? 2 : 1,
      recipient,
      depositAmount,
      accrualRate,
      duration,
      startTimeOption,
      customStartDate,
      cliffEnabled,
      cliffDate,
    });
  }, [
    isOpen,
    currentStep,
    recipient,
    depositAmount,
    accrualRate,
    duration,
    startTimeOption,
    customStartDate,
    cliffEnabled,
    cliffDate,
    onDraftChange,
  ]);

  const getStreamErrorMessage = (err: unknown): string => {
    if (err instanceof Error && err.message.trim()) {
      return err.message;
    }
    return t("createStream.error.generic");
  };

  const buildSubmissionPayload = (): StreamSubmissionPayload => {
    const sender = wallet.address!;
    // Scale the exact deposit string to smallest units with BigInt string
    // arithmetic — no Number conversion, so large/precise deposits are exact.
    const amount = amountToSmallestUnits(
      depositAmount,
      USDC_DECIMAL_PLACES,
    ).toString();

    const start = startTimeOption === "now"
      ? Math.floor(Date.now() / 1000)
      : Math.floor(new Date(customStartDate).getTime() / 1000);

    const durationDays = parseFloat(duration) || 0;
    const durationSeconds = Math.floor(durationDays * 24 * 60 * 60);
    const end = start + durationSeconds;

    const cliffTime = cliffEnabled && cliffDate
      ? Math.floor(new Date(cliffDate).getTime() / 1000)
      : undefined;

    // Omit cliffTime rather than setting it to undefined: the payload must be
    // plain JSON so the offline action queue accepts it (see
    // validateEnqueueInput in lib/offlineActionQueue.ts).
    return {
      sender,
      recipient: recipient.trim(),
      amount,
      start,
      end,
      depositAmountDecimal: parseAmountExact(depositAmount) || "0",
      ratePerSecond: dailyRateToPerSecondString(accrualRate),
      ...(cliffTime !== undefined ? { cliffTime } : {}),
    };
  };

  /** Submits a payload to the network. Identical for the immediate-online
   * path and a queue flush — the confirmation/success/error handling that
   * follows (polling, toast, onStreamCreated, onClose) is the same either way. */
  const submitPayload = async (payload: StreamSubmissionPayload) => {
    submitInFlightRef.current = true;
    try {
      const response = await createStream(
        payload.sender,
        payload.recipient,
        payload.amount,
        payload.start,
        payload.end,
        payload.cliffTime,
      );
      if (!response.txHash) {
        throw new Error("Missing transaction hash from Stellar RPC.");
      }
      savePendingStreamRegistration({
        idempotencyKey: generateIdempotencyKey(),
        payload: createStreamInputFromSubmission(payload),
        txHash: response.txHash,
        createdAt: Date.now(),
      });
      setSubmittedTxHash(response.txHash);
    } catch (err) {
      const message = getStreamErrorMessage(err);
      setStreamError(message);
      addToast(t("createStream.error.failedWithMessage", { message }), "error", {
        timeout: 0,
        persist: { kind: "transaction-failed" },
      });
      onStreamError?.(err);
    } finally {
      submitInFlightRef.current = false;
    }
  };

  useEffect(() => {
    if (
      txSubmission.status !== "confirmed" ||
      hasCompletedConfirmation
    ) {
      return;
    }

    setHasCompletedConfirmation(true);

    let cancelled = false;
    const finishConfirmation = async () => {
      // Let backend registration settle first so the optimistic row is
      // reconciled with the returned backend stream id and follow-up reads
      // carry the write-fence pin.
      if (registrationPromiseRef.current) {
        try {
          await registrationPromiseRef.current;
        } catch {
          // Registration errors are handled in onResolved; never block close.
        }
      }
      if (cancelled) return;

      const createdData: StreamCreatedData = {
        txHash: submittedTxHash,
        amount: formatReceiptAmount(
          amountToSmallestUnits(depositAmount, USDC_DECIMAL_PLACES),
          USDC_DECIMAL_PLACES,
          "USDC",
        ),
        rate: `${accrualRate} USDC/day`,
        sender: wallet.address ?? "",
        recipient,
      };

      if (flushedFromQueueRef.current) {
        flushedFromQueueRef.current = false;
        addToast(t("createStream.queue.flushSuccessToast"), "success", {
          timeout: 0,
          action: {
            label: t("createStream.queue.viewStreamAction"),
            onClick: () => onStreamCreated?.(createdData),
          },
          persist: {
            kind: "stream-created",
            reference: submittedTxHash ?? undefined,
          },
        });
      } else {
        addToast(t("createStream.success.message"), "success", {
          timeout: 0,
          persist: {
            kind: "stream-created",
            reference: submittedTxHash ?? undefined,
          },
        });
      }
      onStreamCreated?.(createdData);
      onClose();
    };

    void finishConfirmation();
    return () => {
      cancelled = true;
    };
  }, [
    addToast,
    accrualRate,
    depositAmount,
    hasCompletedConfirmation,
    onClose,
    onStreamCreated,
    recipient,
    submittedTxHash,
    t,
    txSubmission.status,
    wallet.address,
  ]);

  useEffect(() => {
    if (
      (txSubmission.status !== "failed" &&
        txSubmission.status !== "timeout") ||
      !submittedTxHash
    ) {
      return;
    }

    const message =
      txSubmission.error ??
      t("createStream.step3.statusFailed", {
        error: "Transaction confirmation failed. Please retry.",
      });
    setStreamError(message);
    setSubmittedTxHash(null);
    setHasCompletedConfirmation(false);
    flushedFromQueueRef.current = false;
    onStreamError?.(new Error(message));
  }, [
    onStreamError,
    submittedTxHash,
    t,
    txSubmission.error,
    txSubmission.status,
  ]);

  // Auto-flush queued submissions as soon as connectivity returns. Processes
  // actions in order, respecting dependencies. Runs even while the modal is closed.
  useEffect(() => {
    if (!isOnline) return;

    let cancelled = false;

    const processQueue = async () => {
      const nextAction = getNextEligibleAction();
      if (!nextAction) return;

      // Check if this action has already been processed to prevent duplicate replay
      if (isActionProcessed(nextAction.idempotencyKey)) {
        dequeueAction(nextAction.id);
        return;
      }

      // Only process actions relevant to this modal (stream creation payloads)
      const payload = nextAction.payload as StreamSubmissionPayload;
      if (!payload.sender || !payload.recipient) {
        return; // Skip non-stream actions
      }

      setQueuedSubmission(null); // Clear the queued banner
      updateActionStatus(nextAction.id, 'processing');

      const isOwnSubmission = queuedSubmission?.id === nextAction.id;
      // Flag before submitting: the confirm effect may fire as soon as the
      // poller reports "confirmed" and must pick the queue-flush toast.
      if (isOwnSubmission) flushedFromQueueRef.current = true;
      flushPayloadRef.current = payload;

      try {
        // Same pipeline as an online submit (spec: queue-flush-success), so
        // the poller confirms the tx and the existing confirm effect closes
        // the modal, calls onStreamCreated and shows the success toast.
        await txSubmission.submit();
        if (cancelled) return;

        updateActionStatus(nextAction.id, 'completed');
        dequeueAction(nextAction.id);

        // Update UI if this was our queued submission
        if (isOwnSubmission) {
          pendingSubmissionRef.current = null;
          setQueuedSubmission(null);
        }

        setQueueLength(getQueueLength());
      } catch (err) {
        flushPayloadRef.current = null;
        flushedFromQueueRef.current = false;
        if (cancelled) return;

        // The failure is surfaced by the queue-flush banner below; clear the
        // generic step-3 failure state so the message is not shown twice.
        txSubmission.reset();
        
        const errorMessage = getStreamErrorMessage(err);
        
        // Update UI if this was our queued submission
        if (queuedSubmission?.id === nextAction.id) {
          setQueueFlushError(errorMessage);
          setQueuedSubmission(null);
        }
        
        // Determine if this is a permanent failure or retryable
        const isPermanentFailure = errorMessage.includes('Insufficient balance') || 
                                   errorMessage.includes('Invalid recipient');
        
        if (isPermanentFailure) {
          updateActionStatus(nextAction.id, 'permanently_failed', errorMessage);
        } else {
          updateActionStatus(nextAction.id, 'failed', errorMessage);
        }
        
        setQueueLength(getQueueLength());
        
        // Update UI if this was our queued submission
        if (queuedSubmission?.id === nextAction.id) {
          setQueuedSubmission(null);
          setQueueFlushError(errorMessage);
        }
        
        setQueueLength(getQueueLength());
      }
    };

    void processQueue();
    
    return () => {
      cancelled = true;
    };
  }, [isOnline]); // Remove dependency on specific queuedSubmission

  // Keeps the displayed queue position in sync if other queued actions ahead
  // of this one flush or get removed (multi-submission scenario).
  useEffect(() => {
    if (!queuedSubmission) return;
    return subscribeToQueue(() => {
      setQueuedSubmission((prev) =>
        prev ? { ...prev, position: getQueuePosition(prev.id) } : prev,
      );
      setQueueLength(getQueueLength());
    });
  }, [queuedSubmission?.id]);

  const resetTransactionState = () => {
    txSubmission.reset();
    setHasCompletedConfirmation(false);
    setQueueFlushError(null);
    flushedFromQueueRef.current = false;
  };

  const validateStep1 = (): boolean => {
    const fieldErrors: Record<string, string> = {};
    
    if (!recipient.trim()) {
      fieldErrors.recipient = t("createStream.validation.recipientRequired");
    } else {
      const normalizedRecipient = recipient.trim();
      
      if (wallet.connected && wallet.address && normalizedRecipient.toLowerCase() === wallet.address.toLowerCase()) {
        fieldErrors.recipient = "Recipient cannot be the same as the connected wallet address.";
      } else if (!isValidStellarAddress(normalizedRecipient)) {
        fieldErrors.recipient = t("createStream.validation.recipientInvalid");
      }
    }
    
    const amount = parseFloat(depositAmount.replace(/,/g, ""));
    if (!depositAmount.trim() || isNaN(amount) || amount <= 0) {
      fieldErrors.depositAmount = t("createStream.validation.depositPositive");
    }

    if (contrastState === 'AA-fail-blocked') {
      fieldErrors.labelColor = "Please select a high-contrast label color or check 'Use anyway' to proceed.";
    }

    setErrors(fieldErrors);
    return Object.keys(fieldErrors).length === 0;
  };

  const validateStep2 = (): Record<string, string> => {
    // Mark all active step-2 fields as touched
    const touchedFields: Record<string, boolean> = {
      accrualRate: true,
      duration: true,
    };
    if (startTimeOption === 'custom') {
      touchedFields.customStartDate = true;
    }
    if (cliffEnabled) {
      touchedFields.cliffDate = true;
    }
    setTouched(prev => ({ ...prev, ...touchedFields }));

    const fieldErrors: Record<string, string> = {};

    const rateError = validateAccrualRate(accrualRate, t);
    if (rateError) {
      fieldErrors.accrualRate = rateError;
    }

    const durationError = validateDuration(duration, t);
    if (durationError) {
      fieldErrors.duration = durationError;
    }

    if (!Number.isFinite(requiredDepositValue) || requiredDepositValue > MAX_REQUIRED_DEPOSIT) {
      fieldErrors.deposits = "Required deposit exceeds maximum allowed amount.";
    }
    if (parseFloat(requiredDeposit) > userDeposit) {
      fieldErrors.deposits = "Required deposit exceeds available balance.";
    }

    if (startTimeOption === 'custom') {
      if (!customStartDate) {
        fieldErrors.customStartDate = t("createStream.validation.startDateRequired");
      } else if (isDateTimeInPast(customStartDate)) {
        fieldErrors.customStartDate = t("createStream.validation.startDateFuture");
      }
    }

    if (cliffEnabled) {
      if (!cliffDate) {
        fieldErrors.cliffDate = t("createStream.validation.cliffDateRequired");
      } else if (isDateTimeInPast(cliffDate)) {
        fieldErrors.cliffDate = t("createStream.validation.cliffDatePast");
      } else if (startTimeOption === 'custom' && customStartDate && isBeforeLocalDateTime(cliffDate, customStartDate)) {
        fieldErrors.cliffDate = t("createStream.validation.cliffDateAfterStart");
      } else {
        // Cross-field: cliff must not exceed stream end date
        const selectedCliffDate = new Date(cliffDate);
        const startMs = startTimeOption === 'custom' && customStartDate
          ? new Date(customStartDate).getTime()
          : Date.now();
        const endDate = computeStreamEndDate(new Date(startMs), parseFloat(duration));
        if (endDate && validateCliffBeforeEnd(selectedCliffDate, endDate) !== null) {
          fieldErrors.cliffDate = validateCliffBeforeEnd(selectedCliffDate, endDate) || "Cliff date must be before stream end date";
        }
      }
    }

    setErrors(prev => ({ ...prev, ...fieldErrors }));
    return fieldErrors;
  };

  /** Combined validation for Advanced mode: runs all field validators at once. */
  const validateAllFields = (): boolean => {
    setError(null);
    setTouched(prev => ({
      ...prev,
      recipient: true,
      depositAmount: true,
      accrualRate: true,
      duration: true,
      ...(startTimeOption === 'custom' ? { customStartDate: true } : {}),
      ...(cliffEnabled ? { cliffDate: true } : {}),
    }));

    const step1Errors: Record<string, string> = {};
    const step2Errors: Record<string, string> = {};

    // Step 1 validations
    if (!recipient.trim()) {
      step1Errors.recipient = t("createStream.validation.recipientRequired");
    } else {
      const normalizedRecipient = recipient.trim();
      
      if (wallet.connected && wallet.address && normalizedRecipient.toLowerCase() === wallet.address.toLowerCase()) {
        step1Errors.recipient = "Recipient cannot be the same as the connected wallet address.";
      } else if (!isValidStellarAddress(normalizedRecipient)) {
        step1Errors.recipient = t("createStream.validation.recipientInvalid");
      }
    }
    
    const amount = parseFloat(depositAmount.replace(/,/g, ""));
    if (!depositAmount.trim() || isNaN(amount) || amount <= 0) {
      step1Errors.depositAmount = t("createStream.validation.depositPositive");
    }

    // Step 2 validations
    const accrualRateError = validateAccrualRate(accrualRate, t);
    if (accrualRateError) {
      step2Errors.accrualRate = accrualRateError;
    }
    const durationError = validateDuration(duration, t);
    if (durationError) {
      step2Errors.duration = durationError;
    }
    if (!Number.isFinite(requiredDepositValue) || requiredDepositValue > MAX_REQUIRED_DEPOSIT) {
      step2Errors.deposits = "Required deposit exceeds maximum allowed amount.";
    }
    if (parseFloat(requiredDeposit) > userDeposit) {
      step2Errors.deposits = "Required deposit exceeds available balance.";
    }
    
    if (startTimeOption === 'custom') {
      if (!customStartDate) {
        step2Errors.customStartDate = t("createStream.validation.startDateRequired");
      } else if (isDateTimeInPast(customStartDate)) {
        step2Errors.customStartDate = t("createStream.validation.startDateFuture");
      }
    }
    
    if (cliffEnabled) {
      if (!cliffDate) {
        step2Errors.cliffDate = t("createStream.validation.cliffDateRequired");
      } else if (isDateTimeInPast(cliffDate)) {
        step2Errors.cliffDate = t("createStream.validation.cliffDatePast");
      } else if (startTimeOption === 'custom' && customStartDate && isBeforeLocalDateTime(cliffDate, customStartDate)) {
        step2Errors.cliffDate = t("createStream.validation.cliffDateAfterStart");
      } else {
        // Cross-field: cliff must not exceed stream end date
        const selectedCliffDate = new Date(cliffDate);
        const startMs = startTimeOption === 'custom' && customStartDate
          ? new Date(customStartDate).getTime()
          : Date.now();
        const endDate = computeStreamEndDate(new Date(startMs), parseFloat(duration));
        if (endDate && validateCliffBeforeEnd(selectedCliffDate, endDate) !== null) {
          step2Errors.cliffDate = validateCliffBeforeEnd(selectedCliffDate, endDate) || "Cliff date must be before stream end date";
        }
      }
    }

    const hasGeneralError = contrastState === 'AA-fail-blocked';
    
    setErrors(step1Errors);

    // Invalid recipient/deposit fields must block submission — otherwise a
    // malformed amount could silently reach the on-chain payload as 0.
    if (Object.keys(step1Errors).length > 0) return false;

    if (step2Errors.accrualRate || step2Errors.duration || step2Errors.deposits || step2Errors.customStartDate || step2Errors.cliffDate) {
      setErrors(prev => ({ ...prev, ...step2Errors }));
      return false;
    }

    if (hasGeneralError) {
      setError("Please select a high-contrast label color or check 'Use anyway' to proceed.");
      return false;
    }

    return true;
  };

  const handleNext = async () => {
    if (isBusyCreating) return;

    // Advanced mode: validate all fields at once, then submit directly
    if (!wizardMode) {
      setError(null);
      if (!validateAllFields()) return;
      if (!wallet.connected) {
        setError(t("createStream.validation.walletNotConnected"));
        return;
      }
      if (walletConnectionLost) {
        setError(t("createStream.validation.walletConnectionLost"));
        return;
      }
      if (wallet.isNetworkMismatch) {
        setError(t("createStream.validation.networkMismatch", {
          expected: wallet.expectedNetwork,
          actual: wallet.network?.toUpperCase() || "",
        }));
        return;
      }
      setStreamError(null);
      resetTransactionState();
      const payload = buildSubmissionPayload();
      if (!isOnline) {
        const entry = enqueueAction(payload);
        pendingSubmissionRef.current = payload;
        setQueuedSubmission({ id: entry.id, position: getQueuePosition(entry.id) });
        setQueueLength(getQueueLength());
        return;
      }
      await submitPayload(payload);
      return;
    }

    if (currentStep === 1) {
      setTouched(prev => ({ ...prev, recipient: true, depositAmount: true }));
      if (!validateStep1()) return;
      setCurrentStep(2);
      return;
    }
    if (currentStep === 2) {
      const step2Errors = validateStep2();
      if (Object.keys(step2Errors).length > 0) return;
      resetTransactionState();
      setCurrentStep(3);
    } else if (currentStep === 3) {
      if (txSubmission.status === "submitting" || txSubmission.status === "pending") {
        return;
      }

      if (!wallet.connected) {
        setError(t("createStream.validation.walletNotConnected"));
        return;
      }
      if (walletConnectionLost) {
        setError(t("createStream.validation.walletConnectionLost"));
        return;
      }
      if (wallet.isNetworkMismatch) {
        setError(t("createStream.validation.networkMismatch", {
          expected: wallet.expectedNetwork,
          actual: wallet.network?.toUpperCase() || "",
        }));
        return;
      }

      // Re-check step-1 fields against the *current* wallet: an account switch
      // after step 1 can make the recipient equal to the new sender
      // (ACCOUNT_SWITCH_INVARIANTS_SPEC.md, Property 2: no self-payment).
      // Return to step 1 so the field error is visible before signing.
      if (!validateStep1()) {
        setTouched(prev => ({ ...prev, recipient: true, depositAmount: true }));
        setCurrentStep(1);
        return;
      }

      setError(null);
      setStreamError(null);
      resetTransactionState();

      const payload = buildSubmissionPayload();
      if (!isOnline) {
        const entry = enqueueAction(payload);
        pendingSubmissionRef.current = payload;
        setQueuedSubmission({ id: entry.id, position: getQueuePosition(entry.id) });
        setQueueLength(getQueueLength());
        return;
      }

      try {
        await txSubmission.submit();
      } catch (err) {
        const message = getStreamErrorMessage(err);
        setStreamError(message);
        addToast(t("createStream.error.failedWithMessage", { message }), "error", {
          timeout: 0,
          persist: { kind: "transaction-failed" },
        });
        onStreamError?.(err);
      }
    }
  };

  const handleBack = () => {
    if (isBusyCreating) return;

    if (currentStep === 3) {
      resetTransactionState();
      setCurrentStep(2);
    } else if (currentStep === 2) {
      setCurrentStep(1);
    } else {
      onClose();
    }
  };

  /** Jumps back to a completed step via the stepper header. Mirrors the
   * review-card "Edit" buttons: only ever moves backward, and clears any
   * in-flight transaction state the same way leaving step 3 already does. */
  const handleStepClick = (step: number) => {
    if (isBusyCreating || step >= currentStep) return;
    if (currentStep === 3) {
      resetTransactionState();
    }
    setCurrentStep(step);
  };

  const handleCancel = () => {
    // Intentionally checks isBusyCreating: a queued-offline submission
    // must not block Cancel from closing the modal.
    if (isBusyCreating) return;
    onClose();
  };


  if (!isOpen) return null;

  // Derived per-field validation errors shared across wizard and advanced modes
  const derivedRecipientError = !recipient.trim()
    ? t("createStream.validation.recipientRequired")
    : wallet.connected &&
        wallet.address &&
        recipient.trim().toLowerCase() === wallet.address.toLowerCase()
      ? 'Recipient cannot be the same as the connected wallet address.'
      : !isValidStellarAddress(recipient.trim())
        ? t("createStream.validation.recipientInvalid")
        : undefined;

  const depositAmountNum = parseFloat(depositAmount.replace(/,/g, ''));
  const derivedDepositError =
    !depositAmount.trim() || isNaN(depositAmountNum) || depositAmountNum <= 0
      ? t("createStream.validation.depositPositive")
      : undefined;

  const derivedAccrualRateError = validateAccrualRate(accrualRate, t);
  const derivedDurationError = validateDuration(duration, t);

  const derivedCustomStartDateError = !customStartDate
    ? t("createStream.validation.startDateRequired")
    : isDateTimeInPast(customStartDate)
      ? t("createStream.validation.startDateFuture")
      : undefined;

  const derivedCliffDateError = !cliffDate
    ? t("createStream.validation.cliffDateRequired")
    : isDateTimeInPast(cliffDate)
      ? t("createStream.validation.cliffDatePast")
      : startTimeOption === 'custom' &&
          customStartDate &&
          isBeforeLocalDateTime(cliffDate, customStartDate)
        ? t("createStream.validation.cliffDateAfterStart")
        : (() => {
            const startMs =
              startTimeOption === 'custom' && customStartDate
                ? new Date(customStartDate).getTime()
                : Date.now();
            const endDate = computeStreamEndDate(
              new Date(startMs),
              parseFloat(duration),
            );
            if (endDate) {
              const msg = validateCliffBeforeEnd(new Date(cliffDate), endDate);
              if (msg) return msg;
            }
            return undefined;
          })();

  const recipientAmountErrors = {
    recipient: derivedRecipientError,
    depositAmount: derivedDepositError,
  };

  const rateScheduleErrors = {
    accrualRate: derivedAccrualRateError,
    duration: derivedDurationError,
    customStartDate: derivedCustomStartDateError,
    cliffDate: derivedCliffDateError,
  };

  const reviewRecipient = recipient.trim();
  const reviewDeposit = formatReviewDeposit(depositAmount);
  const durationUnit = formatDurationUnit(duration, t);

  return (
    <div className="modal-overlay create-stream-overlay" onClick={handleClose}>
      <div
        className="modal-content create-stream-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-stream-title"
        aria-describedby="create-stream-description"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {flowMode !== 'bulk' && (
        <div className="modal-header">
          <div>
            <h2 id="create-stream-title">{t("createStream.title")}</h2>
            <p id="create-stream-description" className="modal-description">
              {flowMode === 'single' && !wizardMode
              {flowMode === 'bulk'
                ? (bulkStep === 'upload'
                    ? t("csvUpload.upload.subtitle")
                    : bulkStep === 'mapping'
                      ? t("csvUpload.mapping.subtitle")
                      : t("csvUpload.preview.reviewing", { count: bulkRows.length }))
                : flowMode === 'single' && !wizardMode
                  ? 'All fields in a single view — configure recipient, rate, schedule, and cliff.'
                  : t("createStream.description")}
            </p>
          </div>
          {flowMode === 'single' && (
            <div
              className="mode-toggle"
              role="radiogroup"
              aria-label={t("createStream.modeToggle.ariaLabel", { mode: wizardMode ? 'wizard' : 'advanced' })}
            >
              <button
                type="button"
                role="radio"
                aria-checked={wizardMode}
                aria-label={t("createStream.modeToggle.wizardAria")}
                className={`mode-toggle__btn ${wizardMode ? 'mode-toggle__btn--active' : ''}`}
                onClick={() => setWizardMode(true)}
              >
                {t("createStream.modeToggle.wizardLabel")}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!wizardMode}
                aria-label={t("createStream.modeToggle.advancedAria")}
                className={`mode-toggle__btn ${!wizardMode ? 'mode-toggle__btn--active' : ''}`}
                onClick={() => setWizardMode(false)}
              >
                {t("createStream.modeToggle.advancedLabel")}
              </button>
            </div>
          )}
          <button
            type="button"
            className="close-button"
            onClick={handleClose}
            disabled={isBusyCreating}
            aria-label={t("createStream.accessibility.closeLabel")}
          >
            <svg
              width="24"
              height="24"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        )}

        {/* ── Mode: choose ─────────────────────────────────────────────── */}
        {flowMode === 'choose' && (
          <>
            <hr className="divider" />
            <div className="section-header">
              <h3>{t("csvUpload.mode.title")}</h3>
            </div>
            <div className="mode-selection">
              <button
                type="button"
                className="mode-card"
                onClick={() => setFlowMode('single')}
                aria-label={`${t("csvUpload.mode.single")}: ${t("csvUpload.mode.singleDesc")}`}
              >
                <span className="mode-card__icon" aria-hidden="true">
                  <svg width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                </span>
                <div className="mode-card__body">
                  <span className="mode-card__title">{t("csvUpload.mode.single")}</span>
                  <span className="mode-card__desc">{t("csvUpload.mode.singleDesc")}</span>
                </div>
                <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="mode-card__chevron">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>

              <button
                type="button"
                className="mode-card"
                onClick={() => setFlowMode('bulk')}
                aria-label={`${t("csvUpload.mode.bulk")}: ${t("csvUpload.mode.bulkDesc")}`}
              >
                <span className="mode-card__icon" aria-hidden="true">
                  <svg width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </span>
                <div className="mode-card__body">
                  <span className="mode-card__title">{t("csvUpload.mode.bulk")}</span>
                  <span className="mode-card__desc">{t("csvUpload.mode.bulkDesc")}</span>
                </div>
                <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="mode-card__chevron">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-cancel" onClick={handleCancel}>
                {t("createStream.button.cancel")}
              </button>
            </div>
          </>
        )}

        {flowMode === 'bulk' && (
          <BulkCreateStreamFlow
            onDone={onStreamCreated}
            onCancel={() => setFlowMode('choose')}
            onClose={handleClose}
          />
          <>
            {/* Bulk progress tracker */}
            <div className="progress-tracker">
              <div className="progress-line">
                <div
                  className="progress-line-fill"
                  style={{
                    width: bulkStep === 'upload' ? '0%' : bulkStep === 'mapping' ? '50%' : '100%',
                  }}
                />
              </div>
              {(['upload', 'mapping', 'preview'] as BulkStep[]).map((step, idx) => {
                const labels = [
                  t("csvUpload.step.upload"),
                  t("csvUpload.step.mapping"),
                  t("csvUpload.step.review"),
                ];
                const isActive = bulkStep === step;
                const isPast =
                  (step === 'upload' && (bulkStep === 'mapping' || bulkStep === 'preview')) ||
                  (step === 'mapping' && bulkStep === 'preview');
                return (
                  <div key={step} className={`step-item ${isActive ? 'active' : ''} ${isPast ? 'completed' : ''}`}>
                    <div className="step-circle">
                      {isPast ? (
                        <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      ) : idx + 1}
                    </div>
                    <div className="step-label">{labels[idx]}</div>
                  </div>
                );
              })}
            </div>

            <div className="modal-body-scroll">
              <hr className="divider" />
              <div className="section-header">
                <h3>
                  {bulkStep === 'upload' ? t("csvUpload.upload.title")
                    : bulkStep === 'mapping' ? t("csvUpload.mapping.title")
                    : t("csvUpload.preview.title", { total: bulkRows.length })}
                </h3>
              </div>

              {bulkStep === 'upload' && (
                <CsvDropZone onParsed={handleBulkParsed} />
              )}

              {bulkStep === 'mapping' && bulkParseResult && (
                <ColumnMappingStep
                  detectedHeaders={bulkParseResult.detectedHeaders}
                  initialMapping={bulkMapping}
                  onMappingConfirmed={handleBulkMappingConfirmed}
                />
              )}

              {bulkStep === 'preview' && (
                  <PreviewValidateStep
                    rows={bulkRows}
                    onRowsChange={setBulkRows}
                    onReview={handleBulkReview}
                    onReplaceFile={handleBulkReplaceFile}
                    isLoading={isBulkReparsing}
                    error={bulkPreviewError}
                    onRetry={() => {
                      if (bulkMapping && Object.keys(bulkMapping).length > 0) {
                        handleBulkMappingConfirmed(bulkMapping as ColumnMapping);
                      }
                    }}
                  />
                )}

                {bulkStep === 'dryRun' && renderDryRunStep()}
            </div>

            {/* Bulk footer — hidden on preview step (PreviewValidateStep has its own) */}
            {bulkStep !== 'preview' && bulkStep !== 'dryRun' && (
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-back"
                  onClick={handleBulkBack}
                  disabled={isBulkSubmitting}
                >
                  {t("createStream.button.back")}
                </button>
                {bulkStep === 'upload' && (
                  <button
                    type="button"
                    className="btn btn-next"
                    disabled={!bulkParseResult || Boolean(bulkParseResult.parseError)}
                    onClick={() => {
                      if (!bulkParseResult) return;
                      if (bulkParseResult.headersMatch) {
                        setBulkRows(bulkParseResult.rows);
                        setBulkStep('preview');
                      } else {
                        setBulkStep('mapping');
                      }
                    }}
                  >
                    {t("createStream.button.next")}
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {/* ── Mode: single (existing 3-step flow) ──────────────────────── */}
        {flowMode === 'single' && (
          <>
        {wizardMode && (() => {
          const stepLabels = STEPPER_LABEL_KEYS.map((key) => t(key));
          const currentLabel = stepLabels[currentStep - 1];
          const trackFillPercent =
            ((currentStep - 1) / (STEPPER_TOTAL_STEPS - 1)) * 100;
          const renderStepLabel = (label: string) => {
            const [p1, p2] = label.split(" & ");
            return p2 ? <>{p1} &<br />{p2}</> : label;
          };

          return (
            <nav
              className="stepper"
              aria-label={t("createStream.stepper.navLabel")}
            >
              <div className="stepper-track-wrapper">
                <div className="stepper-track" aria-hidden="true">
                  <div
                    className="stepper-track-fill"
                    style={{ width: `${trackFillPercent}%` }}
                  />
                </div>
                <ol className="stepper-list">
                {stepLabels.map((label, index) => {
                  const step = index + 1;
                  const isCompleted = step < currentStep;
                  const isCurrent = step === currentStep;

                  if (isCompleted) {
                    return (
                      <li
                        key={step}
                        className="stepper-item stepper-item--completed"
                      >
                        <button
                          type="button"
                          className="stepper-step stepper-step--completed"
                          onClick={() => handleStepClick(step)}
                          disabled={isBusyCreating}
                          aria-label={t("createStream.stepper.jumpToStepAria", {
                            step,
                            label,
                          })}
                        >
                          <span className="stepper-circle" aria-hidden="true">
                            <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          </span>
                          <span className="stepper-label">{renderStepLabel(label)}</span>
                        </button>
                      </li>
                    );
                  }

                  return (
                    <li
                      key={step}
                      className={`stepper-item ${isCurrent ? "stepper-item--current" : "stepper-item--upcoming"}`}
                      aria-current={isCurrent ? "step" : undefined}
                    >
                      <span className="stepper-step">
                        <span className="stepper-circle" aria-hidden="true">
                          {step}
                        </span>
                        <span className="stepper-label">{renderStepLabel(label)}</span>
                      </span>
                    </li>
                  );
                })}
                </ol>
              </div>

              <div className="stepper-compact">
                <p className="stepper-compact-text">
                  {t("createStream.stepper.compactStatus", {
                    current: currentStep,
                    total: STEPPER_TOTAL_STEPS,
                    label: currentLabel,
                  })}
                </p>
                <div className="stepper-compact-track" aria-hidden="true">
                  <div
                    className="stepper-compact-fill"
                    style={{ width: `${trackFillPercent}%` }}
                  />
                </div>
              </div>
            </nav>
          );
        })()}

        <div className="modal-body-scroll">
          {error && (
            <div className="validation-message validation-message--error" style={{ margin: '1rem', padding: '0.75rem', borderRadius: '8px', background: 'rgba(255, 107, 107, 0.15)', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-danger)' }} role="alert">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ flexShrink: 0 }}>
                <circle cx="6" cy="6" r="5.5" stroke="currentColor" />
                <path d="M6 3.5V6.5" stroke="currentColor" strokeLinecap="round" />
                <circle cx="6" cy="8.5" r="0.5" fill="currentColor" />
              </svg>
              <span>{error}</span>
            </div>
          )}
          {wizardMode && currentStep === 1 && (
          <>
            <hr className="divider" />
            <div className="section-header">
              <h3>{t("createStream.step1.header")}</h3>
              <p>{t("createStream.step1.subheader")}</p>
            </div>
            {(() => {
              // Derived per-field validation state (not stored, computed inline)
              const recipientError = touched.recipient
                ? (!recipient.trim()
                    ? t("createStream.validation.recipientRequired")
                    : (wallet.connected && wallet.address && recipient.trim().toLowerCase() === wallet.address.toLowerCase())
                    ? 'Recipient cannot be the same as the connected wallet address.'
                    : !isValidStellarAddress(recipient.trim())
                    ? t("createStream.validation.recipientInvalid")
                    : undefined)
                : undefined;
              const recipientSuccess = touched.recipient && !recipientError && recipient.trim().length > 0;

              const depositAmountNum = parseFloat(depositAmount.replace(/,/g, ''));
              const depositError = touched.depositAmount
                ? (!depositAmount.trim() || isNaN(depositAmountNum) || depositAmountNum <= 0
                    ? t("createStream.validation.depositPositive")
                    : undefined)
                : undefined;
              const depositSuccess = touched.depositAmount && !depositError && depositAmount.trim().length > 0;

              return (
                <>
                  <InputField
                    id="create-stream-recipient"
                    label={t("createStream.step1.recipientLabel")}
                    required
                    error={recipientError}
                    helperText={t("createStream.step1.recipientHelper")}
                    success={recipientSuccess}
                  >
                    <RecipientAddressPicker
                      value={recipient}
                      onRecipientChange={(value) => {
                        setRecipient(value);
                        if (errors.recipient) setErrors(prev => ({ ...prev, recipient: undefined }));
                      }}
                      ref={recipientInputRef}
                      onBlur={() => handleBlur('recipient')}
                      placeholder={t("createStream.step1.recipientPlaceholder")}
                    />
                  </InputField>

                  <InputField
                    id="create-stream-deposit"
                    label={t("createStream.step1.depositLabel")}
                    required
                    error={depositError}
                    helperText={t("createStream.step1.depositHelper")}
                    success={depositSuccess}
                  >
                    <input
                      type="text"
                      inputMode="decimal"
                      className="input-field"
                      value={depositAmount}
                      onChange={(e) => {
                        const v = sanitizeDepositAmountInput(e.target.value);
                        setDepositAmount(v);
                        if (errors.depositAmount) setErrors(prev => ({ ...prev, depositAmount: undefined }));
                      }}
                      onBlur={() => handleBlur('depositAmount')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleNext();
                        }
                      }}
                      placeholder={t("createStream.step1.depositPlaceholder")}
                    />
                  </InputField>

                  {/* Stream Label Color Swatch Picker & Live Contrast Check */}
                  <LabelColorPicker
                    value={labelColor}
                    onChange={setLabelColor}
                    instanceId="wizard"
                    onContrastStateChange={setContrastState}
                    onClearError={() => { if (error) setError(null); }}
                  />
                    </>
                  );
                })()}
            <RecipientAmountSection
              recipient={recipient}
              depositAmount={depositAmount}
              errors={recipientAmountErrors}
              touched={touched}
              recipientInputRef={recipientInputRef}
              onRecipientChange={(value) => {
                setRecipient(value);
                if (errors.recipient) setErrors(prev => ({ ...prev, recipient: undefined }));
              }}
              onRecipientBlur={() => handleBlur('recipient')}
              onDepositAmountChange={(raw) => {
                const v = sanitizeDepositAmountInput(raw);
                setDepositAmount(v);
                if (errors.depositAmount) setErrors(prev => ({ ...prev, depositAmount: undefined }));
              }}
              onDepositAmountBlur={() => handleBlur('depositAmount')}
              onDepositEnter={handleNext}
            >
              {/* Stream Label Color Swatch Picker & Live Contrast Check */}
              <div className="label-color-section" role="region" aria-labelledby="label-color-heading">
                    <div className="label-color-header">
                      <label id="label-color-heading" className="label-color-title">
                        Stream Label Color <span style={{ color: 'var(--muted)', fontWeight: 'normal' }}>(Optional)</span>
                      </label>
                      <div className="swatch-theme-toggle" role="group" aria-label="Contrast background theme preview">
                        <span>Against:</span>
                        <button
                          type="button"
                          className={targetTheme === 'light' ? 'active' : ''}
                          onClick={() => setTargetTheme('light')}
                          aria-pressed={targetTheme === 'light'}
                        >
                          Light (#FFF)
                        </button>
                        <button
                          type="button"
                          className={targetTheme === 'dark' ? 'active' : ''}
                          onClick={() => setTargetTheme('dark')}
                          aria-pressed={targetTheme === 'dark'}
                        >
                          Dark (#0A0E17)
                        </button>
                      </div>
                    </div>

                    {/* Swatch Grid */}
                    <div
                      className="swatch-grid"
                      role="radiogroup"
                      aria-label="Stream label color swatches"
                    >
                      {LABEL_COLOR_SWATCHES.map((swatch, idx) => {
                        const isSelected = labelColor.toLowerCase() === swatch.hex.toLowerCase();
                        const isFocused = focusedSwatchIndex === idx;
                        const isLightSwatch = ['#ffffff', '#fef08a', '#94a3b8'].includes(swatch.hex.toLowerCase());

                        return (
                          <button
                            key={swatch.hex}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            aria-label={`${swatch.label} (${swatch.hex})`}
                            tabIndex={isFocused || (focusedSwatchIndex === 0 && idx === 0) ? 0 : -1}
                            className={`swatch-btn ${isSelected ? 'selected' : ''} ${isLightSwatch ? 'swatch-btn--light' : ''}`}
                            style={{ backgroundColor: swatch.hex }}
                            onClick={() => {
                              setLabelColor(swatch.hex);
                              setCustomHexInput(swatch.hex);
                              setFocusedSwatchIndex(idx);
                              setOverrideContrast(false);
                              if (error) setError(null);
                            }}
                            onKeyDown={(e) => handleSwatchKeyDown(e, idx)}
                          >
                            {isSelected && (
                              <svg
                                className="swatch-btn-checkmark"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </button>
                        );
                      })}

                      {labelColor && (
                        <button
                          type="button"
                          className="swatch-clear-btn"
                          onClick={() => {
                            setLabelColor('');
                            setCustomHexInput('');
                            setOverrideContrast(false);
                            if (error) setError(null);
                          }}
                          aria-label="Clear label color selection"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    {/* Custom Hex Row */}
                    <div className="swatch-custom-input-row">
                      <label htmlFor="custom-label-hex" style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                        Custom Hex:
                      </label>
                      <input
                        id="custom-label-hex"
                        type="text"
                        className="swatch-custom-input"
                        placeholder="#3B82F6"
                        maxLength={7}
                        value={customHexInput}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomHexInput(val);
                          if (error) setError(null);
                          if (/^#?[0-9A-Fa-f]{6}$/.test(val)) {
                            const formatted = val.startsWith('#') ? val : `#${val}`;
                            setLabelColor(formatted);
                            setOverrideContrast(false);
                          }
                        }}
                      />
                    </div>

                    {/* Live Contrast Indicator Badge */}
                    <div
                      className="contrast-badge-container"
                      aria-live="polite"
                      aria-atomic="true"
                      id="label-color-contrast-status"
                    >
                      {contrastState === 'no-selection' && (
                        <span className="contrast-badge contrast-badge--none">
                          No color selected
                        </span>
                      )}
                      {contrastState === 'AA-pass' && (
                        <span className="contrast-badge contrast-badge--pass">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          {contrastEval?.formattedRatio} — Pass AA
                        </span>
                      )}
                      {contrastState === 'AA-fail-blocked' && (
                        <span className="contrast-badge contrast-badge--fail">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                            <line x1="12" y1="9" x2="12" y2="13" />
                            <line x1="12" y1="17" x2="12.01" y2="17" />
                          </svg>
                          {contrastEval?.formattedRatio} — Fail AA
                        </span>
                      )}
                      {contrastState === 'AA-fail-overridden' && (
                        <span className="contrast-badge contrast-badge--overridden">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                            <line x1="12" y1="9" x2="12" y2="13" />
                            <line x1="12" y1="17" x2="12.01" y2="17" />
                          </svg>
                          {contrastEval?.formattedRatio} — Fail AA (Overridden)
                        </span>
                      )}
                    </div>

                    {/* Blocked / Low Contrast Warning Alert with Override Affordance */}
                    {(contrastState === 'AA-fail-blocked' || contrastState === 'AA-fail-overridden') && (
                      <div
                        className="contrast-warning-box"
                        role={contrastState === 'AA-fail-blocked' ? 'alert' : 'region'}
                        aria-live={contrastState === 'AA-fail-blocked' ? 'assertive' : 'polite'}
                      >
                        <div className="contrast-warning-text">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                            <line x1="12" y1="9" x2="12" y2="13" />
                            <line x1="12" y1="17" x2="12.01" y2="17" />
                          </svg>
                          <span>
                            Low contrast label color ({contrastEval?.formattedRatio}). May be unreadable against the surface.
                          </span>
                        </div>
                        <div className="contrast-override-row">
                          <input
                            type="checkbox"
                            id="override-contrast-checkbox"
                            className="contrast-override-checkbox"
                            checked={overrideContrast}
                            onChange={(e) => {
                              setOverrideContrast(e.target.checked);
                              if (error) setError(null);
                            }}
                          />
                          <label htmlFor="override-contrast-checkbox" className="contrast-override-label">
                            Use low-contrast color anyway (not recommended)
                          </label>
                        </div>
                      </div>
                    )}
              </div>
            </RecipientAmountSection>
            <div className="info-box" role="region" aria-labelledby="info-box-title">
              <div id="info-box-title" className="info-box-title">{t("createStream.step1.infoBoxTitle")}</div>
              <p className="info-box-text">
                {t("createStream.step1.infoBoxText")}
              </p>
            </div>
          </>
        )}
        {wizardMode && currentStep === 2 && (
          <>
            <hr className="divider" />

            <div className="section-header">
              <h3>{t("createStream.step2.header")}</h3>
              <p>{t("createStream.step2.subheader")}</p>
              <p className="text-xs text-[var(--text-muted)]">
                {t("createStream.step2.timezoneNote")}
              </p>
            </div>

            <RateScheduleSection
              accrualRate={accrualRate}
              duration={duration}
              startTimeOption={startTimeOption}
              customStartDate={customStartDate}
              cliffEnabled={cliffEnabled}
              cliffDate={cliffDate}
              requiredDeposit={requiredDeposit}
              userDeposit={userDeposit}
              errors={rateScheduleErrors}
              touched={touched}
              onAccrualRateChange={setAccrualRate}
              onAccrualRateBlur={() => handleBlur('accrualRate')}
              onDurationChange={setDuration}
              onDurationBlur={() => handleBlur('duration')}
              onDurationEnter={handleNext}
              onStartTimeOptionChange={setStartTimeOption}
              onCustomStartDateChange={setCustomStartDate}
              onCustomStartDateBlur={() => handleBlur('customStartDate')}
              onCliffEnabledChange={setCliffEnabled}
              onCliffDateChange={setCliffDate}
              onCliffDateBlur={() => handleBlur('cliffDate')}
              idPrefix="create-stream"
            />
          </>
        )}

          {wizardMode && currentStep === 3 &&
            (() => {
              // Accrual-preview inputs mirror buildSubmissionPayload() so the
              // curve reflects exactly what will be submitted.
              const rawStartMs =
                startTimeOption === "now"
                  ? Date.now()
                  : new Date(customStartDate).getTime();
              const reviewStartMs = Number.isFinite(rawStartMs)
                ? rawStartMs
                : Date.now();
              const reviewDurationDays = parseFloat(duration) || 0;
              const reviewEndMs =
                reviewStartMs +
                Math.floor(reviewDurationDays * 24 * 60 * 60 * 1000);
              const reviewCliffMs =
                cliffEnabled && cliffDate ? new Date(cliffDate).getTime() : null;
              const reviewTotalMinor = amountToSmallestUnits(
                depositAmount,
                USDC_DECIMAL_PLACES,
              );
              return (
                <>
                  <hr className="divider" />
                  <StreamReviewSummary
                    recipient={reviewRecipient}
                    reviewDeposit={reviewDeposit}
                    accrualRate={accrualRate}
                    duration={duration}
                    durationUnit={durationUnit}
                    startTimeOption={startTimeOption}
                    customStartDate={customStartDate}
                    cliffEnabled={cliffEnabled}
                    cliffDate={cliffDate}
                    onEditStep={(step) => {
                      resetTransactionState();
                      setCurrentStep(step);
                    }}
                    isBusyCreating={isBusyCreating}
                    afterCards={
                      <>
                        <div className="review-card review-card-vertical">
                          <div className="review-card-header">
                            <div className="review-card-title">Accrual preview</div>
                          </div>
                          <AccrualPreview
                            total={reviewTotalMinor}
                            startMs={reviewStartMs}
                            cliffMs={reviewCliffMs}
                            endMs={reviewEndMs}
                            decimals={USDC_DECIMAL_PLACES}
                          />
                        </div>

                        {streamError && (
                          <div className="review-error-box" role="alert">
                            <div>
                              <strong>{t("createStream.step3.errorTitle")}</strong>
                              <p>{streamError}</p>
                            </div>
                            <button
                              type="button"
                              className="review-error-retry"
                              onClick={handleNext}
                              disabled={txSubmission.status === "submitting" || txSubmission.status === "pending"}
                            >
                              {t("createStream.step3.tryAgainBtn")}
                            </button>
                          </div>
                        )}
                      </>
                    }
                  />

                   {/* Offline queue banner */}
                   {queuedSubmission && !queueFlushError && (
                     <div
                       className="offline-queue-banner"
                       role="status"
                       aria-live="polite"
                     >
                       <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                         <circle cx="12" cy="12" r="10" />
                         <polyline points="12 6 12 12 16 14" />
                       </svg>
                       <div className="offline-queue-banner__content">
                         <strong>Queued — will submit when back online</strong>
                         <p>You're offline. We saved your stream details on this device and will submit them automatically the moment your connection returns — no need to resubmit.</p>
                         <p className="offline-queue-banner__position">Queue position: {queuedSubmission.position} of {queueLength}</p>
                       </div>
                     </div>
                   )}

                   {/* Queue flush error banner */}
                   {queueFlushError && (
                     <div
                       className="offline-queue-banner offline-queue-banner--failed"
                       role="alert"
                       aria-live="assertive"
                     >
                       <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                         <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                         <line x1="12" y1="9" x2="12" y2="13" />
                         <line x1="12" y1="17" x2="12.01" y2="17" />
                       </svg>
                       <div className="offline-queue-banner__content">
                         <strong>Your queued stream couldn't be submitted.</strong>
                         <p>{queueFlushError}</p>
                         <div className="offline-queue-banner__actions">
                           <button
                             type="button"
                             className="offline-queue-banner__btn offline-queue-banner__btn--primary"
                             onClick={() => {
                               setQueueFlushError(null);
                               const payload = pendingSubmissionRef.current;
                               if (payload) {
                                 txSubmission.submit();
                               }
                             }}
                           >
                             Retry now
                           </button>
                           <button
                             type="button"
                             className="offline-queue-banner__btn"
                             onClick={() => {
                               setQueueFlushError(null);
                               setQueuedSubmission(null);
                               setQueueLength(0);
                               setCurrentStep(1);
                             }}
                           >
                             Edit details
                           </button>
                         </div>
                       </div>
                     </div>
                   )}

                   {txSubmission.status === "submitting" && (
                     <div
                       className="transaction-status-box"
                       role="status"
                       aria-live="polite"
                     >
                       {t("createStream.step3.statusSubmitting")}
                     </div>
                   )}
                   {txSubmission.status === "pending" && (
                     <div
                       className="transaction-status-box"
                       role="status"
                       aria-live="polite"
                     >
                       {t("createStream.step3.statusWaiting")}
                       <span className="transaction-status-detail">
                         {t("createStream.step3.statusDetail", {
                           attempts: txSubmission.attempts,
                           txHash: txSubmission.txHash
                             ? `${txSubmission.txHash.slice(0, 10)}...${txSubmission.txHash.slice(-8)}`
                             : "",
                         })}
                       </span>
                     </div>
                   )}
                   {(txSubmission.status === "timeout" ||
                     txSubmission.status === "failed") &&
                     !streamError && (
                     <div
                       className="transaction-status-box transaction-status-box--error"
                       role="alert"
                     >
                       {txSubmission.error ??
                         t("createStream.step3.statusFailed", {
                           error: "Transaction confirmation failed. Please retry.",
                         })}
                     </div>
                   )}
                </>
              );
            })()}

          {!wizardMode && (
            <div className="advanced-form">
              {/* ── Section 1: Recipient & Amount ─────────────────────── */}
              <section className="advanced-section" aria-labelledby="advanced-section-1-title">
                <hr className="advanced-section__divider" />
                <div className="advanced-section__header">
                  <h3 id="advanced-section-1-title" className="advanced-section__title">
                    {t("createStream.advanced.section1Header")}
                  </h3>
                  <p className="advanced-section__desc">
                    {t("createStream.advanced.section1Desc")}
                  </p>
                </div>
                <div className="advanced-section__body">
                  {(() => {
                    const recipientError = touched.recipient
                      ? (!recipient.trim()
                          ? t("createStream.validation.recipientRequired")
                          : (wallet.connected && wallet.address && recipient.trim().toLowerCase() === wallet.address.toLowerCase())
                          ? 'Recipient cannot be the same as the connected wallet address.'
                          : !isValidStellarAddress(recipient.trim())
                          ? t("createStream.validation.recipientInvalid")
                          : undefined)
                      : undefined;
                    const recipientSuccess = touched.recipient && !recipientError && recipient.trim().length > 0;
                    const depositAmountNum = parseFloat(depositAmount.replace(/,/g, ''));
                    const depositError = touched.depositAmount
                      ? (!depositAmount.trim() || isNaN(depositAmountNum) || depositAmountNum <= 0
                          ? t("createStream.validation.depositPositive")
                          : undefined)
                      : undefined;
                    const depositSuccess = touched.depositAmount && !depositError && depositAmount.trim().length > 0;

                    return (
                      <>
                        <InputField
                          id="create-stream-recipient"
                          label={t("createStream.step1.recipientLabel")}
                          required
                          error={recipientError}
                          helperText={t("createStream.step1.recipientHelper")}
                          success={recipientSuccess}
                        >
                          <RecipientAddressPicker
                            value={recipient}
                            onRecipientChange={(value) => {
                              setRecipient(value);
                              if (error) setError(null);
                            }}
                            ref={recipientInputRef}
                            onBlur={() => handleBlur('recipient')}
                            placeholder={t("createStream.step1.recipientPlaceholder")}
                          />
                        </InputField>

                        <InputField
                          id="create-stream-deposit"
                          label={t("createStream.step1.depositLabel")}
                          required
                          error={depositError}
                          helperText={t("createStream.step1.depositHelper")}
                          success={depositSuccess}
                        >
                          <input
                            type="text"
                            inputMode="decimal"
                            className="input-field"
                            value={depositAmount}
                            onChange={(e) => {
                              const v = sanitizeDepositAmountInput(e.target.value);
                              setDepositAmount(v);
                              if (error) setError(null);
                            }}
                            onBlur={() => handleBlur('depositAmount')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleNext();
                              }
                            }}
                            placeholder={t("createStream.step1.depositPlaceholder")}
                          />
                        </InputField>

                        <LabelColorPicker
                          value={labelColor}
                          onChange={setLabelColor}
                          instanceId="advanced"
                          onContrastStateChange={setContrastState}
                          onClearError={() => { if (error) setError(null); }}
                        />
                      </>
                    );
                  })()}
                  <RecipientAmountSection
                    recipient={recipient}
                    depositAmount={depositAmount}
                    errors={recipientAmountErrors}
                    touched={touched}
                    recipientInputRef={recipientInputRef}
                    onRecipientChange={(value) => {
                      setRecipient(value);
                      if (error) setError(null);
                    }}
                    onRecipientBlur={() => handleBlur('recipient')}
                    onDepositAmountChange={(raw) => {
                      const v = sanitizeDepositAmountInput(raw);
                      setDepositAmount(v);
                      if (error) setError(null);
                    }}
                    onDepositAmountBlur={() => handleBlur('depositAmount')}
                    onDepositEnter={handleNext}
                  >
                    <div className="label-color-section" role="region" aria-labelledby="advanced-label-color-heading">
                          <div className="label-color-header">
                            <label id="advanced-label-color-heading" className="label-color-title">
                              Stream Label Color <span style={{ color: 'var(--muted)', fontWeight: 'normal' }}>(Optional)</span>
                            </label>
                            <div className="swatch-theme-toggle" role="group" aria-label="Contrast background theme preview">
                              <span>Against:</span>
                              <button
                                type="button"
                                className={targetTheme === 'light' ? 'active' : ''}
                                onClick={() => setTargetTheme('light')}
                                aria-pressed={targetTheme === 'light'}
                              >
                                Light (#FFF)
                              </button>
                              <button
                                type="button"
                                className={targetTheme === 'dark' ? 'active' : ''}
                                onClick={() => setTargetTheme('dark')}
                                aria-pressed={targetTheme === 'dark'}
                              >
                                Dark (#0A0E17)
                              </button>
                            </div>
                          </div>

                          <div
                            className="swatch-grid"
                            role="radiogroup"
                            aria-label="Stream label color swatches"
                          >
                            {LABEL_COLOR_SWATCHES.map((swatch, idx) => {
                              const isSelected = labelColor.toLowerCase() === swatch.hex.toLowerCase();
                              const isFocused = focusedSwatchIndex === idx;
                              const isLightSwatch = ['#ffffff', '#fef08a', '#94a3b8'].includes(swatch.hex.toLowerCase());

                              return (
                                <button
                                  key={swatch.hex}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  aria-label={`${swatch.label} (${swatch.hex})`}
                                  tabIndex={isFocused || (focusedSwatchIndex === 0 && idx === 0) ? 0 : -1}
                                  className={`swatch-btn ${isSelected ? 'selected' : ''} ${isLightSwatch ? 'swatch-btn--light' : ''}`}
                                  style={{ backgroundColor: swatch.hex }}
                                  onClick={() => {
                                    setLabelColor(swatch.hex);
                                    setCustomHexInput(swatch.hex);
                                    setFocusedSwatchIndex(idx);
                                    setOverrideContrast(false);
                                    if (error) setError(null);
                                  }}
                                  onKeyDown={(e) => handleSwatchKeyDown(e, idx)}
                                >
                                  {isSelected && (
                                    <svg
                                      className="swatch-btn-checkmark"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="3.5"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden="true"
                                    >
                                      <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                  )}
                                </button>
                              );
                            })}

                            {labelColor && (
                              <button
                                type="button"
                                className="swatch-clear-btn"
                                onClick={() => {
                                  setLabelColor('');
                                  setCustomHexInput('');
                                  setOverrideContrast(false);
                                  if (error) setError(null);
                                }}
                                aria-label="Clear label color selection"
                              >
                                Clear
                              </button>
                            )}
                          </div>

                          <div className="swatch-custom-input-row">
                            <label htmlFor="advanced-custom-label-hex" style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
                              Custom Hex:
                            </label>
                            <input
                              id="advanced-custom-label-hex"
                              type="text"
                              className="swatch-custom-input"
                              placeholder="#3B82F6"
                              maxLength={7}
                              value={customHexInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomHexInput(val);
                                if (error) setError(null);
                                if (/^#?[0-9A-Fa-f]{6}$/.test(val)) {
                                  const formatted = val.startsWith('#') ? val : `#${val}`;
                                  setLabelColor(formatted);
                                  setOverrideContrast(false);
                                }
                              }}
                            />
                          </div>

                          <div
                            className="contrast-badge-container"
                            aria-live="polite"
                            aria-atomic="true"
                            id="advanced-label-color-contrast-status"
                          >
                            {contrastState === 'no-selection' && (
                              <span className="contrast-badge contrast-badge--none">
                                No color selected
                              </span>
                            )}
                            {contrastState === 'AA-pass' && (
                              <span className="contrast-badge contrast-badge--pass">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                                {contrastEval?.formattedRatio} — Pass AA
                              </span>
                            )}
                            {contrastState === 'AA-fail-blocked' && (
                              <span className="contrast-badge contrast-badge--fail">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                  <line x1="12" y1="9" x2="12" y2="13" />
                                  <line x1="12" y1="17" x2="12.01" y2="17" />
                                </svg>
                                {contrastEval?.formattedRatio} — Fail AA
                              </span>
                            )}
                            {contrastState === 'AA-fail-overridden' && (
                              <span className="contrast-badge contrast-badge--overridden">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                  <line x1="12" y1="9" x2="12" y2="13" />
                                  <line x1="12" y1="17" x2="12.01" y2="17" />
                                </svg>
                                {contrastEval?.formattedRatio} — Fail AA (Overridden)
                              </span>
                            )}
                          </div>

                          {(contrastState === 'AA-fail-blocked' || contrastState === 'AA-fail-overridden') && (
                            <div
                              className="contrast-warning-box"
                              role={contrastState === 'AA-fail-blocked' ? 'alert' : 'region'}
                              aria-live={contrastState === 'AA-fail-blocked' ? 'assertive' : 'polite'}
                            >
                              <div className="contrast-warning-text">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                                  <line x1="12" y1="9" x2="12" y2="13" />
                                  <line x1="12" y1="17" x2="12.01" y2="17" />
                                </svg>
                                <span>
                                  Low contrast label color ({contrastEval?.formattedRatio}). May be unreadable against the surface.
                                </span>
                              </div>
                              <div className="contrast-override-row">
                                <input
                                  type="checkbox"
                                  id="advanced-override-contrast-checkbox"
                                  className="contrast-override-checkbox"
                                  checked={overrideContrast}
                                  onChange={(e) => {
                                    setOverrideContrast(e.target.checked);
                                    if (error) setError(null);
                                  }}
                                />
                                <label htmlFor="advanced-override-contrast-checkbox" className="contrast-override-label">
                                  Use low-contrast color anyway (not recommended)
                                </label>
                              </div>
                            </div>
                          )}
                    </div>
                  </RecipientAmountSection>
                </div>
              </section>

              {/* ── Section 2: Rate & Schedule ─────────────────────────── */}
              <section className="advanced-section" aria-labelledby="advanced-section-2-title">
                <hr className="advanced-section__divider" />
                <div className="advanced-section__header">
                  <h3 id="advanced-section-2-title" className="advanced-section__title">
                    {t("createStream.advanced.section2Header")}
                  </h3>
                  <p className="advanced-section__desc">
                    {t("createStream.advanced.section2Desc")}
                  </p>
                </div>
                <div className="advanced-section__body">
                  <RateScheduleSection
                    accrualRate={accrualRate}
                    duration={duration}
                    startTimeOption={startTimeOption}
                    customStartDate={customStartDate}
                    cliffEnabled={cliffEnabled}
                    cliffDate={cliffDate}
                    requiredDeposit={requiredDeposit}
                    userDeposit={userDeposit}
                    errors={rateScheduleErrors}
                    touched={touched}
                    onAccrualRateChange={setAccrualRate}
                    onAccrualRateBlur={() => handleBlur('accrualRate')}
                    onDurationChange={setDuration}
                    onDurationBlur={() => handleBlur('duration')}
                    onDurationEnter={handleNext}
                    onStartTimeOptionChange={setStartTimeOption}
                    onCustomStartDateChange={setCustomStartDate}
                    onCustomStartDateBlur={() => handleBlur('customStartDate')}
                    onCliffEnabledChange={setCliffEnabled}
                    onCliffDateChange={setCliffDate}
                    onCliffDateBlur={() => handleBlur('cliffDate')}
                    idPrefix="advanced"
                  />
                </div>
              </section>

              {/* ── Section 3: Summary & Create ─────────────────────────── */}
              <section className="advanced-section" aria-labelledby="advanced-section-3-title">
                <hr className="advanced-section__divider" />
                <div className="advanced-section__header">
                  <h3 id="advanced-section-3-title" className="advanced-section__title">
                    {t("createStream.advanced.section3Header")}
                  </h3>
                  <p className="advanced-section__desc">
                    {t("createStream.advanced.section3Desc")}
                  </p>
                </div>
                <div className="advanced-section__body">
                  <StreamReviewSummary
                    recipient={reviewRecipient}
                    reviewDeposit={reviewDeposit}
                    accrualRate={accrualRate}
                    duration={duration}
                    durationUnit={durationUnit}
                    startTimeOption={startTimeOption}
                    customStartDate={customStartDate}
                    cliffEnabled={cliffEnabled}
                    cliffDate={cliffDate}
                  />
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer">
          {!wizardMode ? (
            <>
              <button
                type="button"
                className="btn btn-cancel"
                onClick={handleCancel}
                disabled={isBusyCreating}
              >
                {t("createStream.button.cancel")}
              </button>
              <button
                type="button"
                className="btn btn-next"
                onClick={handleNext}
                disabled={isBusyCreating}
                aria-busy={isBusyCreating}
              >
                {isBusyCreating && (
                  <span className="btn-spinner" aria-hidden="true" data-testid="btn-spinner" />
                )}
                {t("createStream.advanced.createBtn")}
              </button>
            </>
          ) : currentStep === 1 ? (
            <>
              <button
                type="button"
                className="btn btn-cancel"
                onClick={handleCancel}
                disabled={isBusyCreating}
              >
                {t("createStream.button.cancel")}
              </button>
              <button
                type="button"
                className="btn btn-next"
                onClick={handleNext}
                disabled={isBusyCreating}
              >
                {t("createStream.button.next")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-back"
                onClick={handleBack}
                disabled={isBusyCreating || !!queuedSubmission}
              >
                {t("createStream.button.back")}
              </button>
              <button
                type="button"
                className="btn btn-next"
                onClick={handleNext}
                disabled={isBusyCreating || !!queuedSubmission}
                aria-busy={isBusyCreating && currentStep === 3}
              >
                {(isBusyCreating && currentStep === 3) && (
                  <span className="btn-spinner" aria-hidden="true" data-testid="btn-spinner" />
                )}
                {submitButtonLabel}
              </button>
            </>
          )}
        </div>
          </>
        )}
      </div>
    </div>
  );
}
