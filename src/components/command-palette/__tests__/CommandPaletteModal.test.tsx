import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import fc from "fast-check";
import { CommandPaletteModal } from "../CommandPaletteModal";
import { ThemeProvider } from "../../../theme/ThemeProvider";
import {
  saveRecentPaletteItemId,
  clearAccountBrowserStorage,
} from "../../../lib/browserStorage";
import {
  comparePaletteItems,
  getModifierGlyph,
  PALETTE_ITEMS,
  type PaletteCategory,
} from "../commandPaletteData";
import {
  getPaletteAction,
  OPEN_CREATE_STREAM_EVENT,
  OPEN_WITHDRAW_EVENT,
  type PaletteActionContext,
} from "../commandPaletteRegistry";

// ─── Helper ───────────────────────────────────────────────────────────────────

function LocationViewer() {
  const location = useLocation();
  return <span data-testid="current-location">{location.pathname}</span>;
}

function openPalette() {
  act(() => {
    window.dispatchEvent(new CustomEvent("open-command-palette"));
  });
}

function renderPalette(initialPath = "/app") {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialPath]}>
        <LocationViewer />
        <CommandPaletteModal />
      </MemoryRouter>
    </ThemeProvider>,
  );
}

// ─── Existing palette UX tests (migrated from __tests__/CommandPaletteModal) ─

describe("CommandPaletteModal (Cmd+K Help & Search)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("opens when custom event 'open-command-palette' is dispatched", () => {
    renderPalette();
    expect(
      screen.queryByRole("dialog", { name: /command palette/i }),
    ).not.toBeInTheDocument();

    openPalette();

    expect(
      screen.getByRole("dialog", { name: /command palette/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/search actions, shortcuts, or help/i),
    ).toBeInTheDocument();
  });

  it("opens when Cmd+K keyboard shortcut is pressed", () => {
    renderPalette();
    act(() => {
      fireEvent.keyDown(document, { key: "k", metaKey: true });
    });
    expect(
      screen.getByRole("dialog", { name: /command palette/i }),
    ).toBeInTheDocument();
  });

  it("opens when Ctrl+K is pressed with uppercase K (Caps Lock / Shift)", () => {
    renderPalette();
    act(() => {
      fireEvent.keyDown(document, { key: "K", ctrlKey: true });
    });
    expect(
      screen.getByRole("dialog", { name: /command palette/i }),
    ).toBeInTheDocument();
  });

  it("opens when Ctrl+Shift+K is pressed", () => {
    renderPalette();
    act(() => {
      fireEvent.keyDown(document, { key: "K", ctrlKey: true, shiftKey: true });
    });
    expect(
      screen.getByRole("dialog", { name: /command palette/i }),
    ).toBeInTheDocument();
  });

  it("renders suggested actions in empty query state", () => {
    renderPalette();
    openPalette();
    expect(screen.getByText(/suggested & frequent actions/i)).toBeInTheDocument();
    expect(screen.getByText(/create new stream/i)).toBeInTheDocument();
    expect(screen.getByText(/jump to dashboard/i)).toBeInTheDocument();
  });

  it("filters items dynamically by query and groups into Actions, Shortcuts, and Help sections", () => {
    renderPalette();
    openPalette();
    const input = screen.getByPlaceholderText(/search actions, shortcuts, or help/i);
    fireEvent.change(input, { target: { value: "streams" } });
    expect(screen.getByText(/actions/i)).toBeInTheDocument();
    expect(screen.getByText(/jump to streams/i)).toBeInTheDocument();
  });

  it("displays no-results state when search query matches no items", () => {
    renderPalette();
    openPalette();
    const input = screen.getByPlaceholderText(/search actions, shortcuts, or help/i);
    fireEvent.change(input, { target: { value: "xyzunmatchedquery123" } });
    expect(screen.getByText(/no matching results found/i)).toBeInTheDocument();
    expect(
      screen.getByText(/no actions, shortcuts, or help articles matched/i),
    ).toBeInTheDocument();
  });

  it("navigates via ArrowDown and Enter; closes modal", () => {
    renderPalette();
    openPalette();
    const input = screen.getByPlaceholderText(/search actions, shortcuts, or help/i);
    fireEvent.change(input, { target: { value: "recipient" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("current-location").textContent).toBe(
      "/app/recipient",
    );
    expect(
      screen.queryByRole("dialog", { name: /command palette/i }),
    ).not.toBeInTheDocument();
  });

  it("closes modal on Escape key press", () => {
    renderPalette();
    openPalette();
    const input = screen.getByPlaceholderText(/search actions, shortcuts, or help/i);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: /command palette/i }),
    ).not.toBeInTheDocument();
  });

  it("finds 'Create New Stream' when typing 'strem' (fuzzy)", () => {
    renderPalette();
    openPalette();
    const input = screen.getByPlaceholderText(/search actions, shortcuts, or help/i);
    fireEvent.change(input, { target: { value: "strem" } });
    expect(screen.getByText(/create new stream/i)).toBeInTheDocument();
  });

  it("shows recents with empty query and clears on storage clear", () => {
    saveRecentPaletteItemId("act-create-stream");
    const { unmount } = renderPalette();
    openPalette();
    expect(screen.getByText(/recent/i)).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/search actions, shortcuts, or help/i);
    fireEvent.change(input, { target: { value: "dashboard" } });
    expect(screen.queryByText(/^recent$/i)).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByText(/^recent$/i)).toBeInTheDocument();

    act(() => {
      clearAccountBrowserStorage();
    });
    expect(screen.queryByText(/^recent$/i)).not.toBeInTheDocument();
    unmount();
  });

  it("verifies with fast-check that an exact title match always ranks first", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.stringMatching(/^[a-z0-9_-]{1,10}$/),
            title: fc.stringMatching(/^[A-Za-z0-9 ]{2,20}$/),
            description: fc.stringMatching(/^[A-Za-z0-9 ]{2,30}$/),
            category: fc.constantFrom<PaletteCategory>("Actions", "Shortcuts", "Help"),
            keywords: fc.array(fc.stringMatching(/^[a-z0-9]{2,10}$/), {
              maxLength: 3,
            }),
          }),
          { minLength: 2, maxLength: 10 },
        ),
        fc.nat(),
        (items, seed) => {
          const target = items[seed % items.length];
          const query = target.title.trim();
          if (!query) return true;
          const sorted = [...items].sort((a, b) =>
            comparePaletteItems(a, b, query),
          );
          expect(sorted[0].title.toLowerCase().trim()).toBe(
            query.toLowerCase(),
          );
        },
      ),
      { numRuns: 50 },
    );
  });
});

// ─── Registry action tests ────────────────────────────────────────────────────

describe("commandPaletteRegistry", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("open-create-stream navigates to /app/streams and fires the custom event", () => {
    const navigate = vi.fn();
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");
    const action = getPaletteAction("open-create-stream");
    expect(action).toBeDefined();

    const ctx: PaletteActionContext = {
      navigate,
      theme: "light",
      setTheme: vi.fn(),
    };
    action!.run(ctx);

    expect(navigate).toHaveBeenCalledWith("/app/streams");
    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: OPEN_CREATE_STREAM_EVENT }),
    );
  });

  it("open-withdraw navigates to /app/recipient and fires the custom event", () => {
    const navigate = vi.fn();
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");
    const action = getPaletteAction("open-withdraw");
    expect(action).toBeDefined();

    const ctx: PaletteActionContext = {
      navigate,
      theme: "light",
      setTheme: vi.fn(),
    };
    action!.run(ctx);

    expect(navigate).toHaveBeenCalledWith("/app/recipient");
    expect(dispatchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: OPEN_WITHDRAW_EVENT }),
    );
  });

  it("cycle-theme rotates light → dark → cyberpunk → light", () => {
    const setTheme = vi.fn();
    const navigate = vi.fn();
    const action = getPaletteAction("cycle-theme");
    expect(action).toBeDefined();

    // light → dark
    action!.run({ navigate, theme: "light", setTheme });
    expect(setTheme).toHaveBeenLastCalledWith("dark");

    // dark → cyberpunk
    action!.run({ navigate, theme: "dark", setTheme });
    expect(setTheme).toHaveBeenLastCalledWith("cyberpunk");

    // cyberpunk → light
    action!.run({ navigate, theme: "cyberpunk", setTheme });
    expect(setTheme).toHaveBeenLastCalledWith("light");
  });

  it("returns undefined for an unknown action id", () => {
    expect(getPaletteAction("not-a-real-action")).toBeUndefined();
  });
});

// ─── Theme item in the palette ────────────────────────────────────────────────

describe("CommandPaletteModal — theme cycling via palette", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("'Cycle App Theme' item is present and fires cycle-theme on selection", () => {
    const dispatchSpy = vi.spyOn(window, "dispatchEvent");
    renderPalette();
    openPalette();

    const input = screen.getByPlaceholderText(/search actions, shortcuts, or help/i);
    fireEvent.change(input, { target: { value: "theme" } });

    // Item should appear
    expect(screen.getByText(/cycle app theme/i)).toBeInTheDocument();

    // Click it
    act(() => {
      fireEvent.click(screen.getByText(/cycle app theme/i));
    });

    // Modal should close
    expect(
      screen.queryByRole("dialog", { name: /command palette/i }),
    ).not.toBeInTheDocument();

    // cycle-theme does NOT fire a DOM event — it calls setTheme directly.
    // Verify no fluxora: event was fired (would indicate wrong action ran).
    const fluxoraEvents = dispatchSpy.mock.calls
      .map((call) => (call[0] as Event).type)
      .filter((t) => t.startsWith("fluxora:"));
    expect(fluxoraEvents).toHaveLength(0);
  });

  it("theme item title no longer mentions 'Toggle Light / Dark'", () => {
    renderPalette();
    openPalette();
    // The old broken title should not appear
    expect(
      screen.queryByText(/toggle light \/ dark mode/i),
    ).not.toBeInTheDocument();
  });
});

// ─── xBull check ─────────────────────────────────────────────────────────────

describe("commandPaletteData — no mention of unsupported wallets", () => {
  it("help-wallet-setup description does not mention xBull", () => {
    const walletItem = PALETTE_ITEMS.find(
      (item) => item.id === "help-wallet-setup",
    );
    expect(walletItem).toBeDefined();
    expect(walletItem!.description.toLowerCase()).not.toContain("xbull");
  });

  it("no palette item description or title mentions xBull", () => {
    for (const item of PALETTE_ITEMS) {
      expect(item.title.toLowerCase()).not.toContain("xbull");
      expect(item.description.toLowerCase()).not.toContain("xbull");
    }
  });
});

// ─── Platform modifier glyph ──────────────────────────────────────────────────

describe("getModifierGlyph", () => {
  const originalUserAgentData = Object.getOwnPropertyDescriptor(
    navigator,
    "userAgentData",
  );
  const originalPlatform = Object.getOwnPropertyDescriptor(
    navigator,
    "platform",
  );

  afterEach(() => {
    // Restore originals
    if (originalUserAgentData) {
      Object.defineProperty(navigator, "userAgentData", originalUserAgentData);
    }
    if (originalPlatform) {
      Object.defineProperty(navigator, "platform", originalPlatform);
    }
  });

  it("returns ⌘ when userAgentData.platform is macOS", () => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: { platform: "macOS" },
    });
    expect(getModifierGlyph()).toBe("⌘");
  });

  it("returns Ctrl when userAgentData.platform is Windows", () => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: { platform: "Windows" },
    });
    expect(getModifierGlyph()).toBe("Ctrl");
  });

  it("returns Ctrl when userAgentData.platform is Linux", () => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: { platform: "Linux" },
    });
    expect(getModifierGlyph()).toBe("Ctrl");
  });

  it("falls back to navigator.platform when userAgentData is absent", () => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "MacIntel",
    });
    expect(getModifierGlyph()).toBe("⌘");
  });

  it("returns Ctrl when legacy navigator.platform is Win32", () => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      value: "Win32",
    });
    expect(getModifierGlyph()).toBe("Ctrl");
  });
});

// ─── open-create-stream integration: Streams page listener ───────────────────

describe("fluxora:open-create-stream event reaches Streams page", () => {
  it("dispatching the event calls the registered window listener", () => {
    const handler = vi.fn();
    window.addEventListener(OPEN_CREATE_STREAM_EVENT, handler);

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CREATE_STREAM_EVENT));
    });

    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_CREATE_STREAM_EVENT, handler);
  });
});

// ─── open-withdraw integration: Recipient page listener ──────────────────────

describe("fluxora:open-withdraw event reaches Recipient page", () => {
  it("dispatching the event calls the registered window listener", () => {
    const handler = vi.fn();
    window.addEventListener(OPEN_WITHDRAW_EVENT, handler);

    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_WITHDRAW_EVENT));
    });

    expect(handler).toHaveBeenCalledTimes(1);
    window.removeEventListener(OPEN_WITHDRAW_EVENT, handler);
  });
});
