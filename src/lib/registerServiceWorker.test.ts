import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type RegisterServiceWorkerModule = typeof import('./registerServiceWorker');

const MODULE_PATH = './registerServiceWorker';

function createMockWorker() {
  return {
    postMessage: vi.fn(),
    state: 'installed',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

function createMockRegistration(overrides: Partial<{ waiting: unknown; installing: unknown }> = {}) {
  const listeners: Record<string, Array<(event: unknown) => void>> = {};
  const registration = {
    waiting: overrides.waiting ?? null,
    installing: overrides.installing ?? null,
    addEventListener: vi.fn((type: string, listener: (event: unknown) => void) => {
      listeners[type] = listeners[type] ?? [];
      listeners[type].push(listener);
    }),
    removeEventListener: vi.fn(),
    dispatch: (type: string, event: unknown) => {
      for (const listener of listeners[type] ?? []) {
        listener(event);
      }
    },
  };
  return registration;
}

function createMockContainer(registration: unknown) {
  const listeners: Record<string, Array<(event: unknown) => void>> = {};
  const container = {
    controller: null as unknown,
    register: vi.fn().mockResolvedValue(registration),
    addEventListener: vi.fn((type: string, listener: (event: unknown) => void) => {
      listeners[type] = listeners[type] ?? [];
      listeners[type].push(listener);
    }),
    removeEventListener: vi.fn(),
    dispatch: (type: string, event: unknown) => {
      for (const listener of listeners[type] ?? []) {
        listener(event);
      }
    },
  };
  return container;
}

async function loadModule(): Promise<RegisterServiceWorkerModule> {
  vi.resetModules();
  return import(MODULE_PATH);
}

describe('registerServiceWorker', () => {
  const originalServiceWorkerDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    'serviceWorker',
  );
  const originalEnv = { ...import.meta.env };
  let reloadMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    reloadMock = vi.fn();
    vi.stubGlobal('location', {
      ...window.location,
      reload: reloadMock,
    });
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload: reloadMock },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (originalServiceWorkerDescriptor) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorkerDescriptor);
    } else {
      // @ts-expect-error - cleaning up a property that may not exist
      delete navigator.serviceWorker;
    }
    Object.assign(import.meta.env, originalEnv);
    delete (import.meta.env as Record<string, unknown>).VITE_E2E;
  });

  function setServiceWorker(value: unknown) {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value,
    });
  }

  it('is a no-op when navigator.serviceWorker is unavailable', async () => {
    setServiceWorker(undefined);
    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    expect(onUpdateAvailable).not.toHaveBeenCalled();
    expect(mod.getPendingServiceWorkerUpdate()).toBeNull();
  });

  it('is a no-op in DEV', async () => {
    const registration = createMockRegistration();
    const container = createMockContainer(registration);
    setServiceWorker(container);
    (import.meta.env as Record<string, unknown>).DEV = true;

    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    expect(container.register).not.toHaveBeenCalled();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it('is a no-op when VITE_E2E is set', async () => {
    const registration = createMockRegistration();
    const container = createMockContainer(registration);
    setServiceWorker(container);
    (import.meta.env as Record<string, unknown>).DEV = false;
    (import.meta.env as Record<string, unknown>).VITE_E2E = 'true';

    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    expect(container.register).not.toHaveBeenCalled();
    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it('prompts immediately when registration.waiting already exists', async () => {
    const waitingWorker = createMockWorker();
    const registration = createMockRegistration({ waiting: waitingWorker });
    const container = createMockContainer(registration);
    setServiceWorker(container);
    (import.meta.env as Record<string, unknown>).DEV = false;

    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
    const handle = onUpdateAvailable.mock.calls[0][0];
    expect(handle).toBeTruthy();
    expect(typeof handle.reload).toBe('function');
    expect(mod.getPendingServiceWorkerUpdate()).toBe(handle);
  });

  it('prompts on updatefound then installed only when a controller exists', async () => {
    const installingWorker = createMockWorker();
    const registration = createMockRegistration({ installing: installingWorker });
    const container = createMockContainer(registration);
    container.controller = createMockWorker();
    setServiceWorker(container);
    (import.meta.env as Record<string, unknown>).DEV = false;

    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    expect(onUpdateAvailable).not.toHaveBeenCalled();

    registration.dispatch('updatefound', {});
    expect(onUpdateAvailable).not.toHaveBeenCalled();

    installingWorker.state = 'installed';
    installingWorker.addEventListener.mock.calls.forEach(([type, listener]) => {
      if (type === 'statechange') {
        listener({});
      }
    });

    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
  });

  it('does not prompt on installed when there is no controller', async () => {
    const installingWorker = createMockWorker();
    const registration = createMockRegistration({ installing: installingWorker });
    const container = createMockContainer(registration);
    container.controller = null;
    setServiceWorker(container);
    (import.meta.env as Record<string, unknown>).DEV = false;

    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    registration.dispatch('updatefound', {});
    installingWorker.state = 'installed';
    installingWorker.addEventListener.mock.calls.forEach(([type, listener]) => {
      if (type === 'statechange') {
        listener({});
      }
    });

    expect(onUpdateAvailable).not.toHaveBeenCalled();
  });

  it('reload() posts SKIP_WAITING and reloads exactly once on controllerchange', async () => {
    const waitingWorker = createMockWorker();
    const registration = createMockRegistration({ waiting: waitingWorker });
    const container = createMockContainer(registration);
    setServiceWorker(container);
    (import.meta.env as Record<string, unknown>).DEV = false;

    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    expect(onUpdateAvailable).toHaveBeenCalledTimes(1);
    const handle = onUpdateAvailable.mock.calls[0][0];

    handle.reload();

    expect(waitingWorker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reloadMock).not.toHaveBeenCalled();

    container.dispatch('controllerchange', {});
    expect(reloadMock).toHaveBeenCalledTimes(1);

    container.dispatch('controllerchange', {});
    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it('getPendingServiceWorkerUpdate returns the latest handle and resets between tests', async () => {
    const waitingWorker = createMockWorker();
    const registration = createMockRegistration({ waiting: waitingWorker });
    const container = createMockContainer(registration);
    setServiceWorker(container);
    (import.meta.env as Record<string, unknown>).DEV = false;

    const mod = await loadModule();
    const onUpdateAvailable = vi.fn();

    await mod.registerServiceWorker({ onUpdateAvailable });

    const handle = mod.getPendingServiceWorkerUpdate();
    expect(handle).toBeTruthy();
    expect(handle).toBe(onUpdateAvailable.mock.calls[0][0]);

    // Reloading the module resets module state.
    const freshMod = await loadModule();
    expect(freshMod.getPendingServiceWorkerUpdate()).toBeNull();
  });
});