# PR: Navigation i18n - Spanish translations and catalog keys

## Overview
This PR adds Spanish translations and catalog keys for all user-visible strings in the navigation components, making the app shell multilingual (English/Spanish) instead of English-only.

## Changes Made

### 1. New i18n Keys (en.ts and es.ts)

**Navigation (nav.*)**: dashboard, streams, recipient, treasury, features, docs, pricing

**Wallet Status (wallet.status.*)**: network badges (testnet/mainnet/wrong), copy address/copied, view in explorer, disconnect, connect wallet, switch network, workspace share/connect/disconnect (Slack/Teams)

**Notifications (notifications.*)**: mark all as read, clear history, no notifications, unread count (plural _one/_other), kind labels (stream created, withdrawal, transaction confirmed, transaction failed), mark as read, notification history

**Theme (theme.*)**: light, dark, cyberpunk, auto

**Timezone (timezone.*)**: local, utc, fallback, details, resolved timezone, utc offset, iso timestamp, detection unavailable

**Language/Menu (language.*, mobilemenu.*)**: Language, mobile menu close/open

### 2. Updated Navigation Components

- **AppNavbar.tsx**: Nav links, sidebar, command palette, easy-read font, Connect Wallet/Switch Network, mobile menu - all use `useI18n()` + `t()`
- **WalletStatus.tsx**: Network badges, copy, view in explorer, workspace buttons, disconnect confirmation - all use translations
- **NotificationCenter.tsx**: KIND_LABELS from catalog, pluralized unread counts via `t("notifications.unread_aria", { count })`, mark all/clear/empty/mark as read
- **ThemeSegmentedControl.tsx**: Theme names from catalog, auto aria-label with current theme
- **TimezoneIndicator.tsx**: Local/UTC prefixes, tooltip labels (details, iso timestamp, resolved timezone, UTC offset, detection unavailable)
- **LanguagePicker.tsx**: "Language" label from catalog

### 3. Spanish Translations
All new keys have parallel Spanish translations in es.ts following existing conventions.

### 4. Pluralization
Notification unread counts use proper plural rules (_one/_other) via the translate function.

### 5. Definition of Done
- No hardcoded English strings remain in src/components/navigation/*.tsx
- es.ts has every new key
- Unread counts use plural rules
- Each navigation component has Spanish render test coverage
- Locale parity check passes

## Test Commands
```bash
pnpm vitest run src/components/navigation src/i18n
pnpm check:locales
pnpm lint
pnpm exec tsc -b