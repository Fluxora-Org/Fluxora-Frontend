import { describe, expect, it, vi, afterEach } from "vitest";
import { Networks } from "@stellar/stellar-sdk";
import {
  STELLAR_NETWORKS,
  SUPPORTED_STELLAR_NETWORKS,
  getExpectedStellarNetwork,
  getNetworkExplorerPath,
  getNetworkLabel,
  getNetworkPassphrase,
  isStellarNetworkMismatch,
  normalizeStellarNetwork,
} from "../stellarNetwork";

describe("STELLAR_NETWORKS registry", () => {
  it("defines passphrase, label, explorer path, and walletNames for every supported network", () => {
    expect(SUPPORTED_STELLAR_NETWORKS).toEqual([
      "PUBLIC",
      "TESTNET",
      "FUTURENET",
      "STANDALONE",
    ]);

    expect(STELLAR_NETWORKS.PUBLIC).toEqual({
      passphrase: Networks.PUBLIC,
      label: "Public Network (Mainnet)",
      explorer: "public",
      walletNames: ["PUBLIC", "MAINNET"],
    });
    expect(STELLAR_NETWORKS.TESTNET).toEqual({
      passphrase: Networks.TESTNET,
      label: "Testnet",
      explorer: "testnet",
      walletNames: ["TESTNET"],
    });
    expect(STELLAR_NETWORKS.FUTURENET).toEqual({
      passphrase: Networks.FUTURENET,
      label: "Futurenet",
      explorer: "futurenet",
      walletNames: ["FUTURENET"],
    });
    expect(STELLAR_NETWORKS.STANDALONE).toEqual({
      passphrase: Networks.STANDALONE,
      label: "Standalone (Local)",
      explorer: null,
      walletNames: ["STANDALONE"],
    });
  });

  it("exposes labels via getNetworkLabel", () => {
    expect(getNetworkLabel("PUBLIC")).toBe("Public Network (Mainnet)");
    expect(getNetworkLabel("TESTNET")).toBe("Testnet");
    expect(getNetworkLabel("FUTURENET")).toBe("Futurenet");
    expect(getNetworkLabel("STANDALONE")).toBe("Standalone (Local)");
  });

  it("resolves passphrases via getNetworkPassphrase including STANDALONE override", () => {
    expect(getNetworkPassphrase("PUBLIC")).toBe(Networks.PUBLIC);
    expect(getNetworkPassphrase("TESTNET")).toBe(Networks.TESTNET);
    expect(getNetworkPassphrase("FUTURENET")).toBe(Networks.FUTURENET);
    expect(getNetworkPassphrase("STANDALONE", "")).toBe(Networks.STANDALONE);
    expect(getNetworkPassphrase("STANDALONE", "Custom Local Network ; 2026")).toBe(
      "Custom Local Network ; 2026",
    );
  });
});

describe("normalizeStellarNetwork", () => {
  it("should normalize supported network names and wallet aliases case-insensitively", () => {
    expect(normalizeStellarNetwork("public")).toBe("PUBLIC");
    expect(normalizeStellarNetwork("PUBLIC")).toBe("PUBLIC");
    expect(normalizeStellarNetwork("MAINNET")).toBe("PUBLIC");
    expect(normalizeStellarNetwork("mainnet")).toBe("PUBLIC");
    expect(normalizeStellarNetwork("testnet")).toBe("TESTNET");
    expect(normalizeStellarNetwork("TESTNET")).toBe("TESTNET");
    expect(normalizeStellarNetwork("futurenet")).toBe("FUTURENET");
    expect(normalizeStellarNetwork("FUTURENET")).toBe("FUTURENET");
    expect(normalizeStellarNetwork("standalone")).toBe("STANDALONE");
    expect(normalizeStellarNetwork("STANDALONE")).toBe("STANDALONE");
    expect(normalizeStellarNetwork("tEsTnEt")).toBe("TESTNET");
    expect(normalizeStellarNetwork("PuBlIc")).toBe("PUBLIC");
  });

  it("should handle and trim surrounding whitespace", () => {
    expect(normalizeStellarNetwork("  public  ")).toBe("PUBLIC");
    expect(normalizeStellarNetwork("\ntestnet\r\n")).toBe("TESTNET");
    expect(normalizeStellarNetwork("\tFUTURENET\t")).toBe("FUTURENET");
    expect(normalizeStellarNetwork(" STANDALONE ")).toBe("STANDALONE");
  });

  it("should return null for unsupported stellar network values", () => {
    expect(normalizeStellarNetwork("DEVNET")).toBeNull();
    expect(normalizeStellarNetwork("SANDBOX")).toBeNull();
    expect(normalizeStellarNetwork("random_value")).toBeNull();
  });

  it("should return null for null, undefined, or empty string inputs", () => {
    expect(normalizeStellarNetwork(null)).toBeNull();
    expect(normalizeStellarNetwork(undefined)).toBeNull();
    expect(normalizeStellarNetwork("")).toBeNull();
    expect(normalizeStellarNetwork("   ")).toBeNull();
  });
});

describe("getExpectedStellarNetwork", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("should return the network for a valid env value passed directly", () => {
    expect(getExpectedStellarNetwork("PUBLIC")).toBe("PUBLIC");
    expect(getExpectedStellarNetwork("TESTNET")).toBe("TESTNET");
    expect(getExpectedStellarNetwork("FUTURENET")).toBe("FUTURENET");
    expect(getExpectedStellarNetwork("STANDALONE")).toBe("STANDALONE");
  });

  it("should fall back to TESTNET for an unsupported env value passed directly", () => {
    expect(getExpectedStellarNetwork("DEVNET")).toBe("TESTNET");
    expect(getExpectedStellarNetwork("random")).toBe("TESTNET");
  });

  it("should fall back to TESTNET for a missing env value (null/undefined) passed directly", () => {
    expect(getExpectedStellarNetwork(undefined)).toBe("TESTNET");
    expect(getExpectedStellarNetwork(null as any)).toBe("TESTNET");
  });

  it("should resolve the expected network correctly using stubbed environment variable VITE_NETWORK", () => {
    vi.stubEnv("VITE_NETWORK", "PUBLIC");
    expect(getExpectedStellarNetwork()).toBe("PUBLIC");

    vi.stubEnv("VITE_NETWORK", "TESTNET");
    expect(getExpectedStellarNetwork()).toBe("TESTNET");

    vi.stubEnv("VITE_NETWORK", "FUTURENET");
    expect(getExpectedStellarNetwork()).toBe("FUTURENET");

    vi.stubEnv("VITE_NETWORK", "STANDALONE");
    expect(getExpectedStellarNetwork()).toBe("STANDALONE");
  });

  it("should fall back to TESTNET when VITE_NETWORK is unsupported", () => {
    vi.stubEnv("VITE_NETWORK", "DEVNET");
    expect(getExpectedStellarNetwork()).toBe("TESTNET");

    vi.stubEnv("VITE_NETWORK", "INVALID_ENV_VALUE");
    expect(getExpectedStellarNetwork()).toBe("TESTNET");
  });

  it("should fall back to TESTNET when VITE_NETWORK is missing/empty", () => {
    vi.stubEnv("VITE_NETWORK", "");
    expect(getExpectedStellarNetwork()).toBe("TESTNET");

    // Default when env is not stubbed or undefined
    vi.stubEnv("VITE_NETWORK", undefined as any);
    expect(getExpectedStellarNetwork()).toBe("TESTNET");
  });
});

describe("isStellarNetworkMismatch", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("should return false for matching valid networks", () => {
    expect(isStellarNetworkMismatch("PUBLIC", "PUBLIC")).toBe(false);
    expect(isStellarNetworkMismatch("MAINNET", "PUBLIC")).toBe(false);
    expect(isStellarNetworkMismatch("TESTNET", "TESTNET")).toBe(false);
    expect(isStellarNetworkMismatch("FUTURENET", "FUTURENET")).toBe(false);
    expect(isStellarNetworkMismatch("STANDALONE", "STANDALONE")).toBe(false);
    // Case/whitespace normalization
    expect(isStellarNetworkMismatch("  public  ", "PUBLIC")).toBe(false);
    expect(isStellarNetworkMismatch("TESTNET", "  testnet  ")).toBe(false);
    expect(isStellarNetworkMismatch("testnet", "TESTNET")).toBe(false);
  });

  it("should return true for mismatched-but-both-valid networks", () => {
    expect(isStellarNetworkMismatch("PUBLIC", "TESTNET")).toBe(true);
    expect(isStellarNetworkMismatch("TESTNET", "PUBLIC")).toBe(true);
    expect(isStellarNetworkMismatch("FUTURENET", "TESTNET")).toBe(true);
    expect(isStellarNetworkMismatch("STANDALONE", "PUBLIC")).toBe(true);
  });

  it("should report a mismatch (return true) when the connected network is unsupported or missing (fail-closed)", () => {
    expect(isStellarNetworkMismatch("DEVNET", "TESTNET")).toBe(true);
    expect(isStellarNetworkMismatch("SANDBOX", "PUBLIC")).toBe(true);
    expect(isStellarNetworkMismatch(undefined, "TESTNET")).toBe(true);
    expect(isStellarNetworkMismatch(null, "TESTNET")).toBe(true);
    expect(isStellarNetworkMismatch("", "TESTNET")).toBe(true);
    expect(isStellarNetworkMismatch("   ", "TESTNET")).toBe(true);
  });

  it("should report a mismatch (return true) when the expected network is unsupported or missing explicitly", () => {
    expect(isStellarNetworkMismatch("TESTNET", "DEVNET")).toBe(true);
    expect(isStellarNetworkMismatch("PUBLIC", "SANDBOX")).toBe(true);
    expect(isStellarNetworkMismatch("PUBLIC", null as any)).toBe(true);
    expect(isStellarNetworkMismatch("TESTNET", "")).toBe(true);
    expect(isStellarNetworkMismatch("TESTNET", "   ")).toBe(true);
  });

  it("should use the default expected network when second argument is undefined/omitted", () => {
    vi.stubEnv("VITE_NETWORK", "TESTNET");
    expect(isStellarNetworkMismatch("TESTNET", undefined)).toBe(false);
    expect(isStellarNetworkMismatch("TESTNET")).toBe(false);
    expect(isStellarNetworkMismatch("PUBLIC", undefined)).toBe(true);
    expect(isStellarNetworkMismatch("PUBLIC")).toBe(true);

    vi.stubEnv("VITE_NETWORK", "PUBLIC");
    expect(isStellarNetworkMismatch("PUBLIC", undefined)).toBe(false);
    expect(isStellarNetworkMismatch("PUBLIC")).toBe(false);
    expect(isStellarNetworkMismatch("TESTNET", undefined)).toBe(true);
    expect(isStellarNetworkMismatch("TESTNET")).toBe(true);
  });
});

describe("getNetworkExplorerPath", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("should map networks to explorer path segments and null for STANDALONE", () => {
    expect(getNetworkExplorerPath("PUBLIC")).toBe("public");
    expect(getNetworkExplorerPath("TESTNET")).toBe("testnet");
    expect(getNetworkExplorerPath("FUTURENET")).toBe("futurenet");
    expect(getNetworkExplorerPath("STANDALONE")).toBeNull();
  });

  it("should fall back to expected network when called without arguments", () => {
    vi.stubEnv("VITE_NETWORK", "PUBLIC");
    expect(getNetworkExplorerPath()).toBe("public");

    vi.stubEnv("VITE_NETWORK", "TESTNET");
    expect(getNetworkExplorerPath()).toBe("testnet");

    vi.stubEnv("VITE_NETWORK", "FUTURENET");
    expect(getNetworkExplorerPath()).toBe("futurenet");

    vi.stubEnv("VITE_NETWORK", "STANDALONE");
    expect(getNetworkExplorerPath()).toBeNull();
  });
});
