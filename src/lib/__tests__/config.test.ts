import { describe, expect, it } from "vitest";
import {
  createConfig,
  describeConfigForLog,
  getNetworkExplorerPath,
  getNetworkLabel,
  getNetworkPassphrase,
  isE2EEnabled,
  parseBooleanFlag,
  validateUrl,
  validateContractId,
} from "../config";

function env(overrides: Partial<ImportMetaEnv> = {}): ImportMetaEnv {
  return {
    VITE_NETWORK: "TESTNET",
    VITE_USE_MOCKS: "true",
    ...overrides,
  } as ImportMetaEnv;
}

describe("config", () => {
  it("defaults to TESTNET and exposes the testnet passphrase", () => {
    const config = createConfig(env());

    expect(config.network).toBe("TESTNET");
    expect(config.networkLabel).toBe("Testnet");
    expect(config.networkPassphrase).toBe("Test SDF Network ; September 2015");
  });

  it("reads public env values without coercing empty strings into values", () => {
    const config = createConfig(
      env({
        VITE_API_URL: "https://api.example.test",
        VITE_NETWORK: "PUBLIC",
        VITE_RPC_URL: " ",
        VITE_STREAM_CONTRACT_ID: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
        VITE_USE_MOCKS: "true",
      }),
    );

    expect(config.apiUrl).toBe("https://api.example.test");
    expect(config.network).toBe("PUBLIC");
    expect(config.networkLabel).toBe("Public Network (Mainnet)");
    expect(config.rpcUrl).toBeNull();
    expect(config.streamContractId).toBe("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4");
    expect(config.useMocks).toBe(true);
  });

  it("rejects unsupported networks", () => {
    expect(() => createConfig(env({ VITE_NETWORK: "devnet" }))).toThrow(
      /VITE_NETWORK/,
    );
  });

  it("accepts FUTURENET and exposes its label, passphrase, and explorer path", () => {
    const config = createConfig(env({ VITE_NETWORK: "futurenet" }));

    expect(config.network).toBe("FUTURENET");
    expect(config.networkLabel).toBe("Futurenet");
    expect(config.networkPassphrase).toBe("Test SDF Future Network ; October 2022");
    expect(getNetworkExplorerPath("FUTURENET")).toBe("futurenet");
  });

  it("requires VITE_NETWORK_PASSPHRASE for STANDALONE and honors the custom passphrase", () => {
    expect(() =>
      createConfig(
        env({
          VITE_NETWORK: "STANDALONE",
          VITE_NETWORK_PASSPHRASE: "",
        }),
      ),
    ).toThrow(/VITE_NETWORK_PASSPHRASE/);

    const config = createConfig(
      env({
        VITE_NETWORK: "STANDALONE",
        VITE_NETWORK_PASSPHRASE: "Local Quickstart ; 2026",
        VITE_RPC_URL: "http://localhost:8000/soroban/rpc",
        DEV: true,
      }),
    );

    expect(config.network).toBe("STANDALONE");
    expect(config.networkLabel).toBe("Standalone (Local)");
    expect(config.networkPassphrase).toBe("Local Quickstart ; 2026");
    expect(getNetworkExplorerPath("STANDALONE")).toBeNull();
  });

  it("allows http://localhost RPC in DEV only and requires HTTPS in production", () => {
    const devConfig = createConfig(
      env({
        VITE_NETWORK: "STANDALONE",
        VITE_NETWORK_PASSPHRASE: "Standalone Network ; February 2017",
        VITE_RPC_URL: "http://localhost:8000/soroban/rpc",
        DEV: true,
        PROD: false,
      }),
    );
    expect(devConfig.rpcUrl).toBe("http://localhost:8000/soroban/rpc");

    expect(() =>
      createConfig(
        env({
          VITE_NETWORK: "STANDALONE",
          VITE_NETWORK_PASSPHRASE: "Standalone Network ; February 2017",
          VITE_RPC_URL: "http://localhost:8000/soroban/rpc",
          DEV: false,
          PROD: true,
        }),
      ),
    ).toThrow(/HTTPS in production/);
  });

  it("exposes the E2E flag without components reading import.meta.env", () => {
    expect(isE2EEnabled({ VITE_E2E: "true" } as ImportMetaEnv)).toBe(true);
    expect(isE2EEnabled({ VITE_E2E: "false" } as ImportMetaEnv)).toBe(false);
    expect(isE2EEnabled({} as ImportMetaEnv)).toBe(false);
  });

  it("normalizes labels, passphrases, and boolean flags", () => {
    expect(getNetworkLabel("PUBLIC")).toBe("Public Network (Mainnet)");
    expect(getNetworkPassphrase("PUBLIC")).toBe(
      "Public Global Stellar Network ; September 2015",
    );
    expect(getNetworkExplorerPath("PUBLIC")).toBe("public");
    expect(getNetworkExplorerPath("TESTNET")).toBe("testnet");
    expect(parseBooleanFlag("1")).toBe(true);
    expect(parseBooleanFlag("false")).toBe(false);
  });
});

describe("validateUrl", () => {
  it("accepts https URLs", () => {
    expect(validateUrl("apiUrl", "https://api.example.com")).toBe(
      "https://api.example.com",
    );
  });

  it("accepts https URLs with paths and query strings", () => {
    expect(
      validateUrl("rpcUrl", "https://rpc.example.com/v1?key=abc"),
    ).toBe("https://rpc.example.com/v1?key=abc");
  });

  it("accepts http://localhost", () => {
    expect(validateUrl("rpcUrl", "http://localhost:8000")).toBe(
      "http://localhost:8000",
    );
  });

  it("accepts http://127.0.0.1", () => {
    expect(validateUrl("apiUrl", "http://127.0.0.1:3000/api")).toBe(
      "http://127.0.0.1:3000/api",
    );
  });

  it("trims surrounding whitespace before validating", () => {
    expect(validateUrl("apiUrl", "  https://api.example.com  ")).toBe(
      "https://api.example.com",
    );
  });

  it("rejects a plain non-URL string", () => {
    const result = validateUrl("apiUrl", "not-a-url");
    expect(result).toMatchObject({
      field: "apiUrl",
      message: expect.stringContaining("not a valid URL"),
    });
  });

  it("rejects an empty-looking string (spaces only via trim)", () => {
    const result = validateUrl("apiUrl", "   ");
    expect(result).toMatchObject({ field: "apiUrl" });
  });

  it("rejects ftp:// protocol", () => {
    const result = validateUrl("rpcUrl", "ftp://files.example.com");
    expect(result).toMatchObject({
      field: "rpcUrl",
      message: expect.stringContaining("ftp:"),
    });
  });

  it("rejects javascript: protocol", () => {
    const result = validateUrl("apiUrl", "javascript:alert(1)");
    expect(result).toMatchObject({
      field: "apiUrl",
      message: expect.stringContaining("javascript:"),
    });
  });

  it("rejects data: protocol", () => {
    const result = validateUrl("rpcUrl", "data:text/html,<h1>hi</h1>");
    expect(result).toMatchObject({
      field: "rpcUrl",
      message: expect.stringContaining("data:"),
    });
  });

  it("rejects http:// for non-local hosts", () => {
    const result = validateUrl("apiUrl", "http://api.example.com");
    expect(result).toMatchObject({
      field: "apiUrl",
      message: expect.stringContaining("http:"),
    });
  });

  it("includes the field name in the error message", () => {
    const result = validateUrl("rpcUrl", "garbage");
    expect(result).toMatchObject({
      field: "rpcUrl",
      message: expect.stringContaining("rpcUrl"),
    });
  });
});

describe("createConfig URL validation", () => {
  it("leaves apiUrl and rpcUrl null when unset", () => {
    const config = createConfig(env());
    expect(config.apiUrl).toBeNull();
    expect(config.rpcUrl).toBeNull();
  });

  it("throws for a malformed apiUrl", () => {
    expect(() =>
      createConfig(env({ VITE_API_URL: "not-a-url" })),
    ).toThrow(/apiUrl/);
  });

  it("throws for a malformed rpcUrl", () => {
    expect(() =>
      createConfig(env({ VITE_RPC_URL: "garbage" })),
    ).toThrow(/rpcUrl/);
  });

  it("throws for a disallowed protocol on apiUrl", () => {
    expect(() =>
      createConfig(env({ VITE_API_URL: "ftp://files.example.com" })),
    ).toThrow(/apiUrl/);
  });

  it("throws for http:// rpcUrl on a non-local host", () => {
    expect(() =>
      createConfig(env({ VITE_RPC_URL: "http://rpc.example.com" })),
    ).toThrow(/rpcUrl/);
  });

  it("throws for javascript: injection in apiUrl", () => {
    expect(() =>
      createConfig(env({ VITE_API_URL: "javascript:alert(1)" })),
    ).toThrow(/apiUrl/);
  });

  it("accumulates errors from both fields in one throw", () => {
    expect(() =>
      createConfig(
        env({ VITE_API_URL: "bad-api", VITE_RPC_URL: "bad-rpc" }),
      ),
    ).toThrow(/apiUrl.*rpcUrl|rpcUrl.*apiUrl/);
  });

  it("accepts https apiUrl and rpcUrl", () => {
    const config = createConfig(
      env({
        VITE_API_URL: "https://api.example.com",
        VITE_RPC_URL: "https://rpc.example.com",
      }),
    );
    expect(config.apiUrl).toBe("https://api.example.com");
    expect(config.rpcUrl).toBe("https://rpc.example.com");
  });

  it("accepts http localhost for rpcUrl", () => {
    const config = createConfig(
      env({ VITE_RPC_URL: "http://localhost:8000" }),
    );
    expect(config.rpcUrl).toBe("http://localhost:8000");
  });
});

describe("validateContractId", () => {
  const VALID_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

  it("accepts a valid 56-char Stellar contract ID starting with C", () => {
    expect(validateContractId("streamContractId", VALID_ID)).toBe(VALID_ID);
  });

  it("trims surrounding whitespace before validating", () => {
    expect(validateContractId("streamContractId", `  ${VALID_ID}  `)).toBe(VALID_ID);
  });

  it("rejects a too-short string", () => {
    const result = validateContractId("streamContractId", "CCONTRACT");
    expect(result).toMatchObject({ field: "streamContractId" });
  });

  it("rejects a string not starting with C", () => {
    const result = validateContractId("streamContractId", "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4");
    expect(result).toMatchObject({ field: "streamContractId" });
  });

  it("rejects a string with invalid base-32 characters", () => {
    const result = validateContractId("streamContractId", "C0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4");
    expect(result).toMatchObject({ field: "streamContractId" });
  });

  it("includes a helpful message with expected format", () => {
    const result = validateContractId("streamContractId", "bad-id") as { message: string };
    expect(result.message).toMatch(/Strkey/i);
  });
});

describe("createConfig contract ID validation", () => {  it("leaves streamContractId null when unset", () => {
    const config = createConfig(env());
    expect(config.streamContractId).toBeNull();
  });

  describe("strict live configuration", () => {
    it("rejects missing live RPC and contract settings", () => {
      expect(() =>
        createConfig({ VITE_NETWORK: "PUBLIC", VITE_USE_MOCKS: "false" } as ImportMetaEnv),
      ).toThrow(/VITE_RPC_URL.*VITE_STREAM_CONTRACT_ID|VITE_STREAM_CONTRACT_ID.*VITE_RPC_URL/);
    });

    it("allows demo mode without wallet or network settings", () => {
      const config = createConfig({ VITE_DEMO_MODE: "true" } as ImportMetaEnv);
      expect(config.demoMode).toBe(true);
      expect(config.network).toBe("TESTNET");
    });

    it("rejects conflicting RPC and network settings", () => {
      expect(() =>
        createConfig({
          VITE_NETWORK: "PUBLIC",
          VITE_RPC_URL: "https://soroban-testnet.stellar.org",
          VITE_STREAM_CONTRACT_ID: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
          VITE_USE_MOCKS: "false",
        } as ImportMetaEnv),
      ).toThrow(/different Stellar network/);

      expect(() =>
        createConfig({
          VITE_NETWORK: "TESTNET",
          VITE_RPC_URL: "https://rpc-futurenet.stellar.org",
          VITE_STREAM_CONTRACT_ID: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
          VITE_USE_MOCKS: "false",
        } as ImportMetaEnv),
      ).toThrow(/different Stellar network/);

      expect(() =>
        createConfig({
          VITE_NETWORK: "FUTURENET",
          VITE_RPC_URL: "https://soroban-testnet.stellar.org",
          VITE_STREAM_CONTRACT_ID: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
          VITE_USE_MOCKS: "false",
        } as ImportMetaEnv),
      ).toThrow(/different Stellar network/);
    });

    it("rejects malformed boolean flags", () => {
      expect(() =>
        createConfig(env({ VITE_DEMO_MODE: "yes" })),
      ).toThrow(/VITE_DEMO_MODE/);
    });
  });

  it("accepts a valid contract ID", () => {
    const config = createConfig(env({ VITE_STREAM_CONTRACT_ID: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4" }));
    expect(config.streamContractId).toBe("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4");
  });

  it("throws for a malformed contract ID", () => {
    expect(() =>
      createConfig(env({ VITE_STREAM_CONTRACT_ID: "CCONTRACT" })),
    ).toThrow(/streamContractId/);
  });

  it("accumulates contract ID error alongside URL errors", () => {
    expect(() =>
      createConfig(env({ VITE_API_URL: "bad-url", VITE_STREAM_CONTRACT_ID: "bad-id" })),
    ).toThrow(/apiUrl.*streamContractId|streamContractId.*apiUrl/);
  });
});

describe("describeConfigForLog", () => {
  const VALID_CONTRACT_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

  function configWith(overrides: Partial<ImportMetaEnv> = {}) {
    return createConfig({
      VITE_NETWORK: "TESTNET",
      VITE_USE_MOCKS: "true",
      ...overrides,
    } as ImportMetaEnv);
  }

  it("includes network, demoMode, and useMocks", () => {
    const summary = describeConfigForLog(configWith());
    expect(summary).toEqual({ network: "TESTNET", demoMode: false, useMocks: true });
  });

  it("never includes rpcUrl", () => {
    const summary = describeConfigForLog(
      configWith({ VITE_RPC_URL: "https://rpc.example.com" }),
    );
    expect(summary).not.toHaveProperty("rpcUrl");
  });

  it("never includes apiUrl", () => {
    const summary = describeConfigForLog(
      configWith({ VITE_API_URL: "https://api.example.com" }),
    );
    expect(summary).not.toHaveProperty("apiUrl");
  });

  it("never includes streamContractId", () => {
    const summary = describeConfigForLog(
      configWith({ VITE_STREAM_CONTRACT_ID: VALID_CONTRACT_ID }),
    );
    expect(summary).not.toHaveProperty("streamContractId");
  });

  it("never includes networkPassphrase", () => {
    const summary = describeConfigForLog(configWith());
    expect(summary).not.toHaveProperty("networkPassphrase");
  });

  it("never includes networkLabel", () => {
    const summary = describeConfigForLog(configWith());
    expect(summary).not.toHaveProperty("networkLabel");
  });

  it("reflects demoMode: true when set", () => {
    const summary = describeConfigForLog(configWith({ VITE_DEMO_MODE: "true" }));
    expect(summary.demoMode).toBe(true);
  });

  it("reflects useMocks: false when unset", () => {
    const summary = describeConfigForLog(configWith({ VITE_USE_MOCKS: "false" }));
    expect(summary.useMocks).toBe(false);
  });

  it("has exactly three keys", () => {
    const summary = describeConfigForLog(configWith());
    expect(Object.keys(summary)).toHaveLength(3);
    expect(Object.keys(summary).sort()).toEqual(["demoMode", "network", "useMocks"]);
  });
});
