# PR: Navigation i18n - Spanish translations and catalog keys

## Summary

This PR adds Spanish translations and catalog keys for all user-visible strings in the navigation components, making the app shell multilingual (English/Spanish) instead of English-only. The app shell (AppNavbar, WalletStatus, NotificationCenter, ThemeSegmentedControl, TimezoneIndicator, LanguagePicker) was previously English-only even when the user selected Spanish in the LanguagePicker. This PR introduces new `nav.*`, `wallet.status.*`, `notifications.*`, `theme.*`, `timezone.*`, `language.*`, and `mobilemenu.*` keys in the i18n catalog with parallel Spanish translations, and updates every navigation component to use the `useI18n()` hook and `t()` function for all user-visible and accessible-name strings.

## Changes

### 1. New i18n Keys (`src/i18n/en.ts`, `src/i18n/es.ts`)

**Navigation (`nav.*`)**: `nav.dashboard`, `nav.streams`, `nav.recipient`, `nav.treasury`, `nav.features`, `nav.docs`, `nav.pricing`

**Wallet Status (`wallet.status.*`)**: Network badges (testnet/mainnet/wrong), copy address/copied, view in explorer, disconnect, connect wallet, switch network, workspace share/teams with disconnect variants

**Notifications (`notifications.*`)**: mark all as read, clear history, no notifications, unread count (plural `_one`/`_other`), kind labels (stream created, withdrawal, transaction confirmed/failed), mark as read, notification history

**Theme (`theme.*`)**: light, dark, cyberpunk, auto

**Timezone (`timezone.*`)**: local, utc, fallback, details, resolved timezone, utc offset, iso timestamp, detection unavailable

**Language/Menu (`language.*`, `mobilemenu.*`)**: Language, mobile menu close/open

### 2. Updated Navigation Components (all use `useI18n()` + `t()`)

| Component | Changes |
|-----------|---------|
| `AppNavbar.tsx` | Nav links, sidebar toggle, command palette, easy-read font, Connect Wallet/Switch Network, mobile menu |
| `WalletStatus.tsx` | Network badges, copy, view in explorer, workspace connect/disconnect (Slack/Teams), disconnect warnings |
| `NotificationCenter.tsx` | KIND_LABELS from catalog, pluralized unread counts, mark all/clear/empty/mark as read |
| `ThemeSegmentedControl.tsx` | Theme names from catalog, auto aria-label |
| `TimezoneIndicator.tsx` | Local/UTC prefixes, tooltip labels |
| `LanguagePicker.tsx` | "Language" label from catalog |

### 3. Spanish Translations

All new keys have parallel Spanish translations in `es.ts` following existing conventions and naming tones (e.g., "flujo" for "stream", "cartera" for "wallet", "cronograma" for "schedule").

### 4. Pluralization Support

Notification unread counts use the `n unread` format with proper plural rules (`_one`/`_other` suffixes) via the `translate` function's pluralization support (referenced from issue #1570).

## Test plan

- [ ] `npm run build` passes (type-check + production build)
- [ ] `npm run test` passes (all unit tests green)
- [ ] `npm run test:coverage` passes (statements/branches/functions/lines ≥ 95%)
- [ ] New code is covered by tests; the coverage include list in `vitest.config.ts` is expanded if new production modules are added

## Coverage gate

CI enforces **95% coverage thresholds** (statements, branches, functions, lines) via the `coverage` job in `.github/workflows/ci.yml`. The job runs `npm run test:coverage` and fails the PR check when any threshold is missed. The coverage report is uploaded as a build artifact for every run.

To add a new production file to the coverage baseline, append it to the `include` array in `vitest.config.ts` and ensure tests cover it before opening the PR.

---