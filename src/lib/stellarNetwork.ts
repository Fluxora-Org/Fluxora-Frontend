import { Networks } from "@stellar/stellar-sdk";

export const SUPPORTED_STELLAR_NETWORKS = [
  "PUBLIC",
  "TESTNET",
  "FUTURENET",
  "STANDALONE",
] as const;

export type StellarNetwork = (typeof SUPPORTED_STELLAR_NETWORKS)[number];

export interface StellarNetworkDefinition {
  readonly passphrase: string;
  readonly label: string;
  readonly explorer: string | null;
  readonly walletNames: readonly string[];
}

/**
 * Single source of truth for supported Stellar networks.
 *
 * `walletNames` reflects the identifiers returned by Freighter's
 * `getNetwork()` (`"PUBLIC"`, `"TESTNET"`, `"FUTURENET"`, `"STANDALONE"`),
 * plus `"MAINNET"` as an alias for `"PUBLIC"`.
 *
 * `STANDALONE` defaults to `Networks.STANDALONE`, while `getNetworkPassphrase`
 * honors `VITE_NETWORK_PASSPHRASE` when configured.
 */
export const STELLAR_NETWORKS = {
  PUBLIC: {
    passphrase: Networks.PUBLIC,
    label: "Public Network (Mainnet)",
    explorer: "public",
    walletNames: ["PUBLIC", "MAINNET"],
  },
  TESTNET: {
    passphrase: Networks.TESTNET,
    label: "Testnet",
    explorer: "testnet",
    walletNames: ["TESTNET"],
  },
  FUTURENET: {
    passphrase: Networks.FUTURENET,
    label: "Futurenet",
    explorer: "futurenet",
    walletNames: ["FUTURENET"],
  },
  STANDALONE: {
    passphrase: Networks.STANDALONE,
    label: "Standalone (Local)",
    explorer: null,
    walletNames: ["STANDALONE"],
  },
} as const satisfies Record<StellarNetwork, StellarNetworkDefinition>;

export const DEFAULT_EXPECTED_NETWORK: StellarNetwork = "TESTNET";

export const NETWORK_EXPLORER_PATHS: Record<StellarNetwork, string | null> = {
  PUBLIC: STELLAR_NETWORKS.PUBLIC.explorer,
  TESTNET: STELLAR_NETWORKS.TESTNET.explorer,
  FUTURENET: STELLAR_NETWORKS.FUTURENET.explorer,
  STANDALONE: STELLAR_NETWORKS.STANDALONE.explorer,
};

/** Returns the human-readable display label for a supported Stellar network. */
export function getNetworkLabel(network: StellarNetwork): string {
  return STELLAR_NETWORKS[network].label;
}

/**
 * Returns the network passphrase from the registry.
 *
 * For `STANDALONE`, a non-empty `passphraseOverride` (or
 * `import.meta.env.VITE_NETWORK_PASSPHRASE` when omitted) overrides the
 * default `Networks.STANDALONE` passphrase.
 */
export function getNetworkPassphrase(
  network: StellarNetwork,
  passphraseOverride?: string,
): string {
  if (network === "STANDALONE") {
    const candidate =
      passphraseOverride !== undefined
        ? passphraseOverride
        : import.meta.env.VITE_NETWORK_PASSPHRASE;
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return STELLAR_NETWORKS[network].passphrase;
}

/**
 * Returns the stellar.expert explorer network path segment
 * (`"public" | "testnet" | "futurenet"`) for a given StellarNetwork, or `null`
 * when the network has no public explorer (e.g. `STANDALONE`).
 */
export function getNetworkExplorerPath(
  network: StellarNetwork = getExpectedStellarNetwork(),
): string | null {
  return STELLAR_NETWORKS[network]?.explorer ?? null;
}

/** Normalizes Freighter/import.meta network values via registry `walletNames`. */
export function normalizeStellarNetwork(
  value: string | null | undefined,
): StellarNetwork | null {
  const normalized = value?.trim().toUpperCase();
  if (!normalized) return null;

  for (const network of SUPPORTED_STELLAR_NETWORKS) {
    if (
      (STELLAR_NETWORKS[network].walletNames as readonly string[]).includes(
        normalized,
      )
    ) {
      return network;
    }
  }
  return null;
}

/**
 * Returns the Stellar network Fluxora expects wallet actions to use.
 *
 * Missing or unsupported `VITE_NETWORK` values fail closed to TESTNET, matching
 * the app's current testnet-oriented defaults.
 */
export function getExpectedStellarNetwork(
  envNetwork = import.meta.env.VITE_NETWORK,
): StellarNetwork {
  return normalizeStellarNetwork(envNetwork) ?? DEFAULT_EXPECTED_NETWORK;
}

/** Fails safe: unsupported or missing connected wallet networks are mismatches. */
export function isStellarNetworkMismatch(
  connectedNetwork: string | null | undefined,
  expectedNetwork: string = getExpectedStellarNetwork(),
): boolean {
  const normalizedConnected = normalizeStellarNetwork(connectedNetwork);
  const normalizedExpected = normalizeStellarNetwork(expectedNetwork);
  if (!normalizedConnected) return true;
  if (!normalizedExpected) return true;
  return normalizedConnected !== normalizedExpected;
}
