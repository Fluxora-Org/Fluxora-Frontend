import { render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LabelColorPicker, LABEL_COLOR_SWATCHES } from '../LabelColorPicker';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function renderPicker(value = '', onChange = vi.fn(), extras: Partial<Parameters<typeof LabelColorPicker>[0]> = {}) {
  return render(
    <LabelColorPicker value={value} onChange={onChange} {...extras} />,
  );
}

function getSwatchGrid() {
  return screen.getByRole('radiogroup', { name: /stream label color swatches/i });
}

function getSwatches() {
  return within(getSwatchGrid()).getAllByRole('radio');
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('LabelColorPicker', () => {
  // ── Initial state ──────────────────────────────────────────────────────────

  it('renders "No color selected" badge when value is empty', () => {
    renderPicker('');
    expect(screen.getByText('No color selected')).toBeInTheDocument();
  });

  it('renders all swatches', () => {
    renderPicker();
    expect(getSwatches()).toHaveLength(LABEL_COLOR_SWATCHES.length);
  });

  it('marks the matching swatch as checked when value is pre-set', () => {
    renderPicker('#3b82f6');
    const blueSwatch = screen.getByRole('radio', { name: /Blue \(#3b82f6\)/i });
    expect(blueSwatch).toHaveAttribute('aria-checked', 'true');
  });

  // ── Swatch click ───────────────────────────────────────────────────────────

  it('calls onChange with the swatch hex on click', () => {
    const onChange = vi.fn();
    renderPicker('', onChange);
    fireEvent.click(screen.getByRole('radio', { name: /Blue \(#3b82f6\)/i }));
    expect(onChange).toHaveBeenCalledWith('#3b82f6');
  });

  it('shows a Clear button when a color is selected and calls onChange("") on click', () => {
    const onChange = vi.fn();
    renderPicker('#3b82f6', onChange);
    const clearBtn = screen.getByRole('button', { name: /clear label color selection/i });
    fireEvent.click(clearBtn);
    expect(onChange).toHaveBeenCalledWith('');
  });

  // ── Keyboard navigation ────────────────────────────────────────────────────

  it('ArrowRight selects the next swatch and calls onChange', () => {
    const onChange = vi.fn();
    renderPicker('#3b82f6', onChange);
    const swatches = getSwatches();
    fireEvent.keyDown(swatches[0], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(LABEL_COLOR_SWATCHES[1].hex);
  });

  it('ArrowLeft wraps around to the last swatch from index 0', () => {
    const onChange = vi.fn();
    renderPicker('#3b82f6', onChange);
    const swatches = getSwatches();
    fireEvent.keyDown(swatches[0], { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith(
      LABEL_COLOR_SWATCHES[LABEL_COLOR_SWATCHES.length - 1].hex,
    );
  });

  it('ArrowRight wraps around from the last swatch to the first', () => {
    const onChange = vi.fn();
    const lastHex = LABEL_COLOR_SWATCHES[LABEL_COLOR_SWATCHES.length - 1].hex;
    renderPicker(lastHex, onChange);
    const swatches = getSwatches();
    fireEvent.keyDown(swatches[LABEL_COLOR_SWATCHES.length - 1], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(LABEL_COLOR_SWATCHES[0].hex);
  });

  it('Enter/Space selects the focused swatch', () => {
    const onChange = vi.fn();
    renderPicker('#3b82f6', onChange);
    const swatches = getSwatches();
    fireEvent.keyDown(swatches[0], { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(LABEL_COLOR_SWATCHES[0].hex);
    fireEvent.keyDown(swatches[0], { key: ' ' });
    expect(onChange).toHaveBeenCalledWith(LABEL_COLOR_SWATCHES[0].hex);
  });

  // ── Custom hex input ───────────────────────────────────────────────────────

  it('valid 6-digit hex without # prefix calls onChange with # prepended', () => {
    const onChange = vi.fn();
    renderPicker('', onChange);
    const input = screen.getByPlaceholderText('#3B82F6');
    fireEvent.change(input, { target: { value: 'dc2626' } });
    expect(onChange).toHaveBeenCalledWith('#dc2626');
  });

  it('valid 6-digit hex with # calls onChange with the same value', () => {
    const onChange = vi.fn();
    renderPicker('', onChange);
    const input = screen.getByPlaceholderText('#3B82F6');
    fireEvent.change(input, { target: { value: '#dc2626' } });
    expect(onChange).toHaveBeenCalledWith('#dc2626');
  });

  it('invalid / incomplete hex does not call onChange', () => {
    const onChange = vi.fn();
    renderPicker('', onChange);
    const input = screen.getByPlaceholderText('#3B82F6');
    fireEvent.change(input, { target: { value: '#ZZZ' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('5-character hex does not call onChange (too short)', () => {
    const onChange = vi.fn();
    renderPicker('', onChange);
    const input = screen.getByPlaceholderText('#3B82F6');
    fireEvent.change(input, { target: { value: '#3b82f' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  // ── Contrast states ────────────────────────────────────────────────────────

  it('shows "Pass AA" badge for a high-contrast color against light background', () => {
    // #dc2626 (red) has >4.5:1 against white
    renderPicker('#dc2626');
    expect(screen.getByText(/Pass AA/i)).toBeInTheDocument();
  });

  it('shows "Fail AA" badge for a low-contrast color against light background', () => {
    // #ffffff (white) against white fails
    renderPicker('#ffffff');
    expect(screen.getByText(/Fail AA/i)).toBeInTheDocument();
  });

  it('shows the warning alert and override checkbox when contrast fails', () => {
    renderPicker('#ffffff');
    expect(screen.getByRole('alert')).toHaveTextContent(/Low contrast label color/i);
    expect(screen.getByLabelText(/Use low-contrast color anyway/i)).toBeInTheDocument();
  });

  it('checking the override checkbox switches to "AA-fail-overridden" state', async () => {
    const user = userEvent.setup();
    renderPicker('#ffffff');
    const checkbox = screen.getByLabelText(/Use low-contrast color anyway/i);
    await user.click(checkbox);
    expect(screen.getByText(/Fail AA \(Overridden\)/i)).toBeInTheDocument();
  });

  it('no warning alert is shown in overridden state (role changes to region)', async () => {
    const user = userEvent.setup();
    renderPicker('#ffffff');
    await user.click(screen.getByLabelText(/Use low-contrast color anyway/i));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  // ── Theme toggle ───────────────────────────────────────────────────────────

  it('switching to Dark theme recomputes the contrast badge', async () => {
    const user = userEvent.setup();
    // #00a884 (teal) fails against white but passes against #0a0e17
    renderPicker('#00a884');
    expect(screen.getByText(/Fail AA/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Dark \(#0A0E17\)/i }));
    expect(screen.getByText(/Pass AA/i)).toBeInTheDocument();
  });

  // ── onContrastStateChange callback ────────────────────────────────────────

  it('reports "no-selection" to onContrastStateChange when value is empty', () => {
    const onContrastStateChange = vi.fn();
    renderPicker('', vi.fn(), { onContrastStateChange });
    expect(onContrastStateChange).toHaveBeenCalledWith('no-selection');
  });

  it('reports "AA-fail-blocked" to onContrastStateChange for low contrast color', () => {
    const onContrastStateChange = vi.fn();
    renderPicker('#ffffff', vi.fn(), { onContrastStateChange });
    expect(onContrastStateChange).toHaveBeenCalledWith('AA-fail-blocked');
  });

  // ── instanceId namespacing ────────────────────────────────────────────────

  it('uses instanceId to namespace element ids (no duplicate ids across two instances)', () => {
    const { container } = render(
      <>
        <LabelColorPicker value="" onChange={vi.fn()} instanceId="wizard" />
        <LabelColorPicker value="" onChange={vi.fn()} instanceId="advanced" />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
    const unique = new Set(ids);
    expect(ids.length).toBe(unique.size);
  });

  // ── onClearError callback ─────────────────────────────────────────────────

  it('calls onClearError when a swatch is clicked', () => {
    const onClearError = vi.fn();
    renderPicker('', vi.fn(), { onClearError });
    fireEvent.click(screen.getByRole('radio', { name: /Blue \(#3b82f6\)/i }));
    expect(onClearError).toHaveBeenCalled();
  });
});
