
import React, { useEffect, useRef, useState } from "react";
import { ShieldAlert, X, Loader2, CheckCircle2, AlertCircle } from "lucide-react";

export type TransactionStatus = "idle" | "pending" | "success" | "error";

export interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
  status?: TransactionStatus;
  errorMessage?: string;
  successMessage?: string;
  txHash?: string | null;
  destructive?: boolean;
  requireExplicitConfirmation?: boolean;
  explicitConfirmationLabel?: string;
  onRetry?: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  description,
  confirmText = "Confirm",
  cancelText = "Cancel",
  onConfirm,
  onCancel,
  status = "idle",
  errorMessage = "Transaction failed. Please try again.",
  successMessage = "Transaction confirmed successfully.",
  txHash = null,
  destructive = false,
  requireExplicitConfirmation = false,
  explicitConfirmationLabel = "I understand this action cannot be undone.",
  onRetry,
}) => {
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const checkboxRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  const [explicitlyConfirmed, setExplicitlyConfirmed] = useState(false);

  // Reset explicit confirmation when modal opens/closes.
  useEffect(() => {
    if (!isOpen) {
      setExplicitlyConfirmed(false);
    }
  }, [isOpen]);

  // Keep keyboard focus inside the dialog and restore it when the dialog closes.
  useEffect(() => {
    if (!isOpen) return;

    previousActiveElementRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      if (requireExplicitConfirmation && checkboxRef.current) {
        checkboxRef.current.focus();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 50);

    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;

      const focusable = modalRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) {
        event.preventDefault();
        modalRef.current?.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleTab);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleTab);
      previousActiveElementRef.current?.focus();
      previousActiveElementRef.current = null;
    };
  }, [isOpen, requireExplicitConfirmation]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = window.setTimeout(() => {
      if (status === "idle") {
        if (requireExplicitConfirmation && checkboxRef.current) {
          checkboxRef.current.focus();
        } else {
          confirmBtnRef.current?.focus();
        }
      } else if (status === "pending") {
        modalRef.current?.focus();
      }
    }, 50);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen, status, requireExplicitConfirmation]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && status !== "pending") {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel, status]);

  if (!isOpen) return null;

  const isPending = status === "pending";
  const isSuccess = status === "success";
  const isError = status === "error";

  const renderStatusIcon = () => {
    if (isPending) return <Loader2 size={26} className="animate-spin" aria-hidden="true" />;
    if (isSuccess) return <CheckCircle2 size={26} aria-hidden="true" />;
    if (isError) return <AlertCircle size={26} aria-hidden="true" />;
    return <ShieldAlert size={26} aria-hidden="true" />;
  };

  const renderStatusMessage = () => {
    if (isPending) return "Transaction in progress...";
    if (isSuccess) return successMessage;
    if (isError) return errorMessage;
    return null;
  };

  const isConfirmDisabled =
    isPending || (requireExplicitConfirmation && !explicitlyConfirmed);

  const confirmButtonClass = destructive
    ? "flex-1 py-3 px-4 rounded-xl bg-[var(--status-error)] hover:opacity-90 text-[var(--color-cta-primary-text)] font-bold text-sm shadow-lg transition-all outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--status-error)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:opacity-50"
    : "flex-1 py-3 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-sm shadow-lg transition-all outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--accent)]";

  const statusColor = isError
    ? "text-[var(--status-error)] bg-[var(--status-error-bg)] border-[var(--status-error)]"
    : isSuccess
      ? "text-[var(--status-success)] bg-[var(--status-success-bg)] border-[var(--status-success)]"
      : isPending
        ? "text-[var(--text-secondary)] bg-[var(--surface-sunken)] border-[var(--border-neutral)]"
        : "";

  const renderActions = () => {
    if (isSuccess) {
      return (
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-3 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-sm shadow-lg transition-all outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent)]"
        >
          Close
        </button>
      );
    }

    if (isError) {
      return (
        <>
          <button
            type="button"
            onClick={onRetry}
            className="flex-1 py-3 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-bold text-sm shadow-lg transition-all outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent)]"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="py-3 px-4 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border-neutral)] text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)] font-semibold text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Cancel
          </button>
        </>
      );
    }

    // idle and pending
    return (
      <>
        <button
          ref={confirmBtnRef}
          type="button"
          onClick={onConfirm}
          disabled={isConfirmDisabled}
          className={confirmButtonClass}
        >
          {isPending ? (
            <span className="flex items-center justify-center gap-2">
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              Pending...
            </span>
          ) : (
            confirmText
          )}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          className="py-3 px-4 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border-neutral)] text-[var(--text-vivid)] hover:bg-[var(--surface-elevated)] font-semibold text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[var(--surface-sunken)]"
        >
          {cancelText}
        </button>
      </>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-heading"
      aria-describedby="confirm-modal-desc"
      tabIndex={-1}
      ref={modalRef}
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
    >
      <div className="w-full max-w-md bg-[var(--surface-base)] border border-[var(--border-neutral)] rounded-2xl shadow-2xl p-6 space-y-5 text-left relative animate-scale-up">
        {/* Header Icon */}
        <div className="flex items-start justify-between">
          <div
            className={`w-12 h-12 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border-neutral)] flex items-center justify-center ${isSuccess ? "text-[var(--status-success)]" : isError || destructive ? "text-[var(--status-error)]" : "text-[var(--text-vivid)]"}`}
          >
            {renderStatusIcon()}
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-vivid)] transition-colors rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50 disabled:cursor-not-allowed"
            aria-label="Cancel"
          >
            <X size={20} />
          </button>
        </div>

        {/* Text Content */}
        <div className="space-y-2">
          <h2
            id="confirm-modal-heading"
            className="text-lg font-bold text-[var(--text-vivid)] flex items-center gap-2"
          >
            {title}
          </h2>
          <p
            id="confirm-modal-desc"
            className="text-sm text-[var(--text-secondary)] leading-relaxed"
          >
            {description}
          </p>
          {requireExplicitConfirmation && status === "idle" && (
            <label className="mt-3 flex items-start gap-2.5 text-sm text-[var(--text-vivid)] cursor-pointer select-none">
              <input
                ref={checkboxRef}
                type="checkbox"
                checked={explicitlyConfirmed}
                onChange={(e) => setExplicitlyConfirmed(e.target.checked)}
                data-testid="confirm-modal-explicit-checkbox"
                className="mt-1 h-4 w-4 rounded border-[var(--border-neutral)]"
              />
              <span>{explicitConfirmationLabel}</span>
            </label>
          )}
          {renderStatusMessage() && (
            <div
              className={`mt-3 p-3 rounded-lg border text-sm font-medium ${statusColor}`}
              role="status"
              aria-live="polite"
            >
              <p className="m-0">{renderStatusMessage()}</p>
              {isSuccess && txHash && (
                <p
                  data-testid="confirm-modal-receipt"
                  className="mt-1.5 mb-0 text-xs font-mono break-all opacity-90"
                >
                  Receipt: {txHash}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-3 pt-2">
          {renderActions()}
        </div>
      </div>
    </div>
  );
};
