import '@testing-library/jest-dom';
import { expect, afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import * as matchers from '@testing-library/jest-dom/matchers';
import { webcrypto, randomBytes } from 'node:crypto';
import { en as mockEn } from '../i18n/en';

// Default the configuration validation to a valid, mock-backed environment so
// component tests can render <App /> and the lazy route/error-boundary flows
// without requiring VITE_* secrets in the runner (see src/lib/config.ts).
// Individual tests may still override these with vi.stubEnv / vi.unstubAllEnvs.
vi.stubEnv('VITE_NETWORK', 'TESTNET');
vi.stubEnv('VITE_USE_MOCKS', 'true');

const mockT = (key: string, params?: any): string => {
  let resolvedKey = key as string;
  if (params && typeof params.count === 'number') {
    const suffix = params.count === 1 ? '_one' : '_other';
    const pluralKey = `${resolvedKey}${suffix}`;
    if (pluralKey in mockEn) {
      resolvedKey = pluralKey;
    }
  }
  let val = (mockEn as any)[resolvedKey];
  if (!val) return resolvedKey;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      val = val.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return val;
};

// Polyfill Web Crypto API for Stellar SDK / @noble/ed25519 in test environment
const customCrypto = {
  ...webcrypto,
  getRandomValues<T extends ArrayBufferView | null>(array: T): T {
    if (!array) return array;
    const bytes = randomBytes((array as any).byteLength);
    const u8 = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    u8.set(bytes);
    return array;
  },
  subtle: webcrypto.subtle,
  randomUUID: (): `${string}-${string}-${string}-${string}-${string}` =>
    webcrypto.randomUUID(),
};

if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'crypto', {
    value: customCrypto,
    writable: true,
    configurable: true,
  });
}
Object.defineProperty(globalThis, 'crypto', {
  value: customCrypto,
  writable: true,
  configurable: true,
});

expect.extend(matchers);

// jsdom does not implement matchMedia. Provide a no-op default (no preference,
// no listeners) so components/hooks that probe it don't crash. Individual tests
// can still override window.matchMedia with a richer mock when needed.
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

// jsdom does not implement navigator.onLine. Provide a default so hooks that
// probe it don't crash. Individual tests can override this with Object.defineProperty.
if (typeof navigator !== 'undefined' && !('onLine' in navigator)) {
  Object.defineProperty(navigator, 'onLine', {
    writable: true,
    configurable: true,
    value: true,
  });
}

if (typeof window !== 'undefined' && typeof HTMLCanvasElement !== 'undefined') {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    writable: true,
    value: vi.fn(() => ({
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arcTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      arc: vi.fn(),
      rect: vi.fn(),
      roundRect: vi.fn(),
      fillText: vi.fn(),
      setLineDash: vi.fn(),
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D)),
  });

  Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', {
    configurable: true,
    writable: true,
    value: vi.fn(() => 'data:image/png;base64,placeholder'),
  });
}

// Mock localStorage and sessionStorage for jsdom tests. The guard keeps this
// block side-effect free in pure node environments (e.g. `.test.ts` files that
// opt out of jsdom via `// @vitest-environment node`) so loading the setup
// file never throws `ReferenceError: window is not defined`.
const createStorageMock = () => {
  let store: Record<string, string> = {};
  const mock = {
    getItem: vi.fn((key: string) => (key in store ? store[key] : null)),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = String(value);
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key];
    }),
    clear: vi.fn(() => {
      store = {};
    }),
    key: vi.fn((index: number) => Object.keys(store)[index] || null),
    get length() {
      return Object.keys(store).length;
    },
  } as unknown as Storage;

  Object.defineProperty(mock, 'length', {
    get: () => Object.keys(store).length,
    configurable: true,
  });

  return new Proxy(mock, {
    get(target, prop, receiver) {
      if (prop in target) {
        return Reflect.get(target, prop, receiver);
      }
      if (typeof prop === 'string') {
        return store[prop];
      }
      return Reflect.get(target, prop, receiver);
    },
    ownKeys() {
      return Object.keys(store);
    },
    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop === 'string' && prop in store) {
        return {
          value: store[prop],
          writable: true,
          enumerable: true,
          configurable: true,
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  }) as unknown as Storage;
};
if (typeof window !== 'undefined') {
  // configurable so tests can simulate blocked site data, where merely
  // accessing window.localStorage throws a SecurityError.
  Object.defineProperty(window, 'localStorage', { value: createStorageMock(), writable: true, configurable: true });
  Object.defineProperty(window, 'sessionStorage', { value: createStorageMock(), writable: true, configurable: true });
}

// jsdom 26 does not implement Blob.prototype.text / File.prototype.text
// (added to the spec in 2022), so we polyfill it using FileReader.
if (typeof Blob !== 'undefined' && !Blob.prototype.text) {
  Blob.prototype.text = function () {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(this);
    });
  };
}

afterEach(() => {
  cleanup();
});

vi.mock('../components/wallet-connect/Walletcontext', () => {
  return {
    useWallet: () => ({
      address: null,
      network: null,
      connected: false,
      loading: false,
      error: null,
      expectedNetwork: 'TESTNET',
      expectedNetworkLabel: 'Testnet',
      isNetworkMismatch: false,
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    WalletProvider: ({ children }: any) => children,
  };
});

vi.mock('../components/toast/ToastProvider', () => {
  const ctx = {
    addToast: vi.fn(),
    removeToast: vi.fn(),
    dismiss: vi.fn(),
  };
  return {
    useToast: () => ctx,
    useOptionalToast: () => ctx,
    ToastProvider: ({ children }: any) => children,
  };
});

vi.mock('../i18n', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    useI18n: () => ({
      locale: 'en',
      t: mockT,
      changeLocale: vi.fn(),
    }),
    I18nProvider: ({ children }: any) => children,
  };
});

vi.mock('../i18n/index', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    useI18n: () => ({
      locale: 'en',
      t: mockT,
      changeLocale: vi.fn(),
    }),
    I18nProvider: ({ children }: any) => children,
  };
});

// jsdom does not implement ResizeObserver, which several layout-aware
// components construct on mount. Without it they throw during render.
if (typeof globalThis.ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver =
    ResizeObserverStub as unknown as typeof globalThis.ResizeObserver;
}
