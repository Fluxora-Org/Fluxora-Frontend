import type { ReactNode } from 'react';
import TruncatedAddress from '../common/TruncatedAddress';
import { formatLocalDateTime } from '../../lib/createStreamDates';
import { useI18n } from '../../i18n';

export interface StreamReviewSummaryProps {
  recipient: string;
  reviewDeposit: string;
  accrualRate: string;
  duration: string;
  durationUnit: string;
  startTimeOption: 'now' | 'custom';
  customStartDate: string;
  cliffEnabled: boolean;
  cliffDate: string;
  onEditStep?: (step: 1 | 2) => void;
  isBusyCreating?: boolean;
  afterCards?: ReactNode;
}

export function StreamReviewSummary({
  recipient,
  reviewDeposit,
  accrualRate,
  duration,
  durationUnit,
  startTimeOption,
  customStartDate,
  cliffEnabled,
  cliffDate,
  onEditStep,
  isBusyCreating = false,
  afterCards,
}: StreamReviewSummaryProps) {
  const { t } = useI18n();

  return (
    <>
      <div className="review-cards">
        {/* Recipient card */}
        <div className="review-card review-card-vertical">
          <div className="review-card-header">
            <span className="review-card-icon" aria-hidden="true">
              <svg
                width="20"
                height="20"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
            </span>
            <div className="review-card-title">
              {t("createStream.step3.recipientCardTitle")}
            </div>
            {onEditStep && (
              <button
                type="button"
                className="review-card-edit"
                onClick={() => onEditStep(1)}
                disabled={isBusyCreating}
                aria-label={t("createStream.step3.editRecipientAria")}
              >
                {t("createStream.step3.editBtn")}
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                  />
                </svg>
              </button>
            )}
          </div>
          <div className="review-card-content">
            <div className="review-card-sublabel">
              {t("createStream.step3.addressLabel")}
            </div>
            <TruncatedAddress
              address={recipient}
              className="review-card-address"
            />
          </div>
        </div>

        {/* Deposit card */}
        <div className="review-card review-card-vertical">
          <div className="review-card-header">
            <span className="review-card-icon" aria-hidden="true">
              <svg
                width="20"
                height="20"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </span>
            <div className="review-card-title">
              {t("createStream.step3.depositCardTitle")}
            </div>
            {onEditStep && (
              <button
                type="button"
                className="review-card-edit"
                onClick={() => onEditStep(1)}
                disabled={isBusyCreating}
                aria-label={t("createStream.step3.editDepositAria")}
              >
                {t("createStream.step3.editBtn")}
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                  />
                </svg>
              </button>
            )}
          </div>
          <div className="review-card-content">
            <div className="review-card-amount">
              {reviewDeposit}{" "}
              <span className="review-card-unit">USDC</span>
            </div>
          </div>
        </div>

        {/* Rate & schedule card */}
        <div className="review-card review-card-schedule-card">
          <div className="review-card-schedule-header">
            <span className="review-card-icon" aria-hidden="true">
              <svg
                width="20"
                height="20"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                />
              </svg>
            </span>
            <div className="review-card-title">
              {t("createStream.step3.rateScheduleCardTitle")}
            </div>
            {onEditStep && (
              <button
                type="button"
                className="review-card-edit"
                onClick={() => onEditStep(2)}
                disabled={isBusyCreating}
                aria-label={t("createStream.step3.editRateScheduleAria")}
              >
                {t("createStream.step3.editBtn")}
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                  />
                </svg>
              </button>
            )}
          </div>
          <div className="review-card-rows">
            <div className="review-card-row">
              <span className="review-card-row-icon" aria-hidden="true">
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                  />
                </svg>
              </span>
              <span className="review-card-row-label">
                {t("createStream.step3.rateLabel")}
              </span>
              <span className="review-card-row-value">
                {t("createStream.step3.rateValue", { accrualRate })}
              </span>
            </div>
            <div className="review-card-row">
              <span className="review-card-row-icon" aria-hidden="true">
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </span>
              <span className="review-card-row-label">
                {t("createStream.step3.durationLabel")}
              </span>
              <span className="review-card-row-value">
                {t("createStream.step3.durationValue", {
                  duration,
                  unit: durationUnit,
                })}
              </span>
            </div>
            <div className="review-card-row">
              <span className="review-card-row-icon" aria-hidden="true">
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                  />
                </svg>
              </span>
              <span className="review-card-row-label">
                {t("createStream.step3.startLabel")}
              </span>
              <span className="review-card-row-value">
                {startTimeOption === "now"
                  ? t("createStream.step3.startImmediately")
                  : customStartDate
                    ? formatLocalDateTime(customStartDate)
                    : "—"}
              </span>
            </div>
            <div className="review-card-row">
              <span className="review-card-row-icon" aria-hidden="true">
                <svg
                  width="14"
                  height="14"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <circle cx="12" cy="12" r="10" />
                  <path strokeLinecap="round" d="M12 6v6" />
                </svg>
              </span>
              <span className="review-card-row-label">
                {t("createStream.step3.cliffLabel")}
              </span>
              <span className="review-card-row-value">
                {cliffEnabled && cliffDate
                  ? formatLocalDateTime(cliffDate)
                  : t("createStream.step3.cliffNotSet")}
              </span>
            </div>
          </div>
        </div>
      </div>

      {afterCards}

      <div className="review-warning-box" role="region" aria-live="polite">
        <strong>{t("createStream.step3.warningTitle")}</strong>{" "}
        {t("createStream.step3.warningText", { reviewDeposit })}
      </div>
    </>
  );
}
