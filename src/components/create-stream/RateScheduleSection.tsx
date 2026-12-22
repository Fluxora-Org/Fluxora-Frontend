import { InputField } from '../InputField';
import { InputWithUnit } from '../InputWithUnit';
import { InfoTooltip } from '../InfoTooltip';
import { useI18n } from '../../i18n';

export interface RateScheduleSectionProps {
  accrualRate: string;
  duration: string;
  startTimeOption: 'now' | 'custom';
  customStartDate: string;
  cliffEnabled: boolean;
  cliffDate: string;
  requiredDeposit: string;
  userDeposit: number;
  errors: {
    accrualRate?: string;
    duration?: string;
    customStartDate?: string;
    cliffDate?: string;
  };
  touched: {
    accrualRate?: boolean;
    duration?: boolean;
    customStartDate?: boolean;
    cliffDate?: boolean;
  };
  onAccrualRateChange: (value: string) => void;
  onAccrualRateBlur: () => void;
  onDurationChange: (value: string) => void;
  onDurationBlur: () => void;
  onDurationEnter?: () => void;
  onStartTimeOptionChange: (option: 'now' | 'custom') => void;
  onCustomStartDateChange: (value: string) => void;
  onCustomStartDateBlur: () => void;
  onCliffEnabledChange: (enabled: boolean) => void;
  onCliffDateChange: (value: string) => void;
  onCliffDateBlur: () => void;
  idPrefix?: 'create-stream' | 'advanced';
}

export function RateScheduleSection({
  accrualRate,
  duration,
  startTimeOption,
  customStartDate,
  cliffEnabled,
  cliffDate,
  requiredDeposit,
  userDeposit,
  errors,
  touched,
  onAccrualRateChange,
  onAccrualRateBlur,
  onDurationChange,
  onDurationBlur,
  onDurationEnter,
  onStartTimeOptionChange,
  onCustomStartDateChange,
  onCustomStartDateBlur,
  onCliffEnabledChange,
  onCliffDateChange,
  onCliffDateBlur,
  idPrefix = 'create-stream',
}: RateScheduleSectionProps) {
  const { t } = useI18n();

  const isAdvanced = idPrefix === 'advanced';
  const accrualRateId = `${idPrefix}-accrual-rate`;
  const rateTooltipId = isAdvanced ? 'advanced-rate-tooltip' : 'stream-rate-tooltip';
  const durationId = `${idPrefix}-duration`;
  const durationTooltipId = isAdvanced ? 'advanced-duration-tooltip' : 'stream-duration-tooltip';
  const customStartDateId = `${idPrefix}-custom-start-date`;
  const cliffDateId = `${idPrefix}-cliff-date`;
  const cliffTooltipId = isAdvanced ? 'advanced-cliff-tooltip' : 'cliff-tooltip';

  const accrualRateError = touched.accrualRate ? errors.accrualRate : undefined;
  const accrualRateSuccess = Boolean(
    touched.accrualRate && !accrualRateError && accrualRate.trim().length > 0,
  );

  const durationError = touched.duration ? errors.duration : undefined;
  const durationSuccess = Boolean(
    touched.duration && !durationError && duration.trim().length > 0,
  );

  const customStartDateError =
    startTimeOption === 'custom' && touched.customStartDate
      ? errors.customStartDate
      : undefined;
  const customStartDateSuccess = Boolean(
    startTimeOption === 'custom' &&
      touched.customStartDate &&
      !customStartDateError &&
      customStartDate,
  );

  const cliffDateError =
    cliffEnabled && touched.cliffDate ? errors.cliffDate : undefined;
  const cliffDateSuccess = Boolean(
    cliffEnabled && touched.cliffDate && !cliffDateError && cliffDate,
  );

  return (
    <>
      {/* Stream Rate */}
      <div className="form-group">
        <label htmlFor={accrualRateId} className="form-label">
          {t("createStream.step2.rateLabel")}
          {<span className="required" aria-hidden="true"> *</span>}
          <InfoTooltip
            id={rateTooltipId}
            title={t("createStream.step2.rateTooltipTitle")}
            ariaLabel={t("createStream.step2.rateTooltipAria")}
            content={
              <>
                <p>{t("createStream.step2.rateTooltipBody1")}</p>
                <p style={{ marginTop: '8px', fontWeight: 500 }}>
                  {t("createStream.step2.rateTooltipBody2")}
                </p>
              </>
            }
          />
        </label>
        <div
          className={`input-container ${accrualRateError ? 'input-container--error' : accrualRateSuccess ? 'input-container--success' : ''}`.trim()}
        >
          <InputWithUnit
            id={accrualRateId}
            unit="USDC / day"
            type="text"
            inputMode="decimal"
            value={accrualRate}
            onChange={(e) => onAccrualRateChange(e.target.value)}
            onBlur={onAccrualRateBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                document.getElementById(durationId)?.focus();
              }
            }}
            placeholder="0.00"
            hasError={Boolean(accrualRateError)}
            aria-required="true"
            aria-describedby={
              accrualRateError ? `${accrualRateId}-error` : `${accrualRateId}-hint`
            }
            keyboardHint="Enter ↵"
          />
        </div>
        {accrualRateError && (
          <span
            id={`${accrualRateId}-error`}
            className="validation-message validation-message--error"
            role="alert"
          >
            <svg
              aria-hidden="true"
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{ flexShrink: 0 }}
            >
              <circle cx="6" cy="6" r="5.5" stroke="currentColor" />
              <path d="M6 3.5V6.5" stroke="currentColor" strokeLinecap="round" />
              <circle cx="6" cy="8.5" r="0.5" fill="currentColor" />
            </svg>
            {accrualRateError}
          </span>
        )}
        {!accrualRateError && (
          <span
            id={`${accrualRateId}-hint`}
            className="validation-message validation-message--hint"
            role="status"
          >
            {t("createStream.step2.rateHint")}
          </span>
        )}
      </div>

      {/* Stream Duration */}
      <div className="form-group">
        <label htmlFor={durationId} className="form-label">
          {t("createStream.step2.durationLabel")}
          {<span className="required" aria-hidden="true"> *</span>}
          <InfoTooltip
            id={durationTooltipId}
            title={t("createStream.step2.durationTooltipTitle")}
            ariaLabel={t("createStream.step2.durationTooltipAria")}
            content={
              <>
                <p>{t("createStream.step2.durationTooltipBody1")}</p>
                <p style={{ marginTop: '8px' }}>
                  {t("createStream.step2.durationTooltipBody2")}
                </p>
              </>
            }
          />
        </label>
        <div
          className={`input-container ${durationError ? 'input-container--error' : durationSuccess ? 'input-container--success' : ''}`.trim()}
        >
          <InputWithUnit
            id={durationId}
            unit="days"
            type="text"
            inputMode="decimal"
            value={duration}
            onChange={(e) => onDurationChange(e.target.value)}
            onBlur={onDurationBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onDurationEnter?.();
              }
            }}
            placeholder="1"
            hasError={Boolean(durationError)}
            aria-required="true"
            aria-describedby={
              durationError ? `${durationId}-error` : `${durationId}-hint`
            }
            keyboardHint="Enter ↵"
          />
        </div>
        {durationError && (
          <span
            id={`${durationId}-error`}
            className="validation-message validation-message--error"
            role="alert"
          >
            <svg
              aria-hidden="true"
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{ flexShrink: 0 }}
            >
              <circle cx="6" cy="6" r="5.5" stroke="currentColor" />
              <path d="M6 3.5V6.5" stroke="currentColor" strokeLinecap="round" />
              <circle cx="6" cy="8.5" r="0.5" fill="currentColor" />
            </svg>
            {durationError}
          </span>
        )}
        {!durationError && (
          <span
            id={`${durationId}-hint`}
            className="validation-message validation-message--hint"
            role="status"
          >
            {t("createStream.step2.durationHint")}
          </span>
        )}
      </div>

      {/* Start Time */}
      <div className="form-group">
        <label className="form-label">{t("createStream.step2.startTimeLabel")}</label>
        <div className="segmented-control">
          <button
            type="button"
            className={`segment-btn ${startTimeOption === 'now' ? 'active' : ''}`}
            onClick={() => onStartTimeOptionChange('now')}
          >
            {t("createStream.step2.startNowBtn")}
          </button>
          <button
            type="button"
            className={`segment-btn ${startTimeOption === 'custom' ? 'active' : ''}`}
            onClick={() => onStartTimeOptionChange('custom')}
          >
            {t("createStream.step2.customDateBtn")}
          </button>
        </div>
        {startTimeOption === 'custom' && (
          <div style={{ marginTop: '0.75rem' }}>
            <InputField
              id={customStartDateId}
              label={t("createStream.step2.customStartDateLabel")}
              required
              error={customStartDateError}
              helperText={t("createStream.step2.customStartDateHelper")}
              success={customStartDateSuccess}
            >
              <input
                type="datetime-local"
                className="input-field"
                value={customStartDate}
                onChange={(e) => onCustomStartDateChange(e.target.value)}
                onBlur={onCustomStartDateBlur}
              />
            </InputField>
          </div>
        )}
      </div>

      {/* Cliff Period */}
      <div className="form-group">
        <label className="form-label">
          {t("createStream.step2.cliffPeriodLabel")}{' '}
          <span style={{ color: 'var(--muted)', fontWeight: 'normal' }}>
            {t("createStream.step2.optionalLabel")}
          </span>
          <InfoTooltip
            id={cliffTooltipId}
            title={t("createStream.step2.cliffTooltipTitle")}
            ariaLabel={t("createStream.step2.cliffTooltipAria")}
            content={
              <>
                <p>{t("createStream.step2.cliffTooltipBody1")}</p>
                <ul style={{ marginTop: '4px', marginLeft: '16px', listStyle: 'disc' }}>
                  <li>{t("createStream.step2.cliffTooltipList1")}</li>
                  <li>{t("createStream.step2.cliffTooltipList2")}</li>
                  <li>{t("createStream.step2.cliffTooltipList3")}</li>
                </ul>
                <p style={{ marginTop: '8px' }}>
                  {t("createStream.step2.cliffTooltipBody2")}
                </p>
                <p style={{ marginTop: '8px' }}>
                  {t("createStream.step2.cliffTooltipBody3")}
                </p>
              </>
            }
          />
        </label>
        <div
          className="toggle-container"
          onClick={() => onCliffEnabledChange(!cliffEnabled)}
          role="switch"
          aria-checked={cliffEnabled}
          aria-label={t("createStream.step2.enableCliffLabel")}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onCliffEnabledChange(!cliffEnabled);
            }
          }}
        >
          <div className={`toggle-switch ${cliffEnabled ? 'on' : ''}`}>
            <div className="toggle-knob" />
          </div>
          <span>{t("createStream.step2.enableCliffLabel")}</span>
        </div>
        <span className="validation-message validation-message--hint">
          {t("createStream.step2.cliffHint")}
        </span>
        {cliffEnabled && (
          <div style={{ marginTop: '0.75rem' }}>
            <InputField
              id={cliffDateId}
              label={t("createStream.step2.cliffDateLabel")}
              required
              error={cliffDateError}
              helperText={t("createStream.step2.cliffDateHelper")}
              success={cliffDateSuccess}
            >
              <input
                type="datetime-local"
                className="input-field"
                value={cliffDate}
                onChange={(e) => onCliffDateChange(e.target.value)}
                onBlur={onCliffDateBlur}
              />
            </InputField>
          </div>
        )}
      </div>

      {/* Deposit Summary */}
      <div className="deposit-summary">
        <div className="deposit-box">
          <div className="deposit-label">{t("createStream.step2.requiredDepositLabel")}</div>
          <div
            className={`deposit-value ${parseFloat(requiredDeposit) > userDeposit ? 'required' : ''}`}
          >
            {requiredDeposit} USDC
          </div>
        </div>
        <div className="deposit-box">
          <div className="deposit-label">{t("createStream.step2.yourDepositLabel")}</div>
          <div className="deposit-value">{userDeposit.toFixed(2)} USDC</div>
        </div>
      </div>
    </>
  );
}
