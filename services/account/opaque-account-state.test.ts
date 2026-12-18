import { describe, expect, it, vi } from "vitest";
import { handleOpaqueAccountRequest, type OpaqueServerRuntime } from "./src/opaque-account-state";
import type { DurableObjectState, DurableObjectStorage, DurableObjectTransaction } from "./src/index";

class MemoryStorage implements DurableObjectStorage {
  values = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> { return this.values.get(key) as T | undefined; }
  async put<T>(key: string, value: T): Promise<void> { this.values.set(key, value); }
  async delete(key: string): Promise<boolean> { return this.values.delete(key); }
  async transaction<T>(callback: (txn: DurableObjectTransaction) => Promise<T>): Promise<T> { return callback(this); }
}

const accountId = "dbid:VerifiedDropboxSubject";
const serverSetup = "opaque-test-server-setup";
function request(path: string, body: unknown): Request {
  return new Request("https://account-state.internal" + path + "?account=" + encodeURIComponent(accountId), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
function fixture() {
  const storage = new MemoryStorage();
  const state: DurableObjectState = { storage };
  const opaque: OpaqueServerRuntime = {
    createServerRegistrationResponse: vi.fn(({ serverSetup: setup, userIdentifier, registrationRequest }) => {
      expect(setup).toBe(serverSetup);
      expect(userIdentifier).toBe(accountId);
      return { registrationResponse: "response:" + registrationRequest };
    }),
    startServerLogin: vi.fn(({ serverSetup: setup, userIdentifier, registrationRecord, startLoginRequest }) => {
      expect(setup).toBe(serverSetup);
      expect(userIdentifier).toBe(accountId);
      expect(registrationRecord).toBe("client-registration-record");
      return { serverLoginState: "server-state:" + startLoginRequest, loginResponse: "login-response" };
    }),
    finishServerLogin: vi.fn(({ serverLoginState, finishLoginRequest }) => {
      if (serverLoginState !== "server-state:client-login" || finishLoginRequest !== "valid-finish") {
        throw new Error("invalid OPAQUE proof");
      }
    }),
  };
  return { state, storage, opaque };
}

describe("production account OPAQUE Durable Object handler", () => {
  it("stores a single registration and completes a single-use login challenge", async () => {
    const { state, storage, opaque } = fixture();
    const registrationStart = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/registration/start", { registrationRequest: "client-registration" }),
      "/opaque/registration/start", opaque,
    );
    expect(registrationStart.status).toBe(200);
    await expect(registrationStart.json()).resolves.toEqual({ registrationResponse: "response:client-registration" });

    const registrationFinish = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/registration/finish", { registrationRecord: "client-registration-record" }),
      "/opaque/registration/finish", opaque,
    );
    expect(registrationFinish.status).toBe(200);
    expect(storage.values.get("opaque:registrationRecord")).toBe("client-registration-record");

    const duplicate = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/registration/finish", { registrationRecord: "replacement" }),
      "/opaque/registration/finish", opaque,
    );
    expect(duplicate.status).toBe(409);

    const loginStart = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/login/start", { startLoginRequest: "client-login" }),
      "/opaque/login/start", opaque,
    );
    expect(loginStart.status).toBe(200);
    const challenge = await loginStart.json() as { challengeId: string; loginResponse: string };
    expect(challenge.loginResponse).toBe("login-response");

    const loginFinish = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/login/finish", {
        challengeId: challenge.challengeId, finishLoginRequest: "valid-finish",
      }), "/opaque/login/finish", opaque,
    );
    expect(loginFinish.status).toBe(200);
    const loginResult = await loginFinish.json() as { authenticated: boolean; authorizationGrant: string; grantExpiresInMs: number };
    expect(loginResult.authenticated).toBe(true);
    expect(loginResult.authorizationGrant).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(loginResult.grantExpiresInMs).toBe(60_000);

    const replay = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/login/finish", {
        challengeId: challenge.challengeId, finishLoginRequest: "valid-finish",
      }), "/opaque/login/finish", opaque,
    );
    expect(replay.status).toBe(409);
  });

  it("fails closed without server setup and rate-limits login starts", async () => {
    const { state, storage, opaque } = fixture();
    const unavailable = await handleOpaqueAccountRequest(
      state, undefined, request("/opaque/login/start", { startLoginRequest: "x" }),
      "/opaque/login/start", opaque,
    );
    expect(unavailable.status).toBe(503);
    await storage.put("opaque:registrationRecord", "client-registration-record");
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const response = await handleOpaqueAccountRequest(
        state, serverSetup, request("/opaque/login/start", { startLoginRequest: "client-login" }),
        "/opaque/login/start", opaque,
      );
      expect(response.status).toBe(200);
    }
    const limited = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/login/start", { startLoginRequest: "client-login" }),
      "/opaque/login/start", opaque,
    );
    expect(limited.status).toBe(429);
  });

  it("rejects malformed or missing account context before protocol processing", async () => {
    const { state, opaque } = fixture();
    const missingAccount = new Request("https://account-state.internal/opaque/login/start", {
      method: "POST", body: JSON.stringify({ startLoginRequest: "client-login" }),
    });
    const response = await handleOpaqueAccountRequest(
      state, serverSetup, missingAccount, "/opaque/login/start", opaque,
    );
    expect(response.status).toBe(401);
    expect(opaque.startServerLogin).not.toHaveBeenCalled();
  });
});
