import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SHORTCUTS_DISABLED_KEY,
  useKeyboardShortcuts,
} from '../useKeyboardShortcuts';

function pressKey(
  key: string,
  init: KeyboardEventInit = {},
  target: EventTarget = document,
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

describe('useKeyboardShortcuts', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('does not fire shortcuts while composing an IME input', () => {
    const onTrigger = vi.fn();
    renderHook(() => useKeyboardShortcuts([{ key: 'a', onTrigger }]));

    const event = pressKey('a', { isComposing: true });

    expect(onTrigger).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it.each([
    ['Ctrl', { ctrlKey: true }],
    ['Meta', { metaKey: true }],
    ['Alt', { altKey: true }],
  ])('ignores %s shortcuts unless allowModifiers is enabled', (_name, modifier) => {
    const onTrigger = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts([
        { key: 'a', onTrigger },
        { key: 'b', onTrigger, allowModifiers: true },
      ]),
    );

    const blockedEvent = pressKey('a', modifier);
    const allowedEvent = pressKey('b', modifier);

    expect(onTrigger).toHaveBeenCalledTimes(1);
    expect(blockedEvent.defaultPrevented).toBe(false);
    expect(allowedEvent.defaultPrevented).toBe(true);
  });

  it('skips a definition when skipWhen returns true', () => {
    const onTrigger = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts([{ key: 'a', onTrigger, skipWhen: () => true }]),
    );

    const event = pressKey('a');

    expect(onTrigger).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('does not fire when the persisted user opt-out is enabled', () => {
    localStorage.setItem(SHORTCUTS_DISABLED_KEY, 'true');
    const onTrigger = vi.fn();
    const { result } = renderHook(() =>
      useKeyboardShortcuts([{ key: 'a', onTrigger }]),
    );

    const event = pressKey('a');

    expect(result.current.userDisabled).toBe(true);
    expect(result.current.shortcutsDisabled).toBe(true);
    expect(onTrigger).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('uses the explicit screen-reader state instead of the media query', () => {
    const onTrigger = vi.fn();
    const { result } = renderHook(() =>
      useKeyboardShortcuts([{ key: 'a', onTrigger }], {
        screenReaderActive: true,
      }),
    );

    const blockedEvent = pressKey('a');
    expect(result.current.screenReaderDetected).toBe(true);
    expect(onTrigger).not.toHaveBeenCalled();
    expect(blockedEvent.defaultPrevented).toBe(false);

    const forcedColorsQuery = {
      matches: true,
      media: '(forced-colors: active)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => forcedColorsQuery),
    });
    const overrideTrigger = vi.fn();
    const { result: overrideResult } = renderHook(() =>
      useKeyboardShortcuts([{ key: 'b', onTrigger: overrideTrigger }], {
        screenReaderActive: false,
      }),
    );

    const allowedEvent = pressKey('b');
    expect(overrideResult.current.screenReaderDetected).toBe(false);
    expect(overrideTrigger).toHaveBeenCalledOnce();
    expect(allowedEvent.defaultPrevented).toBe(true);
  });

  it('responds to forced-colors media query changes', () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const mediaQuery = {
      matches: false,
      media: '(forced-colors: active)',
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) =>
        listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) =>
        listeners.delete(listener),
    } as unknown as MediaQueryList;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => mediaQuery),
    });
    const onTrigger = vi.fn();
    const { result } = renderHook(() =>
      useKeyboardShortcuts([{ key: 'a', onTrigger }]),
    );

    act(() => {
      listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent));
    });
    const blockedEvent = pressKey('a');
    expect(result.current.shortcutsDisabled).toBe(true);
    expect(onTrigger).not.toHaveBeenCalled();
    expect(blockedEvent.defaultPrevented).toBe(false);

    act(() => {
      listeners.forEach((listener) => listener({ matches: false } as MediaQueryListEvent));
    });
    const allowedEvent = pressKey('a');
    expect(result.current.shortcutsDisabled).toBe(false);
    expect(onTrigger).toHaveBeenCalledOnce();
    expect(allowedEvent.defaultPrevented).toBe(true);
  });

  it('suppresses shortcuts in form fields and editable content targets', () => {
    const onTrigger = vi.fn();
    renderHook(() => useKeyboardShortcuts([{ key: 'a', onTrigger }]));
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const editableChild = document.createElement('span');
    editable.append(editableChild);
    document.body.append(input, textarea, select, editable);

    const inputEvent = pressKey('a', {}, input);
    const textareaEvent = pressKey('a', {}, textarea);
    const selectEvent = pressKey('a', {}, select);
    const editableEvent = pressKey('a', {}, editable);
    const editableChildEvent = pressKey('a', {}, editableChild);

    expect(onTrigger).not.toHaveBeenCalled();
    expect(inputEvent.defaultPrevented).toBe(false);
    expect(textareaEvent.defaultPrevented).toBe(false);
    expect(selectEvent.defaultPrevented).toBe(false);
    expect(editableEvent.defaultPrevented).toBe(false);
    expect(editableChildEvent.defaultPrevented).toBe(false);
  });

  it('allows shortcuts in contenteditable=false targets', () => {
    const onTrigger = vi.fn();
    renderHook(() => useKeyboardShortcuts([{ key: 'a', onTrigger }]));
    const notEditable = document.createElement('div');
    notEditable.setAttribute('contenteditable', 'false');
    document.body.append(notEditable);

    const event = pressKey('a', {}, notEditable);

    expect(onTrigger).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
  });

  it('fires only the first matching definition and prevents default only when fired', () => {
    const first = vi.fn();
    const second = vi.fn();
    renderHook(() =>
      useKeyboardShortcuts([
        { key: 'a', onTrigger: first },
        { key: 'a', onTrigger: second },
      ]),
    );

    const event = pressKey('a');

    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });
});
