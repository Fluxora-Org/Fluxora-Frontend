import type { ReactNode, RefObject } from 'react';
import { InputField } from '../InputField';
import RecipientAddressPicker from '../RecipientAddressPicker';
import { useI18n } from '../../i18n';

export interface RecipientAmountSectionProps {
  recipient: string;
  depositAmount: string;
  errors: {
    recipient?: string;
    depositAmount?: string;
  };
  touched: {
    recipient?: boolean;
    depositAmount?: boolean;
  };
  recipientInputRef?: RefObject<HTMLInputElement>;
  onRecipientChange: (value: string) => void;
  onRecipientBlur: () => void;
  onDepositAmountChange: (value: string) => void;
  onDepositAmountBlur: () => void;
  onDepositEnter?: () => void;
  children?: ReactNode;
}

export function RecipientAmountSection({
  recipient,
  depositAmount,
  errors,
  touched,
  recipientInputRef,
  onRecipientChange,
  onRecipientBlur,
  onDepositAmountChange,
  onDepositAmountBlur,
  onDepositEnter,
  children,
}: RecipientAmountSectionProps) {
  const { t } = useI18n();

  const recipientError = touched.recipient ? errors.recipient : undefined;
  const recipientSuccess = Boolean(
    touched.recipient && !recipientError && recipient.trim().length > 0,
  );

  const depositError = touched.depositAmount ? errors.depositAmount : undefined;
  const depositSuccess = Boolean(
    touched.depositAmount && !depositError && depositAmount.trim().length > 0,
  );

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
          onRecipientChange={onRecipientChange}
          ref={recipientInputRef}
          onBlur={onRecipientBlur}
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
          onChange={(e) => onDepositAmountChange(e.target.value)}
          onBlur={onDepositAmountBlur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onDepositEnter?.();
            }
          }}
          placeholder={t("createStream.step1.depositPlaceholder")}
        />
      </InputField>

      {children}
    </>
  );
}
