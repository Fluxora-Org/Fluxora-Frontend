import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAddress,
  getNetwork,
  isConnected,
  WatchWalletChanges,
} from "@stellar/freighter-api";

vi.unmock("../Walletcontext");

import { WalletProvider, useWallet } from "../Walletcontext";
import {
  BackendSessionProvider,
  useBackendSession,
} from "../BackendSessionProvider";
import { clearSession, getSessionState } from "../../../lib/api/session";
import { fetchJson } from "../../../lib/api/streamsService";

vi.mock("@stellar/freighter-api", () => ({
  isConnected: vi.fn(),
  isAllowed: vi.fn(),
  getAddress: vi.fn(),
  getNetwork: vi.fn(),
  requestAccess: vi.fn(),
  signTransaction: vi.fn(),
  WatchWalletChanges: vi.fn(),
}));

const ACCOUNT_A =
  "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN";
const ACCOUNT_B =
  "GAFTAVL2T7COSDRTLB62FR7MCE3FXAFFZLXRIOK6QOUM34QXHRQYMVIT";

function makeJwt(payload: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value))
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.signature`;
}

function sessionResponse(
  token: string,
  address: string,
  role: "viewer" | "operator",
): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data: { token, user: { address, role } },
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function dataResponse(data: unknown): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function SessionProbe() {
  const wallet = useWallet();
  const session = useBackendSession();

  return (
    <>
      <output data-testid="session">
        {JSON.stringify({
          status: session.status,
          token: session.token,
          role: session.role,
          requestedRole: session.requestedRole,
          error: session.error,
          retryAfterSeconds: session.retryAfterSeconds,
        })}
      </output>
      <button type="button" onClick={() => wallet.connect(ACCOUNT_A, "TESTNET")}>
        connect-a
      </button>
      <button type="button" onClick={() => wallet.connect(ACCOUNT_B, "TESTNET")}>
        connect-b
      </button>
      <button type="button" onClick={() => wallet.connect(ACCOUNT_A, "PUBLIC")}>
        switch-network
      </button>
      <button type="button" onClick={() => wallet.disconnect()}>
        disconnect
      </button>
      <button type="button" onClick={() => session.setRequestedRole("operator")}>
        request-operator
      </button>
      <button type="button" onClick={() => session.setRequestedRole("viewer")}>
        request-viewer
      </button>
    </>
  );
}

function renderProviders() {
  return render(
    <WalletProvider>
      <BackendSessionProvider>
        <SessionProbe />
      </BackendSessionProvider>
    </WalletProvider>,
  );
}

function readSession() {
  return JSON.parse(screen.getByTestId("session").textContent ?? "{}");
}

describe("BackendSessionProvider", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let sessionRequests: Array<{ address: string; role: string; token: string }>;
  let sequence: number;

  beforeEach(() => {
    clearSession();
    sequence = 0;
    sessionRequests = [];
    vi.clearAllMocks();
    vi.mocked(isConnected).mockResolvedValue({ isConnected: false });
    vi.mocked(getAddress).mockResolvedValue({ address: "" });
    vi.mocked(getNetwork).mockResolvedValue({
      network: "",
      networkPassphrase: "",
    });
    vi.mocked(WatchWalletChanges).mockImplementation(
      function MockWatchWalletChanges() {
        return {
          watch: vi.fn(),
          stop: vi.fn(),
        };
      } as unknown as typeof WatchWalletChanges,
    );

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/auth/session")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          address: string;
          role: "viewer" | "operator";
        };
        sequence += 1;
        const token = makeJwt({
          address: body.address,
          seq: sequence,
          exp: 1_900_000_000,
        });
        sessionRequests.push({ ...body, token });
        return sessionResponse(token, body.address, body.role);
      }
      return dataResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    clearSession();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("creates a viewer session when the wallet connects and clears it on disconnect", async () => {
    renderProviders();

    fireEvent.click(screen.getByRole("button", { name: "connect-a" }));

    await waitFor(() =>
      expect(readSession()).toMatchObject({
        status: "authenticated",
        role: "viewer",
        requestedRole: "viewer",
        token: sessionRequests[0]?.token,
      }),
    );
    expect(sessionRequests).toHaveLength(1);
    expect(sessionRequests[0]).toMatchObject({
      address: ACCOUNT_A,
      role: "viewer",
    });

    fireEvent.click(screen.getByRole("button", { name: "disconnect" }));

    await waitFor(() =>
      expect(readSession()).toMatchObject({
        status: "idle",
        token: null,
        role: null,
      }),
    );
    expect(getSessionState().token).toBeNull();
  });

  it("requests operator only after the explicit toggle and exposes the granted role", async () => {
    fetchMock.mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/auth/session")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            address: string;
            role: "viewer" | "operator";
          };
          sequence += 1;
          const token = makeJwt({
            address: body.address,
            seq: sequence,
            exp: 1_900_000_000,
          });
          sessionRequests.push({ ...body, token });
          // Backend can downgrade the requested role; the provider must show
          // what was actually granted.
          return sessionResponse(token, body.address, "viewer");
        }
        return dataResponse({ ok: true });
      },
    );

    renderProviders();
    fireEvent.click(screen.getByRole("button", { name: "connect-a" }));
    await waitFor(() => expect(readSession().status).toBe("authenticated"));

    fireEvent.click(screen.getByRole("button", { name: "request-operator" }));
    await waitFor(() => expect(sessionRequests).toHaveLength(2));
    expect(sessionRequests[1]).toMatchObject({
      address: ACCOUNT_A,
      role: "operator",
    });
    await waitFor(() =>
      expect(readSession()).toMatchObject({
        status: "authenticated",
        requestedRole: "operator",
        role: "viewer",
      }),
    );
  });

  it("clears the old token and aborts its requests on account switch", async () => {
    let pendingSignal: AbortSignal | undefined;
    let capturedHeaders: HeadersInit | undefined;
    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/auth/session")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            address: string;
            role: "viewer" | "operator";
          };
          sequence += 1;
          const token = makeJwt({
            address: body.address,
            seq: sequence,
            exp: 1_900_000_000,
          });
          sessionRequests.push({ ...body, token });
          return Promise.resolve(sessionResponse(token, body.address, body.role));
        }
        if (url.endsWith("/streams/after")) {
          capturedHeaders = init?.headers;
          return Promise.resolve(dataResponse({ ok: true }));
        }
        return new Promise<Response>((_resolve, reject) => {
          pendingSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      },
    );

    renderProviders();
    fireEvent.click(screen.getByRole("button", { name: "connect-a" }));
    await waitFor(() =>
      expect(readSession()).toMatchObject({
        status: "authenticated",
        token: sessionRequests[0]?.token,
      }),
    );

    const oldRequest = fetchJson("/streams", undefined, {
      maxRetries: 0,
      timeoutMs: 0,
    });
    expect(pendingSignal).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "connect-b" }));
    await expect(oldRequest).rejects.toMatchObject({ name: "AbortError" });
    expect(pendingSignal?.aborted).toBe(true);

    await waitFor(() =>
      expect(sessionRequests).toHaveLength(2),
    );
    await waitFor(() =>
      expect(readSession()).toMatchObject({
        status: "authenticated",
        token: sessionRequests[1]?.token,
      }),
    );
    expect(sessionRequests[1]).toMatchObject({
      address: ACCOUNT_B,
      role: "viewer",
    });

    await fetchJson("/streams/after", undefined, {
      maxRetries: 0,
      timeoutMs: 0,
    });
    expect(capturedHeaders).toMatchObject({
      Authorization: `Bearer ${sessionRequests[1]?.token}`,
    });
    expect(capturedHeaders).not.toMatchObject({
      Authorization: `Bearer ${sessionRequests[0]?.token}`,
    });
  });

  it("clears and re-establishes the session when the wallet network changes", async () => {
    renderProviders();
    fireEvent.click(screen.getByRole("button", { name: "connect-a" }));
    await waitFor(() => expect(sessionRequests).toHaveLength(1));
    const firstToken = sessionRequests[0]?.token;

    fireEvent.click(screen.getByRole("button", { name: "switch-network" }));

    await waitFor(() => expect(sessionRequests).toHaveLength(2));
    expect(sessionRequests[1]).toMatchObject({
      address: ACCOUNT_A,
      role: "viewer",
    });
    expect(sessionRequests[1]?.token).not.toBe(firstToken);
    await waitFor(() =>
      expect(readSession()).toMatchObject({
        status: "authenticated",
        token: sessionRequests[1]?.token,
      }),
    );
  });

  it("exposes lockout state without retrying", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "TOO_MANY_REQUESTS",
            message: "Too many failed attempts, try again later",
          },
        }),
        { status: 429, headers: { "Retry-After": "60" } },
      ),
    );

    renderProviders();
    fireEvent.click(screen.getByRole("button", { name: "connect-a" }));

    await waitFor(() =>
      expect(readSession()).toMatchObject({
        status: "locked_out",
        token: null,
        role: null,
        retryAfterSeconds: 60,
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
