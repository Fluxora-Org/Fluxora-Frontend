/**
 * KeyboardShortcutsModal — backwards-compatibility re-exports.
 *
 * The implementation has moved to `src/components/command-palette/`.
 * This file remains so existing imports from `'../KeyboardShortcutsModal'`
 * continue to resolve without changes.
 */

export {
  CommandPaletteModal,
  ShortcutsHelpButton,
} from "./command-palette/CommandPaletteModal";

/**
 * Backwards-compatible alias.  Prefer `CommandPaletteModal` for new code.
 */
export { CommandPaletteModal as KeyboardShortcutsModal } from "./command-palette/CommandPaletteModal";
