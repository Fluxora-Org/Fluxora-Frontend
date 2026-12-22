import type { VoiceState } from "./voiceTypes";

/**
 * Semantic tone shared by the voice panel, confirm modal and mic button.
 * Every tone maps onto the theme's `--status-*` design tokens.
 */
export type VoiceStatusTone = "neutral" | "info" | "success" | "warning" | "error";

export interface VoiceStatusTokenEntry {
  /** Semantic tone for the state. */
  tone: VoiceStatusTone;
  /** Foreground class for state icons. */
  icon: string;
  /** Badge surface, text and border classes. */
  badge: string;
  /** Alert/banner surface, border and text classes. */
  surface: string;
}

/** Single state-to-token map shared by VoiceCommandPanel and VoiceMicButton. */
export const VOICE_STATUS_TOKENS: Record<VoiceState, VoiceStatusTokenEntry> = {
  idle: {
    tone: "neutral",
    icon: "text-[var(--text-secondary)]",
    badge:
      "bg-[var(--surface-elevated)] text-[var(--text-secondary)] border-[var(--border-neutral)]",
    surface:
      "bg-[var(--surface-elevated)] text-[var(--text-secondary)] border-[var(--border-neutral)]",
  },
  listening: {
    tone: "info",
    icon: "text-[var(--status-info)]",
    badge:
      "bg-[var(--status-info-bg)] text-[var(--status-info)] border-[var(--status-info)]",
    surface:
      "bg-[var(--status-info-bg)] text-[var(--status-info)] border-[var(--status-info)]",
  },
  processing: {
    tone: "info",
    icon: "text-[var(--status-info)]",
    badge:
      "bg-[var(--status-info-bg)] text-[var(--status-info)] border-[var(--status-info)]",
    surface:
      "bg-[var(--status-info-bg)] text-[var(--status-info)] border-[var(--status-info)]",
  },
  "command-recognized": {
    tone: "success",
    icon: "text-[var(--status-success)]",
    badge:
      "bg-[var(--status-success-bg)] text-[var(--status-success)] border-[var(--status-success)]",
    surface:
      "bg-[var(--status-success-bg)] text-[var(--status-success)] border-[var(--status-success)]",
  },
  "command-unrecognized": {
    tone: "warning",
    icon: "text-[var(--status-warning)]",
    badge:
      "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning)]",
    surface:
      "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning)]",
  },
  "command-ambiguous": {
    tone: "warning",
    icon: "text-[var(--status-warning)]",
    badge:
      "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning)]",
    surface:
      "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning)]",
  },
  "confirming-destructive": {
    tone: "error",
    icon: "text-[var(--status-error)]",
    badge:
      "bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error)]",
    surface:
      "bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error)]",
  },
  "permission-denied": {
    tone: "error",
    icon: "text-[var(--status-error)]",
    badge:
      "bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error)]",
    surface:
      "bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error)]",
  },
  "unsupported-browser": {
    tone: "neutral",
    icon: "text-[var(--text-muted)]",
    badge:
      "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border-neutral)]",
    surface:
      "bg-[var(--surface-elevated)] text-[var(--text-muted)] border-[var(--border-neutral)]",
  },
};

/**
 * Resolved status foreground colours for the light and dark themes.
 * Mirrors the `--status-*` declarations in `src/design-tokens.css` and is
 * consumed by the contrast tests.
 */
export const VOICE_STATUS_HEX: Record<
  "light" | "dark",
  Record<Exclude<VoiceStatusTone, "neutral">, string>
> = {
  light: {
    info: "#075985",
    success: "#065f46",
    warning: "#92400e",
    error: "#b91c1c",
  },
  dark: {
    info: "#00b8d4",
    success: "#1ec98e",
    warning: "#ffa726",
    error: "#ff6b6b",
  },
};
