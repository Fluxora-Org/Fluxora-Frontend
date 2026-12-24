# Environment Variables

This document describes all client-side environment variables used by the Fluxora frontend application.

> [!CAUTION]
> **CRITICAL SECURITY WARNING**
> 
> All environment variables prefixed with `VITE_` are statically compiled into the client-side JavaScript bundle during the Vite build process. They are **entirely public** and will be visible to anyone inspecting the network traffic, the compiled bundle, or the client application state in their web browser.
> 
> **Never store secrets, private signing keys, seed phrases, or sensitive API credentials in these variables.**
> 
> If you need to manage secret keys, they must be processed on a secure backend service (such as `fluxora-backend`). The frontend only stores public client metadata, RPC endpoints, and contract IDs.

---

## Configuration Files

The application runtime configuration is parsed and validated by two key configuration modules:
- [src/lib/config.ts](file:///c:/Users/cisat/.antigravity-ide/Fluxora-Frontend/src/lib/config.ts): Handles core app configurations, including API base URLs, Stellar network selections, contract addresses, and feature/mock flags.
- [src/lib/transactionConfig.ts](file:///c:/Users/cisat/.antigravity-ide/Fluxora-Frontend/src/lib/transactionConfig.ts): Handles transaction status polling parameters, retry thresholds, and exponential backoff configuration.

Copy `.env.example` to `.env` or `.env.local` to override these configurations in your local environment.

---

## Core Variables

### `VITE_API_URL`
- **Purpose**: Base origin URL endpoint for the Fluxora backend REST API services. Do **not** include a `/api` suffix — the streams client automatically prefixes backend routes with `/api` (e.g. `${VITE_API_URL}/api/streams`, `${VITE_API_URL}/api/streams/:id`).
- **Required/Optional**: Optional. Defaults to `http://localhost:3000` (matching the default `Fluxora-Backend` port) when `VITE_USE_MOCKS` is `false`. If `VITE_USE_MOCKS` is enabled, mock data is used instead of contacting the backend.

The frontend negotiates the API contract on every request: each API call sends
`Accept-Version: 1`, and the backend echoes the resolved contract in an
`X-API-Version` response header. At startup (live API mode only) the app
probes the cheap `${VITE_API_URL}/health` endpoint with the same header and
derives compatibility from `X-API-Version`, falling back to a JSON body
`version` field. The supported range is `1.x`; patch and minor releases are
compatible, while a new major version requires a coordinated frontend release.
An incompatible version shows a reload/update notice; when no version can be
observed (backend down, unhealthy `/health`, or CORS hiding the header) the
check reports "unavailable" and the app keeps its normal request states instead
of blaming the user with an update notice.

Deprecated backend routes reply with `Deprecation`, `Sunset`, and `Link`
(`rel="deprecation"`) headers. The frontend parses these, logs each route once
via `logger.warn`, and shows a dismissible notice in development builds only.
Note: the backend CORS policy does not expose custom response headers unless
`Access-Control-Expose-Headers` lists `X-API-Version`, `Deprecation`, `Sunset`,
and `Link`. Until it does, cross-origin browsers hide those headers and the
frontend falls back gracefully (no false incompatibility, no deprecation
notice) while same-origin and server-side deployments read them normally.
- **Format**: A valid absolute URL including the protocol (`http://` or `https://`).
- **Example**: `https://api.fluxora.example.com`

### `VITE_NETWORK`
- **Purpose**: The expected Stellar network for wallet validation and connection. Used by the wallet state manager to verify that the connected Freighter/Albedo/WalletConnect extension is configured for the matching network.
- **Required/Optional**: Required outside demo mode. In demo mode, missing values default to `TESTNET`.
- **Format**: Case-insensitive string matching the network registry (`STELLAR_NETWORKS` in `src/lib/stellarNetwork.ts`): `PUBLIC`, `TESTNET`, `FUTURENET`, or `STANDALONE`.
- **Expected Values**:
  - `TESTNET` (label: "Testnet", passphrase: `"Test SDF Network ; September 2015"`, explorer: `testnet`, Freighter name: `"TESTNET"`)
  - `PUBLIC` (label: "Public Network (Mainnet)", passphrase: `"Public Global Stellar Network ; September 2015"`, explorer: `public`, Freighter names: `"PUBLIC"`, `"MAINNET"`)
  - `FUTURENET` (label: "Futurenet", passphrase: `"Test SDF Future Network ; October 2022"`, explorer: `futurenet`, Freighter name: `"FUTURENET"`)
  - `STANDALONE` (label: "Standalone (Local)", default passphrase: `"Standalone Network ; February 2017"` overridden by `VITE_NETWORK_PASSPHRASE`, explorer: none / links hidden, Freighter name: `"STANDALONE"`)
- **Example**: `VITE_NETWORK=TESTNET`

### `VITE_NETWORK_PASSPHRASE`
- **Purpose**: Custom Stellar network passphrase for local standalone nodes (e.g. `stellar/quickstart`).
- **Required/Optional**: Optional for `PUBLIC`, `TESTNET`, and `FUTURENET` (which use their canonical registry passphrases). **Required** when `VITE_NETWORK=STANDALONE`.
- **Format**: Non-empty Stellar network passphrase string.
- **Example**: `VITE_NETWORK_PASSPHRASE=Standalone Network ; February 2017`

### `VITE_RPC_URL`
- **Purpose**: Soroban RPC server endpoint used by the Stellar SDK client to simulate and submit transactions.
- **Required/Optional**: Optional during build, but required at runtime for live wallet transactions.
- **Format**: A valid absolute HTTPS URL including the protocol. `http://localhost` and `http://127.0.0.1` are permitted in development builds only; production builds require HTTPS.
- **Example**: `https://soroban-testnet.stellar.org`

### `VITE_STREAM_CONTRACT_ID`
- **Purpose**: The smart contract address of the deployed Fluxora treasury streaming protocol.
- **Required/Optional**: Optional during build, but required at runtime for live on-chain streaming interactions.
- **Format**: A valid Stellar Contract ID consisting of the character `C` followed by exactly 55 uppercase alphanumeric characters (56 characters total).
- **Example**: `CBQQXQSQB4GBB5XDPBFWEXTURY5HDG37TIE7YZ3WHP3DXVZQ2E4UHY4Z`

### `VITE_LOG_ENDPOINT`
- **Purpose**: Optional endpoint that receives sampled, redacted, batched browser log entries from `src/lib/logTransport.ts`. Without it, the transport does not start and log entries stay local.
- **Required/Optional**: Optional. Defaults to unset (transport disabled).
- **Behaviour**: `error` entries are always sent. Other levels are sampled (`sampleRate`, default `0.25`), but security-relevant messages are never dropped. Batches flush every 10 s, when 20 entries are queued, and on `pagehide` via `navigator.sendBeacon`.
- **Redaction**: Stellar addresses, transaction hashes and XDR are hashed with `redactIdentifiers`; URL query strings are stripped; keys named `xdr`, `signedXdr`, `secret`, `pin` and `seed` are dropped; strings are capped at 512 characters.
- **Format**: Absolute URL. It must use HTTPS in production builds, and HTTP is only accepted for localhost during development.
- **CSP**: Covered by the existing `connect-src 'self' https:` directive; no CSP change is needed.
- **Example**: `VITE_LOG_ENDPOINT=https://logs.fluxora.example.com/ingest`

### `VITE_USE_MOCKS`
- **Purpose**: Enables local client-side mocks for wallet interactions and API services, which is useful for testing without active RPC/Stellar connections.
- **Required/Optional**: Optional. Defaults to `false`.
- **Format**: Boolean-equivalent string: `"true"` or `"1"` resolves to `true`; any other value (or empty/unset) resolves to `false`.
- **Example**: `VITE_USE_MOCKS=true`

---

## Development & Testing Variables

### `VITE_DEMO_MODE`
- **Purpose**: Renders the treasury overview dashboard with static fixture metrics and streams, useful for testing, screenshots, and visual previews.
- **Required/Optional**: Optional. Defaults to `false`.
- **Format**: Boolean-equivalent string: `"true"` or `"1"` resolves to `true`; any other value (or empty/unset) resolves to `false`.
- **Example**: `VITE_DEMO_MODE=false`

---

## Transaction Polling Knobs

These variables define the timing characteristics of the transaction-status confirmation layer.

### `VITE_TX_POLL_INTERVAL_MS`
- **Purpose**: Interval in milliseconds between subsequent transaction-status check requests during transaction confirmation polling.
- **Required/Optional**: Optional. Defaults to `750`.
- **Format**: Positive integer greater than or equal to `1`.
- **Example**: `750`

### `VITE_TX_POLL_MAX_ATTEMPTS`
- **Purpose**: The maximum number of status check attempts before marking a transaction as timed out/failed.
- **Required/Optional**: Optional. Defaults to `6`.
- **Format**: Positive integer greater than or equal to `1`.
- **Example**: `6`

### `VITE_TX_POLL_BACKOFF_FACTOR`
- **Purpose**: Exponential backoff multiplier applied to the poll interval after each status check attempt.
- **Required/Optional**: Optional. Defaults to `1.25`.
- **Format**: Positive floating-point number greater than or equal to `1.0`.
- **Example**: `1.25`

### `VITE_TX_DEMO_CONFIRMATION_ATTEMPTS`
- **Purpose**: Number of simulated poll confirmation check cycles to execute in demo/mock mode before marking a transaction successful.
- **Required/Optional**: Optional. Defaults to `2`.
- **Format**: Positive integer greater than or equal to `1`.
- **Example**: `2`

### `VITE_TX_CONFIRMATION_MAX_RETRIES`
- **Purpose**: Maximum number of poll attempts `waitForTransaction` makes before raising a timeout error. Increase this on Testnet or slow networks where block confirmation can take longer than the default window.
- **Required/Optional**: Optional. Defaults to `15`.
- **Clamping**: Values outside `[1, 300]` are clamped to prevent an unbounded or zero-attempt loop.
- **Format**: Positive integer in the range `[1, 300]`.
- **Maximum total wait**: ≈ `VITE_TX_CONFIRMATION_MAX_RETRIES × VITE_TX_CONFIRMATION_DELAY_MS`
- **Example**: `15` (22.5 s at the default 1 500 ms delay)

### `VITE_TX_CONFIRMATION_DELAY_MS`
- **Purpose**: Milliseconds to wait between each `waitForTransaction` confirmation poll attempt. Increase to reduce RPC traffic on slow networks; decrease to confirm faster in controlled environments.
- **Required/Optional**: Optional. Defaults to `1500`.
- **Clamping**: Values outside `[100, 30000]` are clamped to prevent instant hammering or excessively long pauses.
- **Format**: Positive integer in the range `[100, 30000]`.
- **Maximum total wait**: ≈ `VITE_TX_CONFIRMATION_MAX_RETRIES × VITE_TX_CONFIRMATION_DELAY_MS`
- **Example**: `1500`

---

## API Service Configuration

### `VITE_API_TIMEOUT_MS`
- **Purpose**: Request timeout in milliseconds for API service calls (streams, newsletter). If a request does not complete within this time, it is aborted and a timeout error is thrown.
- **Required/Optional**: Optional. Defaults to `10000`.
- **Format**: Positive integer. Use `0` or `Infinity` to disable timeout.
- **Example**: `10000`

### `VITE_FETCH_MAX_RETRIES`
- **Purpose**: Maximum number of retry attempts on transient network errors for API requests. Timeouts and caller aborts are NOT retried.
- **Required/Optional**: Optional. Defaults to `3`.
- **Format**: Non-negative integer.
- **Example**: `3`

### `VITE_FETCH_INITIAL_DELAY_MS`
- **Purpose**: Initial delay in milliseconds before the first retry attempt. Subsequent retries use exponential backoff (capped at 8000ms).
- **Required/Optional**: Optional. Defaults to `500`.
- **Format**: Non-negative integer.
- **Example**: `500`

### `VITE_FETCH_JITTER_RATIO`
- **Purpose**: Deterministic jitter ratio applied to retry delays. The same request path and attempt always produce the same delay, keeping tests stable.
- **Required/Optional**: Optional. Defaults to `0.2`.
- **Format**: Floating-point number between 0 and 1.
- **Example**: `0.2`

---

## Logging Configuration

### `VITE_LOG_LEVEL`
- **Purpose**: Minimum log level for client-side logging. Falls back to `error` in production builds and `debug` in development builds.
- **Required/Optional**: Optional.
- **Format**: One of: `debug`, `info`, `warn`, `error`.
- **Example**: `warn`

---

## Additional Runtime Tuning

### `VITE_TX_BASE_FEE`
- **Purpose**: Base fee in stroops for Stellar transactions.
- **Required/Optional**: Optional. Defaults to `100`.
- **Format**: Positive integer.
- **Example**: `100`

### `VITE_TX_POLL_DEADLINE_MS`
- **Purpose**: Wall-clock ceiling in milliseconds for a single transaction-status polling run, measured from the first attempt. Independent of `VITE_TX_POLL_MAX_ATTEMPTS` — because `VITE_TX_POLL_BACKOFF_FACTOR` grows the delay between attempts, attempt count alone does not reliably bound real time. Once this deadline (or `VITE_TX_POLL_MAX_ATTEMPTS`) is reached without confirmation, the transaction is reported as indeterminate, not failed.
- **Required/Optional**: Optional. Defaults to `30000`.
- **Format**: Positive integer greater than or equal to `1`.
- **Example**: `30000`

### `VITE_WALLET_WATCH_INTERVAL_MS`
- **Purpose**: How often (in milliseconds) the wallet watcher polls Freighter for account changes.
- **Required/Optional**: Optional. Defaults to `2000`.
- **Format**: Positive integer greater than or equal to `500` (values below are clamped up). Increase on slow networks or in CI.
- **Example**: `2000`

---

## Embed Widget Framing Trust

### `VITE_EMBED_ALLOWED_ORIGINS`
- **Purpose**: Comma-separated list of origins allowed to frame `/embed/streams/*`. The widget only renders balances, progress, and timeline figures when the framing page's origin is in this list; otherwise it degrades to a figure-free state. This mirrors the server-side `frame-ancestors` CSP allowlist and should be kept in sync with it.
- **Required/Optional**: Optional. When unset, framed embeds fail closed (degraded).
- **Format**: Comma-separated absolute origins (no paths, no trailing slash).
- **Example**: `https://app.example.com,https://partner.example.com`

---

## Test-only Flags

> [!WARNING]
> **DO NOT SET THESE IN PRODUCTION**
> 
> The following variables are exclusively for test environments. Setting them in production can bypass security controls or introduce test-only behavior.

### `VITE_E2E`
- **Purpose**: Signals that the app is running under Playwright e2e tests. Guards consume this to allow wallet-gated flows without browser wallet extensions.
- **Required/Optional**: Test-only. Never set in production.
- **Format**: Must be exactly `true` to enable.
- **Example**: `true`

### `VITE_E2E_FORCE_SHARE_FAILURE`
- **Purpose**: Forces share/copy operations to fail in development mode for e2e testing error paths. Only active when both `VITE_E2E_FORCE_SHARE_FAILURE` is set AND the build is in DEV mode.
- **Required/Optional**: Test-only. Never set in production. Ignored in production builds.
- **Format**: Boolean-equivalent string: `true` or `1` resolves to true.
- **Example**: `true`
