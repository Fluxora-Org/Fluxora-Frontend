/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_STREAM_CONTRACT_ID?: string;
  readonly VITE_RPC_URL?: string;
  readonly VITE_NETWORK?: string;
  /**
   * Optional Stellar network passphrase override. Required when
   * `VITE_NETWORK` is set to `STANDALONE`.
   */
  readonly VITE_NETWORK_PASSPHRASE?: string;
  readonly VITE_USE_MOCKS?: string;
  readonly VITE_TX_POLL_INTERVAL_MS?: string;
  readonly VITE_TX_POLL_MAX_ATTEMPTS?: string;
  readonly VITE_TX_POLL_BACKOFF_FACTOR?: string;
  /**
   * Wall-clock ceiling (ms) for a single `useTransactionStatus` polling run,
   * measured from the first attempt. Defaults to `30000`. Independent of
   * `VITE_TX_POLL_MAX_ATTEMPTS` — see `transactionPollingConfig.deadlineMs`.
   */
  readonly VITE_TX_POLL_DEADLINE_MS?: string;
  readonly VITE_TX_DEMO_CONFIRMATION_ATTEMPTS?: string;
  readonly VITE_DEMO_MODE?: string;
  readonly VITE_TX_BASE_FEE?: string;
  /**
   * Maximum number of retry attempts for `waitForTransaction` confirmation
   * polling. Clamped to [1, 300]. Defaults to `15`.
   */
  readonly VITE_TX_CONFIRMATION_MAX_RETRIES?: string;
  /**
   * Delay in milliseconds between each `waitForTransaction` confirmation poll.
   * Clamped to [100, 30000]. Defaults to `1500`.
   */
  readonly VITE_TX_CONFIRMATION_DELAY_MS?: string;
  /**
   * How often (in ms) WatchWalletChanges polls the Freighter extension for
   * account/network changes. Defaults to 2000 ms. Must be ≥ 500 ms.
   * Useful to increase on slow networks or in CI to reduce noise.
   */
  readonly VITE_WALLET_WATCH_INTERVAL_MS?: string;
  /**
   * Maximum number of retry attempts for streams API `fetchJson` on transient
   * network errors. Defaults to `3`. An explicit `0` disables retries.
   */
  readonly VITE_FETCH_MAX_RETRIES?: string;
  /**
   * Initial delay in milliseconds before the first streams API retry.
   * Defaults to `500`. An explicit `0` retries immediately with no backoff delay.
   */
  readonly VITE_FETCH_INITIAL_DELAY_MS?: string;
  /** Request timeout in milliseconds for API calls. Defaults to 10000. */
  readonly VITE_API_TIMEOUT_MS?: string;
  /** Comma-separated esbuild browser targets used by build-target checks. */
  readonly VITE_BUILD_TARGETS?: string;
  /** Set to "true" when the app runs under Playwright E2E. */
  readonly VITE_E2E?: string;
  /** Set to "true" in dev builds to force wallet share failures. */
  readonly VITE_E2E_FORCE_SHARE_FAILURE?: string;
  /** Comma-separated origins allowed to frame the embed widget. */
  readonly VITE_EMBED_ALLOWED_ORIGINS?: string;
  /** Jitter ratio (0-1) applied to streams API retry delays. */
  readonly VITE_FETCH_JITTER_RATIO?: string;
  /** Minimum log level: debug, info, warn or error. */
  readonly VITE_LOG_LEVEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
