# Browser storage security policy

`localStorage` and `sessionStorage` are readable by JavaScript executing on the
Fluxora origin. They are not secret stores.

Persist only non-sensitive preferences and presentation state in browser
storage. Do not persist wallet keys, PINs, credentials, OAuth tokens, signed
payloads, transaction parameters, recipient drafts, or account session
snapshots. Session and stream recovery data remain in memory and are discarded
when the page closes. Disconnect clears `sessionStorage` and known account or
session records from `localStorage`, while retaining the preference allowlist
asserted by `browserStorageSecurity.test.ts`.

All non-theme browser storage access outside `src/components/**` goes through
the helpers in `src/lib/browserStorage.ts` (`getBrowserStorage`,
`readBrowserStorage`, `writeBrowserStorage`, `removeBrowserStorage`) so a
blocked `localStorage` property access or failed write does not lose the
preference for the current session. The only exception is
`src/theme/themeBootstrap.ts`, which runs inline before ES modules are parsed,
cannot import the helper, and guards its own storage access. A static test
(`src/lib/__tests__/noRawLocalStorage.test.ts`) rejects new raw `localStorage.`
usages in `src/lib`, `src/hooks`, `src/pages`, and `src/i18n`.

Registered preference keys (`PREFERENCE_STORAGE_KEYS` in
`src/lib/browserStorage.ts`, preserved by `clearAccountBrowserStorage`):

- `fluxora:locale`
- `FLUXORA_SHORTCUTS_DISABLED`
- `fluxora.stream-alerts.enabled`
- `fluxora_command_palette_recents`
- `theme`
- `easy-read-font`
- `theme:custom`
- `fluxora:treasury:heatmap-view`
- `fluxora:treasury:sankey-view`
- `fluxora:treasury:widget-layout`
- `toast-sound`
- `pwa-banner-dismissed`
- `fluxora_onboarding_progress`
- `fluxora_onboarding_dismissed`

When adding a browser storage key, add it to `PREFERENCE_STORAGE_KEYS` only if
its value is a non-sensitive preference or view state. Keep credentials and
transaction/session material in memory or an appropriately protected backend.
