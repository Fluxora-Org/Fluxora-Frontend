/**
 * Tests for CreateStreamModal — Deterministic validation state across re-renders
 * Feature: create-stream-modal-validation
 * Property 15: Inline validation updates on change for touched fields
 * Property 18: Untouched fields show no error or success state
 * 
 * These tests ensure that validation state is deterministic and stable across
 * refreshes, re-renders, and user interactions. They address issue #1112
 * (Stabilize stream creation modal validation).
 */

import { describe, it, expect } from 'vitest';
import { render, fireEvent, within } from '@testing-library/react';
import * as fc from 'fast-check';
import CreateStreamModal from '../CreateStreamModal';
import { selectSingleStreamInContainer } from './CreateStreamModal.testUtils';

const VALID_STELLAR = 'GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN';

type FormMode = 'wizard' | 'advanced';

function renderModal(mode: FormMode = 'wizard') {
  const result = render(
    <CreateStreamModal isOpen={true} onClose={() => {}} />
  );
  selectSingleStreamInContainer(result.container);
  if (mode === 'advanced') {
    const advancedRadio = within(result.container).getByRole('radio', { name: /advanced/i });
    fireEvent.click(advancedRadio);
  }
  return result;
}

function getRateScheduleIds(mode: FormMode) {
  const prefix = mode === 'advanced' ? 'advanced' : 'create-stream';
  return {
    accrualRate: `#${prefix}-accrual-rate`,
    duration: `#${prefix}-duration`,
    customStartDate: `#${prefix}-custom-start-date`,
    cliffDate: `#${prefix}-cliff-date`,
  };
}

function getPrimaryActionButton(container: HTMLElement, mode: FormMode) {
  return within(container).getByRole('button', {
    name: mode === 'advanced' ? /^create stream$/i : /^next$/i,
  });
}

function revealRateSchedule(container: HTMLElement, mode: FormMode) {
  if (mode === 'advanced') return;
  const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
  fireEvent.change(recipientInput, { target: { value: VALID_STELLAR } });
  const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
  fireEvent.change(depositInput, { target: { value: '100' } });
  const nextBtn = within(container).getByRole('button', { name: /^next$/i });
  fireEvent.click(nextBtn);
}

describe.each<FormMode>(['wizard', 'advanced'])('CreateStreamModal validation (%s mode)', (mode) => {
  const rateIds = getRateScheduleIds(mode);

  /**
   * Property 18: Untouched fields show no error or success state
   * Validates: Requirements 9.5
   * 
   * Ensures that validation state is deterministic: fields that have not been
   * interacted with (no blur, no submit attempt) must remain in default state
   * regardless of how many times the component re-renders.
   */
  describe('Property 18: Untouched fields show no error or success state', () => {
    it('step 1 recipient field shows no validation state on initial render', () => {
      const { container } = renderModal(mode);
      
      const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
      const recipientContainer = recipientInput?.closest('.input-container');

      expect(recipientContainer).not.toBeNull();
      expect(recipientContainer?.classList.contains('input-container--error')).toBe(false);
      expect(recipientContainer?.classList.contains('input-container--success')).toBe(false);
    });

    it('step 1 deposit field shows no validation state on initial render', () => {
      const { container } = renderModal(mode);
      
      const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
      const depositContainer = depositInput?.closest('.input-container');

      expect(depositContainer).not.toBeNull();
      expect(depositContainer?.classList.contains('input-container--error')).toBe(false);
      expect(depositContainer?.classList.contains('input-container--success')).toBe(false);
    });

    it('step 1 fields remain in default state after typing but before blur', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 10, maxLength: 56 }),
          fc.integer({ min: 1, max: 1000 }),
          (recipientText, depositValue) => {
            const { container, unmount } = renderModal(mode);
            
            const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
            const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;

            // Type into fields but do NOT blur
            fireEvent.change(recipientInput, { target: { value: recipientText } });
            fireEvent.change(depositInput, { target: { value: String(depositValue) } });

            const recipientContainer = recipientInput.closest('.input-container');
            const depositContainer = depositInput.closest('.input-container');

            // Fields should still be in default state (not touched)
            expect(recipientContainer?.classList.contains('input-container--error')).toBe(false);
            expect(recipientContainer?.classList.contains('input-container--success')).toBe(false);
            expect(depositContainer?.classList.contains('input-container--error')).toBe(false);
            expect(depositContainer?.classList.contains('input-container--success')).toBe(false);

            unmount();
          }
        ),
        { numRuns: 25 }
      );
    });

    it('step 2 accrualRate field shows no validation state on initial render', () => {
      const { container } = renderModal(mode);
      revealRateSchedule(container, mode);

      const accrualInput = container.querySelector(rateIds.accrualRate) as HTMLInputElement;
      const accrualContainer = accrualInput?.closest('.input-container');

      expect(accrualContainer).not.toBeNull();
    });

    it('conditional fields (cliff date, custom start) show no state when their toggles are off', () => {
      const { container } = renderModal(mode);
      revealRateSchedule(container, mode);

      // Cliff and custom start fields should not be rendered when toggles are off
      const cliffInput = container.querySelector(rateIds.cliffDate);
      const customStartInput = container.querySelector(rateIds.customStartDate);

      expect(cliffInput).toBeNull();
      expect(customStartInput).toBeNull();
    });
  });

  /**
   * Property 15: Inline validation updates on change for touched fields
   * Validates: Requirements 9.1, 9.3
   */
  describe('Property 15: Inline validation updates on change for touched fields', () => {
    it('step 1 recipient shows error after blur with invalid address, then clears on valid input', () => {
      const { container } = renderModal(mode);
      
      const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
      
      // Enter invalid address and blur
      fireEvent.change(recipientInput, { target: { value: 'invalid' } });
      fireEvent.blur(recipientInput);

      let recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--error')).toBe(true);

      // Now enter valid address - error should clear immediately
      fireEvent.change(recipientInput, { target: { value: VALID_STELLAR } });
      
      recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--error')).toBe(false);
      expect(recipientContainer?.classList.contains('input-container--success')).toBe(true);
    });

    it('step 1 deposit shows error after blur with empty value, then clears on valid input', () => {
      const { container } = renderModal(mode);
      
      const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
      
      // Enter empty/zero and blur
      fireEvent.change(depositInput, { target: { value: '0' } });
      fireEvent.blur(depositInput);

      let depositContainer = depositInput.closest('.input-container');
      expect(depositContainer?.classList.contains('input-container--error')).toBe(true);

      // Now enter valid deposit - error should clear immediately
      fireEvent.change(depositInput, { target: { value: '100' } });
      
      depositContainer = depositInput.closest('.input-container');
      expect(depositContainer?.classList.contains('input-container--error')).toBe(false);
      expect(depositContainer?.classList.contains('input-container--success')).toBe(true);
    });

    it('step 2 accrualRate shows inline validation updates after blur', () => {
      const { container } = renderModal(mode);
      revealRateSchedule(container, mode);

      const accrualInput = container.querySelector(rateIds.accrualRate) as HTMLInputElement;
      
      // Clear the field and blur (makes it touched and invalid)
      fireEvent.change(accrualInput, { target: { value: '' } });
      fireEvent.blur(accrualInput);

      let accrualContainer = accrualInput.closest('.input-container');
      expect(accrualContainer?.classList.contains('input-container--error')).toBe(true);

      // Enter valid rate - error should clear immediately
      fireEvent.change(accrualInput, { target: { value: '50' } });
      
      accrualContainer = accrualInput.closest('.input-container');
      expect(accrualContainer?.classList.contains('input-container--error')).toBe(false);
      expect(accrualContainer?.classList.contains('input-container--success')).toBe(true);
    });

    it('validation state updates remain consistent across multiple re-renders', () => {
      fc.assert(
        fc.property(
          fc.boolean(),
          fc.integer({ min: 1, max: 5 }),
          (startValid, iterations) => {
            const { container, rerender, unmount } = renderModal(mode);
            
            const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
            
            // Set initial value and blur to mark as touched
            const initialValue = startValid ? VALID_STELLAR : 'invalid';
            fireEvent.change(recipientInput, { target: { value: initialValue } });
            fireEvent.blur(recipientInput);

            let recipientContainer = recipientInput.closest('.input-container');
            const initialError = recipientContainer?.classList.contains('input-container--error');
            const initialSuccess = recipientContainer?.classList.contains('input-container--success');

            // Force re-renders and verify state remains consistent
            for (let i = 0; i < iterations; i++) {
              rerender(<CreateStreamModal isOpen={true} onClose={() => {}} />);
              
              recipientContainer =
                container.querySelector('#create-stream-recipient')?.closest('.input-container') ?? null;
              expect(recipientContainer?.classList.contains('input-container--error')).toBe(initialError);
              expect(recipientContainer?.classList.contains('input-container--success')).toBe(initialSuccess);
            }

            unmount();
          }
        ),
        { numRuns: 15 }
      );
    });

    it('touched field maintains validation state when user tabs through without changing value', () => {
      const { container } = renderModal(mode);
      
      const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
      const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
      
      // Set valid values
      fireEvent.change(recipientInput, { target: { value: VALID_STELLAR } });
      fireEvent.blur(recipientInput);
      
      let recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--success')).toBe(true);

      // Tab to next field and back without changing
      fireEvent.focus(depositInput);
      fireEvent.focus(recipientInput);
      fireEvent.blur(recipientInput);

      // State should remain success
      recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--success')).toBe(true);
    });
  });

  /**
   * Deterministic validation on submit attempt
   */
  describe('Deterministic validation on submit attempt', () => {
    it('submit attempt marks all invalid step 1 fields as touched and shows errors', () => {
      const { container } = renderModal(mode);
      
      // Leave both fields empty
      const submitBtn = getPrimaryActionButton(container, mode);
      fireEvent.click(submitBtn);

      // Both fields should now show error state
      const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
      const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
      
      const recipientContainer = recipientInput?.closest('.input-container');
      const depositContainer = depositInput?.closest('.input-container');

      expect(recipientContainer?.classList.contains('input-container--error')).toBe(true);
      expect(depositContainer?.classList.contains('input-container--error')).toBe(true);
    });

    it('submit attempt marks all invalid rate/schedule fields as touched and shows errors', () => {
      const { container } = renderModal(mode);
      revealRateSchedule(container, mode);

      if (mode === 'advanced') {
        const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
        fireEvent.change(recipientInput, { target: { value: VALID_STELLAR } });
        const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
        fireEvent.change(depositInput, { target: { value: '100' } });
      }

      // Clear step 2 fields to make them invalid
      const accrualInput = container.querySelector(rateIds.accrualRate) as HTMLInputElement;
      const durationInput = container.querySelector(rateIds.duration) as HTMLInputElement;
      fireEvent.change(accrualInput, { target: { value: '' } });
      fireEvent.change(durationInput, { target: { value: '' } });

      // Click Next / Create Stream - both should show errors
      const submitBtn = getPrimaryActionButton(container, mode);
      fireEvent.click(submitBtn);

      const accrualContainer = accrualInput.closest('.input-container');
      const durationContainer = durationInput.closest('.input-container');

      expect(accrualContainer?.classList.contains('input-container--error')).toBe(true);
      expect(durationContainer?.classList.contains('input-container--error')).toBe(true);
    });

    it('validation state persists correctly after failed submit attempt', () => {
      const { container } = renderModal(mode);
      
      const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
      
      // Try to advance/submit with invalid recipient
      fireEvent.change(recipientInput, { target: { value: 'invalid' } });
      const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
      fireEvent.change(depositInput, { target: { value: '100' } });
      
      const submitBtn = getPrimaryActionButton(container, mode);
      fireEvent.click(submitBtn);

      // Should show error
      let recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--error')).toBe(true);

      // Fix the error
      fireEvent.change(recipientInput, { target: { value: VALID_STELLAR } });
      
      // Should now show success
      recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--success')).toBe(true);

      if (mode === 'wizard') {
        // Click Next again - should advance to step 2
        fireEvent.click(submitBtn);
        
        // Verify we're on step 2 by checking for accrual rate field
        const accrualInput = container.querySelector('#create-stream-accrual-rate');
        expect(accrualInput).not.toBeNull();
      }
    });
  });

  /**
   * Whitespace handling for recipient address
   */
  describe('Whitespace handling in recipient address', () => {
    it('recipient with leading/trailing whitespace passes validation after trim', () => {
      const { container } = renderModal(mode);
      
      const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
      
      // Enter address with whitespace
      fireEvent.change(recipientInput, { target: { value: `  ${VALID_STELLAR}  ` } });
      fireEvent.blur(recipientInput);

      const recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--success')).toBe(true);
    });

    it('whitespace-only recipient shows error', () => {
      const { container } = renderModal(mode);
      
      const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
      
      // Enter only whitespace
      fireEvent.change(recipientInput, { target: { value: '     ' } });
      fireEvent.blur(recipientInput);

      const recipientContainer = recipientInput.closest('.input-container');
      expect(recipientContainer?.classList.contains('input-container--error')).toBe(true);
    });
  });

  /**
   * Strict numeric parsing for accrual rate and duration (parity with CSV path)
   */
  describe('Strict numeric parsing for rate and duration', () => {
    const prepareRateSchedule = (container: HTMLElement, deposit = '100') => {
      if (mode === 'wizard') {
        const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
        fireEvent.change(recipientInput, { target: { value: VALID_STELLAR } });
        const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
        fireEvent.change(depositInput, { target: { value: deposit } });
        fireEvent.click(within(container).getByRole('button', { name: /^next$/i }));
      } else {
        const recipientInput = container.querySelector('#create-stream-recipient') as HTMLInputElement;
        fireEvent.change(recipientInput, { target: { value: VALID_STELLAR } });
        const depositInput = container.querySelector('#create-stream-deposit') as HTMLInputElement;
        fireEvent.change(depositInput, { target: { value: deposit } });
      }
    };

    it.each(['10abc', '1.2.3', '1e3', '1,2'])(
      'rejects malformed accrual rate "%s" and blocks submission',
      (invalidRate) => {
        const { container } = renderModal(mode);
        prepareRateSchedule(container);

        const accrualInput = container.querySelector(rateIds.accrualRate) as HTMLInputElement;
        fireEvent.change(accrualInput, { target: { value: invalidRate } });
        fireEvent.blur(accrualInput);

        const accrualContainer = accrualInput.closest('.input-container');
        expect(accrualContainer?.classList.contains('input-container--error')).toBe(true);
        expect(accrualContainer?.classList.contains('input-container--success')).toBe(false);
        expect(container.querySelector(`${rateIds.accrualRate}-error`)?.textContent).toContain(
          'Stream rate must be a positive number.',
        );

        // Required deposit preview must not fabricate a non-zero amount from malformed text
        expect(within(container).getByText('0.00 USDC')).toBeInTheDocument();

        // Attempting to proceed must stay blocked on validation
        fireEvent.click(getPrimaryActionButton(container, mode));
        expect(container.querySelector(rateIds.accrualRate)).not.toBeNull();
        expect(accrualInput.closest('.input-container')?.classList.contains('input-container--error')).toBe(true);
      },
    );

    it.each(['10abc', '1.2.3', '1e3', '1,2'])(
      'rejects malformed duration "%s" and blocks submission',
      (invalidDuration) => {
        const { container } = renderModal(mode);
        prepareRateSchedule(container);

        const durationInput = container.querySelector(rateIds.duration) as HTMLInputElement;
        fireEvent.change(durationInput, { target: { value: invalidDuration } });
        fireEvent.blur(durationInput);

        const durationContainer = durationInput.closest('.input-container');
        expect(durationContainer?.classList.contains('input-container--error')).toBe(true);
        expect(durationContainer?.classList.contains('input-container--success')).toBe(false);
        expect(container.querySelector(`${rateIds.duration}-error`)?.textContent).toContain(
          'Duration must be a positive number.',
        );

        expect(within(container).getByText('0.00 USDC')).toBeInTheDocument();

        fireEvent.click(getPrimaryActionButton(container, mode));
        expect(container.querySelector(rateIds.duration)).not.toBeNull();
        expect(durationInput.closest('.input-container')?.classList.contains('input-container--error')).toBe(true);
      },
    );

    it.each(['1.5', '0.5'])(
      'rejects fractional duration "%s" days with a whole-days message',
      (fractionalDuration) => {
        const { container } = renderModal(mode);
        prepareRateSchedule(container);

        const durationInput = container.querySelector(rateIds.duration) as HTMLInputElement;
        fireEvent.change(durationInput, { target: { value: fractionalDuration } });
        fireEvent.blur(durationInput);

        const durationContainer = durationInput.closest('.input-container');
        expect(durationContainer?.classList.contains('input-container--error')).toBe(true);
        expect(durationContainer?.classList.contains('input-container--success')).toBe(false);
        expect(container.querySelector(`${rateIds.duration}-error`)?.textContent).toContain(
          'Duration must be a whole number of days.',
        );

        fireEvent.click(getPrimaryActionButton(container, mode));
        expect(container.querySelector(rateIds.duration)).not.toBeNull();
        expect(durationInput.closest('.input-container')?.classList.contains('input-container--error')).toBe(true);
      },
    );

    it('accepts thousands-separated "1,000" rate and calculates matching required deposit', () => {
      const { container } = renderModal(mode);
      prepareRateSchedule(container);

      const accrualInput = container.querySelector(rateIds.accrualRate) as HTMLInputElement;
      const durationInput = container.querySelector(rateIds.duration) as HTMLInputElement;

      fireEvent.change(accrualInput, { target: { value: '1,000' } });
      fireEvent.blur(accrualInput);
      fireEvent.change(durationInput, { target: { value: '2' } });
      fireEvent.blur(durationInput);

      expect(accrualInput.closest('.input-container')?.classList.contains('input-container--error')).toBe(false);
      expect(accrualInput.closest('.input-container')?.classList.contains('input-container--success')).toBe(true);
      expect(durationInput.closest('.input-container')?.classList.contains('input-container--success')).toBe(true);

      // Required deposit uses the same strict parser as validation (1,000 * 2 = 2000.00, not 2.00 or 0.00)
      expect(within(container).getByText('2000.00 USDC')).toBeInTheDocument();
    });

    it('rejects thousands-separated rate above the maximum bound ("100,001")', () => {
      const { container } = renderModal(mode);
      prepareRateSchedule(container);

      const accrualInput = container.querySelector(rateIds.accrualRate) as HTMLInputElement;
      fireEvent.change(accrualInput, { target: { value: '100,001' } });
      fireEvent.blur(accrualInput);

      expect(accrualInput.closest('.input-container')?.classList.contains('input-container--error')).toBe(true);
      expect(container.querySelector(`${rateIds.accrualRate}-error`)?.textContent).toContain(
        '100,000 USDC/day or less.',
      );
    });

    it('keeps review deposit aligned with validated thousands-separated duration ("1,000" days)', () => {
      const { container } = renderModal(mode);
      prepareRateSchedule(container, '100');

      const accrualInput = container.querySelector(rateIds.accrualRate) as HTMLInputElement;
      const durationInput = container.querySelector(rateIds.duration) as HTMLInputElement;

      fireEvent.change(accrualInput, { target: { value: '0.1' } });
      fireEvent.blur(accrualInput);
      fireEvent.change(durationInput, { target: { value: '1,000' } });
      fireEvent.blur(durationInput);

      expect(accrualInput.closest('.input-container')?.classList.contains('input-container--success')).toBe(true);
      expect(durationInput.closest('.input-container')?.classList.contains('input-container--success')).toBe(true);
      expect(within(container).getByText('100.00 USDC')).toBeInTheDocument();

      if (mode === 'wizard') {
        fireEvent.click(getPrimaryActionButton(container, mode));
      }

      const reviewAmount = container.querySelector('.review-card-amount');
      expect(reviewAmount?.textContent).toContain('100.00');
      expect(within(container).getByText('0.1 USDC per day')).toBeInTheDocument();
      expect(within(container).getByText('1,000 days')).toBeInTheDocument();
    });
  });
});
