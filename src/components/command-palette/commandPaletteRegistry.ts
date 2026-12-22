/**
 * Command Palette Action Registry
 * ────────────────────────────────
 * Maps palette action ids to side-effecting handlers.
 *
 * Design goals:
 * - The palette never imports page components (no circular deps).
 * - Pages subscribe to CustomEvents; the registry fires them.
 * - `ctx` carries only what the palette already holds (navigate, theme setters).
 */

import type { NavigateFunction } from "react-router-dom";
import type { Theme } from "../../theme/ThemeProvider";

// ─── Custom event names ───────────────────────────────────────────────────────

/** Fired by the palette when the user picks "Create New Stream". */
export const OPEN_CREATE_STREAM_EVENT = "fluxora:open-create-stream";

/** Fired by the palette when the user picks "Withdraw Capital". */
export const OPEN_WITHDRAW_EVENT = "fluxora:open-withdraw";

// ─── Context passed into every action ────────────────────────────────────────

export interface PaletteActionContext {
  navigate: NavigateFunction;
  /** Current applied theme. */
  theme: Theme;
  /** Set a specific theme (routes through ThemeProvider setThemePreference). */
  setTheme: (t: Theme) => void;
}

// ─── Registry entry ──────────────────────────────────────────────────────────

export interface PaletteAction {
  id: string;
  run(ctx: PaletteActionContext): void;
}

// ─── Theme cycle order ────────────────────────────────────────────────────────

const THEME_CYCLE: Theme[] = ["light", "dark", "cyberpunk"];

// ─── Registry ────────────────────────────────────────────────────────────────

const REGISTRY: PaletteAction[] = [
  {
    id: "open-create-stream",
    run({ navigate }) {
      // Navigate to Streams first so the page is mounted, then fire the event.
      // If we're already on /app/streams the navigation is a no-op but the
      // event still fires.
      navigate("/app/streams");
      window.dispatchEvent(new CustomEvent(OPEN_CREATE_STREAM_EVENT));
    },
  },
  {
    id: "open-withdraw",
    run({ navigate }) {
      navigate("/app/recipient");
      window.dispatchEvent(new CustomEvent(OPEN_WITHDRAW_EVENT));
    },
  },
  {
    id: "cycle-theme",
    run({ theme, setTheme }) {
      const idx = THEME_CYCLE.indexOf(theme);
      const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
      setTheme(next);
    },
  },
];

const REGISTRY_MAP = new Map<string, PaletteAction>(
  REGISTRY.map((a) => [a.id, a]),
);

/** Returns the action handler for the given id, or undefined if not found. */
export function getPaletteAction(id: string): PaletteAction | undefined {
  return REGISTRY_MAP.get(id);
}

/** All registered action ids. */
export function getAllActionIds(): string[] {
  return REGISTRY.map((a) => a.id);
}
