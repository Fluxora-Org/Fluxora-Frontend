import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSession,
  createSession,
  decodeJwtExp,
  getSessionState,
  getSessionToken,
  refreshSession,
  type SessionRole,
} from "../session";
import { fetchJson } from "../streamsService";

const ADDRESS = "GATDOSCZNJ5YZHNOX7IOD4QDCQSTMR2YNF5IXHFNX3H6B4ICCMSDLOWN";
const OTHER_ADDRESS = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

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
  options: { address?: string; role?: SessionRole } = {},
): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data: {
        token,
        user: {
          address: options.address ?? ADDRESS,
          role: options.role ?? "viewer",
        },
      },
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function dataResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("backend session store", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    clearSession();
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    vi.stubEnv("VITE_USE_MOCKS", "false");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    clearSession();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("creates a viewer session, stores the token only in memory, and calls the session endpoint", async () => {
    const localSet = vi.spyOn(window.localStorage, "setItem");
    const sessionSet = vi.spyOn(window.sessionStorage, "setItem");
    const token = makeJwt({ sub: ADDRESS, exp: 1_900_000_000 });
    fetchMock.mockResolvedValueOnce(sessionResponse(token));

    const result = await createSession({ address: ADDRESS });

    expect(result).toEqual({
      token,
      user: { address: ADDRESS, role: "viewer" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.test/api/auth/session");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      address: ADDRESS,
      role: "viewer",
    });
    expect(getSessionToken()).toBe(token);
    expect(getSessionState()).toMatchObject({
      status: "authenticated",
      token,
      role: "viewer",
      requestedRole: "viewer",
      address: ADDRESS,
      expiresAt: 1_900_000_000_000,
      error: null,
    });
    expect(localSet).not.toHaveBeenCalled();
    expect(sessionSet).not.toHaveBeenCalled();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("requests operator when explicitly toggled but exposes the role actually granted", async () => {
    const token = makeJwt({ exp: 1_900_000_000 });
    fetchMock.mockResolvedValueOnce(
      sessionResponse(token, { role: "viewer" }),
    );

    await createSession({ address: ADDRESS, role: "operator" });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({ role: "operator" });
    expect(getSessionState()).toMatchObject({
      role: "viewer",
      requestedRole: "operator",
      status: "authenticated",
    });
  });

  it("tolerates opaque tokens without an exp claim", async () => {
    fetchMock.mockResolvedValueOnce(sessionResponse("opaque-token"));
    await createSession({ address: ADDRESS });

    expect(getSessionState().expiresAt).toBeNull();
    expect(getSessionState().status).toBe("authenticated");
    expect(getSessionToken()).toBe("opaque-token");
    expect(decodeJwtExp("opaque-token")).toBeNull();
  });

  it("proactively refreshes shortly before the JWT expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const expSeconds = Math.floor(Date.now() / 1000) + 60;
    const firstToken = makeJwt({ exp: expSeconds, jti: "first" });
    const refreshedToken = makeJwt({ exp: expSeconds + 300, jti: "second" });
    fetchMock
      .mockResolvedValueOnce(sessionResponse(firstToken))
      .mockResolvedValueOnce(sessionResponse(refreshedToken));

    await createSession({ address: ADDRESS });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(getSessionToken()).toBe(refreshedToken);
  });

  it("keeps the current token available while a manual refresh is in flight", async () => {
    const firstToken = makeJwt({ exp: 1_900_000_000 });
    const secondToken = makeJwt({ exp: 1_900_000_100 });
    fetchMock.mockResolvedValueOnce(sessionResponse(firstToken));
    await createSession({ address: ADDRESS });

    let resolveRefresh!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    const refreshPromise = refreshSession();
    expect(getSessionToken()).toBe(firstToken);
    expect(getSessionState().status).toBe("authenticated");

    resolveRefresh(sessionResponse(secondToken));
    await refreshPromise;
    expect(getSessionToken()).toBe(secondToken);
  });

  it("records a 429 lockout without retrying", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: "TOO_MANY_REQUESTS",
            message: "Too many failed attempts, try again later",
          },
        }),
        {
          status: 429,
          headers: { "Retry-After": "60" },
        },
      ),
    );

    await expect(createSession({ address: ADDRESS })).rejects.toMatchObject({
      name: "SessionError",
      kind: "lockout",
      status: 429,
      retryAfterSeconds: 60,
      message: "Too many failed attempts, try again later",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getSessionState()).toMatchObject({
      status: "locked_out",
      token: null,
      role: null,
      retryAfterSeconds: 60,
      error: {
        kind: "lockout",
        status: 429,
        retryAfterSeconds: 60,
      },
    });
  });

  it("records generic Invalid session request errors without retrying", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "VALIDATION_ERROR", message: "Invalid session request" },
        }),
        { status: 400 },
      ),
    );

    await expect(createSession({ address: ADDRESS })).rejects.toMatchObject({
      kind: "invalid_request",
      status: 400,
      message: "Invalid session request",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getSessionState()).toMatchObject({
      status: "error",
      token: null,
      error: { kind: "invalid_request", status: 400 },
    });
  });

  it("clears the token and state on clearSession", async () => {
    const token = makeJwt({ exp: 1_900_000_000 });
    fetchMock.mockResolvedValueOnce(sessionResponse(token));
    await createSession({ address: ADDRESS });

    clearSession();

    expect(getSessionToken()).toBeNull();
    expect(getSessionState()).toMatchObject({
      status: "idle",
      token: null,
      role: null,
      address: null,
      error: null,
    });
  });
});

describe("fetchJson backend authorization", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    clearSession();
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_API_URL", "https://api.example.test");
    vi.stubEnv("VITE_USE_MOCKS", "false");
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    clearSession();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("attaches the current bearer token to backend requests", async () => {
    const token = makeJwt({ exp: 1_900_000_000 });
    fetchMock
      .mockResolvedValueOnce(sessionResponse(token))
      .mockResolvedValueOnce(dataResponse({ ok: true }));
    await createSession({ address: ADDRESS });

    await fetchJson("/streams", { headers: { "X-Custom": "yes" } }, {
      maxRetries: 0,
      timeoutMs: 0,
    });

    const [, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(init.headers).toMatchObject({
      Accept: "application/json",
      "X-Custom": "yes",
      Authorization: `Bearer ${token}`,
    });
  });

  it("clears, re-creates the session once, and retries a 401 with the new token", async () => {
    const firstToken = makeJwt({ exp: 1_900_000_000, jti: "first" });
    const secondToken = makeJwt({ exp: 1_900_000_100, jti: "second" });
    fetchMock
      .mockResolvedValueOnce(sessionResponse(firstToken))
      .mockResolvedValueOnce(new Response("unauthorized", { status: 401 }))
      .mockResolvedValueOnce(sessionResponse(secondToken))
      .mockResolvedValueOnce(dataResponse({ ok: true }));

    await createSession({ address: ADDRESS });
    await expect(
      fetchJson("/streams", undefined, { maxRetries: 0, timeoutMs: 0 }),
    ).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const retryRequestInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    const reauthInit = fetchMock.mock.calls[2]?.[1] as RequestInit;
    const finalRequestInit = fetchMock.mock.calls[3]?.[1] as RequestInit;
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      "https://api.example.test/api/auth/session",
    );
    expect(JSON.parse(String(reauthInit.body))).toMatchObject({
      address: ADDRESS,
      role: "viewer",
    });
    expect(retryRequestInit.headers).toMatchObject({
      Authorization: `Bearer ${firstToken}`,
    });
    expect(finalRequestInit.headers).toMatchObject({
      Authorization: `Bearer ${secondToken}`,
    });
    expect(getSessionToken()).toBe(secondToken);
  });

  it("does not re-auth more than once when the retried request also returns 401", async () => {
    const firstToken = makeJwt({ exp: 1_900_000_000, jti: "first" });
    const secondToken = makeJwt({ exp: 1_900_000_100, jti: "second" });
    fetchMock
      .mockResolvedValueOnce(sessionResponse(firstToken))
      .mockResolvedValueOnce(new Response("unauthorized", { status: 401 }))
      .mockResolvedValueOnce(sessionResponse(secondToken))
      .mockResolvedValueOnce(new Response("unauthorized", { status: 401 }));

    await createSession({ address: ADDRESS });
    await expect(
      fetchJson("/streams", undefined, { maxRetries: 0, timeoutMs: 0 }),
    ).rejects.toMatchObject({
      name: "StreamsServiceError",
      kind: "http",
      status: 401,
    });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const sessionPosts = fetchMock.mock.calls.filter(
      ([url]) => url === "https://api.example.test/api/auth/session",
    );
    expect(sessionPosts).toHaveLength(2);
    expect(getSessionState().status).toBe("idle");
  });

  it("does not loop retries when re-auth is locked out with 429", async () => {
    const token = makeJwt({ exp: 1_900_000_000 });
    fetchMock
      .mockResolvedValueOnce(sessionResponse(token))
      .mockResolvedValueOnce(new Response("unauthorized", { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: {
              code: "TOO_MANY_REQUESTS",
              message: "Too many failed attempts, try again later",
            },
          }),
          { status: 429, headers: { "Retry-After": "30" } },
        ),
      );

    await createSession({ address: ADDRESS });
    await expect(
      fetchJson("/streams", undefined, { maxRetries: 0, timeoutMs: 0 }),
    ).rejects.toMatchObject({
      name: "StreamsServiceError",
      kind: "http",
      status: 429,
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getSessionState()).toMatchObject({
      status: "locked_out",
      token: null,
      retryAfterSeconds: 30,
    });
  });

  it("aborts in-flight requests that carried the old token when the session is cleared", async () => {
    const token = makeJwt({ exp: 1_900_000_000 });
    let capturedSignal: AbortSignal | undefined;
    let capturedHeaders: HeadersInit | undefined;
    fetchMock.mockResolvedValueOnce(sessionResponse(token));
    await createSession({ address: ADDRESS });

    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          capturedSignal = init.signal ?? undefined;
          capturedHeaders = init.headers;
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );

    const request = fetchJson("/streams", undefined, {
      maxRetries: 0,
      timeoutMs: 0,
    });
    expect(capturedSignal).toBeDefined();
    expect(capturedHeaders).toMatchObject({
      Authorization: `Bearer ${token}`,
    });

    clearSession();

    await expect(request).rejects.toMatchObject({ name: "AbortError" });
    expect(capturedSignal?.aborted).toBe(true);
    expect(getSessionToken()).toBeNull();
  });

  it("uses direct session payloads as well as enveloped ones", async () => {
    const token = makeJwt({ exp: 1_900_000_000 });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          token,
          user: { address: OTHER_ADDRESS, role: "operator" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await createSession({ address: ADDRESS });
    expect(getSessionState()).toMatchObject({
      status: "authenticated",
      token,
      role: "operator",
      address: OTHER_ADDRESS,
    });
  });
});
