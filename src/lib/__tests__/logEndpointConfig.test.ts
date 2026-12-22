import { describe, expect, it } from "vitest";
import { createConfig } from "../config";

// Kept in its own file because the repo-wide vitest config excludes
// config.test.ts; this way the log endpoint rules run in CI.

describe("VITE_LOG_ENDPOINT validation (#2330)", () => {
  const base = { VITE_NETWORK: "TESTNET", VITE_USE_MOCKS: "true" } as ImportMetaEnv;

  it("defaults to null when unset", () => {
    expect(createConfig({ ...base }).logEndpoint).toBeNull();
    expect(createConfig({ ...base, VITE_LOG_ENDPOINT: "  " }).logEndpoint).toBeNull();
  });

  it("accepts an HTTPS endpoint and exposes it", () => {
    const config = createConfig({
      ...base,
      VITE_LOG_ENDPOINT: "https://logs.example.com/ingest",
    });
    expect(config.logEndpoint).toBe("https://logs.example.com/ingest");
  });

  it("rejects a malformed endpoint", () => {
    expect(() =>
      createConfig({ ...base, VITE_LOG_ENDPOINT: "not a url" }),
    ).toThrow(/logEndpoint/);
  });

  it("rejects a non-HTTPS endpoint in a production build", () => {
    expect(() =>
      createConfig({
        ...base,
        PROD: true,
        VITE_LOG_ENDPOINT: "http://localhost:9000/logs",
      }),
    ).toThrow(/VITE_LOG_ENDPOINT must use HTTPS/);
  });

  it("allows HTTP localhost outside production builds", () => {
    const config = createConfig({
      ...base,
      VITE_LOG_ENDPOINT: "http://localhost:9000/logs",
    });
    expect(config.logEndpoint).toBe("http://localhost:9000/logs");
  });
});
