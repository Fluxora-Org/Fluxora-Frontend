import { useState } from 'react';
import { evaluateContrast, THEME_BACKGROUNDS } from '../utils/contrastUtils';

// ─────────────────────────────────────────────────────────────────────────────
// Swatch palette — single source of truth (re-exported for consumers that
// previously imported it from CreateStreamModal).
// ─────────────────────────────────────────────────────────────────────────────
export const LABEL_COLOR_SWATCHES = [
  { hex: '#3b82f6', label: 'Blue' },
  { hex: '#00a884', label: 'Teal' },
  { hex: '#8b5cf6', label: 'Purple' },
  { hex: '#ec4899', label: 'Pink' },
  { hex: '#059669', label: 'Emerald' },
  { hex: '#dc2626', label: 'Red' },
  { hex: '#fef08a', label: 'Light Yellow' },
  { hex: '#94a3b8', label: 'Muted Slate' },
  { hex: '#ffffff', label: 'White' },
  { hex: '#0a0e17', label: 'Dark' },
];

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type ContrastState =
  | 'no-selection'
  | 'AA-pass'
  | 'AA-fail-blocked'
  | 'AA-fail-overridden';

export interface LabelColorPickerProps {
  /** The currently selected hex string (empty string = no selection). */
  value: string;
  /** Called whenever the selected color changes. */
  onChange: (hex: string) => void;
  /**
   * Unique id suffix used to namespace the `htmlFor`/`id` pairs when two
   * instances coexist on the same page (wizard vs. advanced form).
   * Defaults to "default".
   */
  instanceId?: string;
  /**
   * Optional callback so the parent can react to the contrast gate state
   * (e.g. to block form submission).
   */
  onContrastStateChange?: (state: ContrastState) => void;
  /** Called when the user clears an error from the parent form. */
  onClearError?: () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export function LabelColorPicker({
  value,
  onChange,
  instanceId = 'default',
  onContrastStateChange,
  onClearError,
}: LabelColorPickerProps) {
  // Internal UI state — none of these need to be in the parent.
  const [customHexInput, setCustomHexInput] = useState<string>(value);
  const [overrideContrast, setOverrideContrast] = useState<boolean>(false);
  const [targetTheme, setTargetTheme] = useState<'light' | 'dark'>('light');
  const [focusedSwatchIndex, setFocusedSwatchIndex] = useState<number>(0);

  // Derived contrast state.
  const contrastEval = value
    ? evaluateContrast(value, THEME_BACKGROUNDS[targetTheme])
    : null;
  const contrastState: ContrastState = !value
    ? 'no-selection'
    : overrideContrast
    ? contrastEval?.passesAA
      ? 'AA-pass'
      : 'AA-fail-overridden'
    : contrastEval?.passesAA
    ? 'AA-pass'
    : 'AA-fail-blocked';

  // Notify parent of contrast state on every render (stable identity via
  // useEffect is not needed here — the parent uses it only during validation).
  onContrastStateChange?.(contrastState);

  // ── Helpers ───────────────────────────────────────────────────────────────

  function selectSwatch(hex: string, idx: number) {
    onChange(hex);
    setCustomHexInput(hex);
    setFocusedSwatchIndex(idx);
    setOverrideContrast(false);
    onClearError?.();
  }

  function clearSelection() {
    onChange('');
    setCustomHexInput('');
    setOverrideContrast(false);
    onClearError?.();
  }

  function handleSwatchKeyDown(e: React.KeyboardEvent, idx: number) {
    const len = LABEL_COLOR_SWATCHES.length;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextIdx = (idx + 1) % len;
      selectSwatch(LABEL_COLOR_SWATCHES[nextIdx].hex, nextIdx);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevIdx = (idx - 1 + len) % len;
      selectSwatch(LABEL_COLOR_SWATCHES[prevIdx].hex, prevIdx);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectSwatch(LABEL_COLOR_SWATCHES[idx].hex, idx);
    }
  }

  function handleCustomHexChange(val: string) {
    setCustomHexInput(val);
    onClearError?.();
    if (/^#?[0-9A-Fa-f]{6}$/.test(val)) {
      const formatted = val.startsWith('#') ? val : `#${val}`;
      onChange(formatted);
      setOverrideContrast(false);
    }
  }

  // ── IDs ───────────────────────────────────────────────────────────────────
  const headingId = `label-color-heading-${instanceId}`;
  const customHexId = `custom-label-hex-${instanceId}`;
  const contrastStatusId = `label-color-contrast-status-${instanceId}`;
  const overrideCheckboxId = `override-contrast-checkbox-${instanceId}`;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="label-color-section" role="region" aria-labelledby={headingId}>
      {/* Header: title + theme toggle */}
      <div className="label-color-header">
        <label id={headingId} className="label-color-title">
          Stream Label Color{' '}
          <span style={{ color: 'var(--muted)', fontWeight: 'normal' }}>(Optional)</span>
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

      {/* Swatch grid */}
      <div className="swatch-grid" role="radiogroup" aria-label="Stream label color swatches">
        {LABEL_COLOR_SWATCHES.map((swatch, idx) => {
          const isSelected = value.toLowerCase() === swatch.hex.toLowerCase();
          const isFocused = focusedSwatchIndex === idx;
          const isLightSwatch = ['#ffffff', '#fef08a', '#94a3b8'].includes(
            swatch.hex.toLowerCase(),
          );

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
              onClick={() => selectSwatch(swatch.hex, idx)}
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

        {value && (
          <button
            type="button"
            className="swatch-clear-btn"
            onClick={clearSelection}
            aria-label="Clear label color selection"
          >
            Clear
          </button>
        )}
      </div>

      {/* Custom hex input */}
      <div className="swatch-custom-input-row">
        <label htmlFor={customHexId} style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
          Custom Hex:
        </label>
        <input
          id={customHexId}
          type="text"
          className="swatch-custom-input"
          placeholder="#3B82F6"
          maxLength={7}
          value={customHexInput}
          onChange={(e) => handleCustomHexChange(e.target.value)}
        />
      </div>

      {/* Live contrast badge */}
      <div
        className="contrast-badge-container"
        aria-live="polite"
        aria-atomic="true"
        id={contrastStatusId}
      >
        {contrastState === 'no-selection' && (
          <span className="contrast-badge contrast-badge--none">No color selected</span>
        )}
        {contrastState === 'AA-pass' && (
          <span className="contrast-badge contrast-badge--pass">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            {contrastEval?.formattedRatio} — Pass AA
          </span>
        )}
        {contrastState === 'AA-fail-blocked' && (
          <span className="contrast-badge contrast-badge--fail">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            {contrastEval?.formattedRatio} — Fail AA
          </span>
        )}
        {contrastState === 'AA-fail-overridden' && (
          <span className="contrast-badge contrast-badge--overridden">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            {contrastEval?.formattedRatio} — Fail AA (Overridden)
          </span>
        )}
      </div>

      {/* Warning box + override checkbox */}
      {(contrastState === 'AA-fail-blocked' || contrastState === 'AA-fail-overridden') && (
        <div
          className="contrast-warning-box"
          role={contrastState === 'AA-fail-blocked' ? 'alert' : 'region'}
          aria-live={contrastState === 'AA-fail-blocked' ? 'assertive' : 'polite'}
        >
          <div className="contrast-warning-text">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <span>
              Low contrast label color ({contrastEval?.formattedRatio}). May be unreadable against
              the surface.
            </span>
          </div>
          <div className="contrast-override-row">
            <input
              type="checkbox"
              id={overrideCheckboxId}
              className="contrast-override-checkbox"
              checked={overrideContrast}
              onChange={(e) => {
                setOverrideContrast(e.target.checked);
                onClearError?.();
              }}
            />
            <label htmlFor={overrideCheckboxId} className="contrast-override-label">
              Use low-contrast color anyway (not recommended)
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
