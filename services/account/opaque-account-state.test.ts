import { describe, expect, it, vi } from "vitest";
import { handleOpaqueAccountRequest, type OpaqueServerRuntime } from "./src/opaque-account-state";
import type { DurableObjectState, DurableObjectStorage, DurableObjectTransaction } from "./src/index";
import { handleAccountKeyAccess } from "./src/account-key-access";

class MemoryStorage implements DurableObjectStorage {
  values = new Map<string, unknown>();
  private transactionTail: Promise<void> = Promise.resolve();
  async get<T>(key: string): Promise<T | undefined> { return this.values.get(key) as T | undefined; }
  async put<T>(key: string, value: T): Promise<void> { this.values.set(key, value); }
  async delete(key: string): Promise<boolean> { return this.values.delete(key); }
  async transaction<T>(callback: (txn: DurableObjectTransaction) => Promise<T>): Promise<T> {
    const previous = this.transactionTail;
    let release!: () => void;
    this.transactionTail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try { return await callback(this); } finally { release(); }
  }
}

const accountId = "dbid:VerifiedDropboxSubject";
const serverSetup = "opaque-test-server-setup";
function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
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
  it("reports whether the account has a registered PIN without exposing the registration record", async () => {
    const { state, storage, opaque } = fixture();
    const empty = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/status", {}), "/opaque/status", opaque,
    );
    await expect(empty.json()).resolves.toEqual({ registered: false });
    await storage.put("opaque:registrationRecord", "private-registration-record");
    const registered = await handleOpaqueAccountRequest(
      state, serverSetup, request("/opaque/status", {}), "/opaque/status", opaque,
    );
    const status = await registered.json();
    expect(status).toEqual({ registered: true });
    expect(JSON.stringify(status)).not.toContain("private-registration-record");
  });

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

    const access = await handleAccountKeyAccess(state, {
      ACCOUNT_KEY_WRAPPING_SECRET: base64Url(crypto.getRandomValues(new Uint8Array(32))),
      ACCOUNT_KEY_WRAPPING_KEY_ID: "account-wrap-v1",
    }, new Request("https://account-state.internal/account-key/access?account=" + encodeURIComponent(accountId), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant: loginResult.authorizationGrant }),
    }));
    expect(access.status).toBe(200);
    const recovered = await access.json() as { accountRecoveryKey: string };
    expect(recovered.accountRecoveryKey).toMatch(/^[A-Za-z0-9_-]{43}$/);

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

  it("changes the PIN only after OPAQUE login and preserves the existing ARK envelope", async () => {
    const { state, storage, opaque } = fixture();
    const originalEnvelope = { ciphertext: "unchanged-ark-envelope", version: 1 };
    await storage.put("opaque:registrationRecord", "client-registration-record");
    await storage.put("account:key-envelope", originalEnvelope);
    const loginStart = await handleOpaqueAccountRequest(state, serverSetup, request("/opaque/login/start", { startLoginRequest: "client-login" }), "/opaque/login/start", opaque);
    const challenge = await loginStart.json() as { challengeId: string };
    const loginFinish = await handleOpaqueAccountRequest(state, serverSetup, request("/opaque/login/finish", { challengeId: challenge.challengeId, finishLoginRequest: "valid-finish" }), "/opaque/login/finish", opaque);
    const grants = await loginFinish.json() as { pinChangeGrant: string };
    expect(grants.pinChangeGrant).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const started = await handleOpaqueAccountRequest(state, serverSetup, request("/opaque/pin-change/start", { pinChangeGrant: grants.pinChangeGrant, registrationRequest: "new-pin-registration" }), "/opaque/pin-change/start", opaque);
    const pending = await started.json() as { challengeId: string; registrationResponse: string };
    expect(pending.registrationResponse).toBe("response:new-pin-registration");
    const changed = await handleOpaqueAccountRequest(state, serverSetup, request("/opaque/pin-change/finish", { pinChangeGrant: grants.pinChangeGrant, challengeId: pending.challengeId, registrationRecord: "new-pin-registration-record" }), "/opaque/pin-change/finish", opaque);
    expect(changed.status).toBe(200);
    expect(await storage.get("opaque:registrationRecord")).toBe("new-pin-registration-record");
    expect(await storage.get("opaque:registrationVersion")).toBe(2);
    expect(await storage.get("account:key-envelope")).toEqual(originalEnvelope);
    const replay = await handleOpaqueAccountRequest(state, serverSetup, request("/opaque/pin-change/finish", { pinChangeGrant: grants.pinChangeGrant, challengeId: pending.challengeId, registrationRecord: "attacker-replay" }), "/opaque/pin-change/finish", opaque);
    expect(replay.status).toBe(409);
    expect(await storage.get("opaque:registrationRecord")).toBe("new-pin-registration-record");
  });

  it("enforces recovery cooldown, cancellation, rate limiting, replay protection and ARK continuity", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-12-18T12:00:00.000Z");
    vi.setSystemTime(now);
    try {
      const { state, storage, opaque } = fixture();
      const originalEnvelope = { ciphertext: "same-ark-through-recovery", version: 1 };
      await storage.put("opaque:registrationRecord", "old-registration-record");
      await storage.put("account:key-envelope", originalEnvelope);
      const [firstAttempt, racingAttempt] = await Promise.all([
        handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/start", { registrationRequest: "first-new-pin" }), "/pin/recovery/start", opaque),
        handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/start", { registrationRequest: "racing-pin" }), "/pin/recovery/start", opaque),
      ]);
      expect([firstAttempt.status, racingAttempt.status].sort()).toEqual([200, 429]);
      const first = firstAttempt.status === 200 ? firstAttempt : racingAttempt;
      const firstBody = await first.json() as { recoveryId: string; cooldownEndsAt: number };
      expect(firstBody.cooldownEndsAt).toBe(now.getTime() + 24 * 60 * 60_000);
      const cancelled = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/cancel", { recoveryId: firstBody.recoveryId }), "/pin/recovery/cancel", opaque);
      expect(cancelled.status).toBe(200);
      expect(await storage.get("opaque:registrationRecord")).toBe("old-registration-record");
      expect(await storage.get("account:key-envelope")).toEqual(originalEnvelope);
      const second = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/start", { registrationRequest: "second-new-pin" }), "/pin/recovery/start", opaque);
      expect(second.status).toBe(200);
      const secondBody = await second.json() as { recoveryId: string; cooldownEndsAt: number };
      vi.setSystemTime(new Date(secondBody.cooldownEndsAt - 1));
      const tooEarly = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/complete", { recoveryId: secondBody.recoveryId, registrationRecord: "new-registration-record" }), "/pin/recovery/complete", opaque);
      expect(tooEarly.status).toBe(409);
      vi.setSystemTime(new Date(secondBody.cooldownEndsAt + 1));
      const tooLateToCancel = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/cancel", { recoveryId: secondBody.recoveryId }), "/pin/recovery/cancel", opaque);
      expect(tooLateToCancel.status).toBe(409);
      const completed = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/complete", { recoveryId: secondBody.recoveryId, registrationRecord: "new-registration-record" }), "/pin/recovery/complete", opaque);
      expect(completed.status).toBe(200);
      expect(await storage.get("opaque:registrationRecord")).toBe("new-registration-record");
      expect(await storage.get("opaque:registrationVersion")).toBe(2);
      expect(await storage.get("account:key-envelope")).toEqual(originalEnvelope);
      const replay = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/complete", { recoveryId: secondBody.recoveryId, registrationRecord: "replayed-record" }), "/pin/recovery/complete", opaque);
      expect(replay.status).toBe(409);
      expect(await storage.get("opaque:registrationRecord")).toBe("new-registration-record");
      expect(await storage.get("account:key-envelope")).toEqual(originalEnvelope);
    } finally { vi.useRealTimers(); }
  });

  it("rejects recovery completion if a newer PIN change wins during the cooldown", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T12:00:00.000Z"));
    try {
      const { state, storage, opaque } = fixture();
      const envelope = { ciphertext: "stable-ark", version: 1 };
      await storage.put("opaque:registrationRecord", "original-record");
      await storage.put("account:key-envelope", envelope);
      const started = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/start", { registrationRequest: "recovery-request" }), "/pin/recovery/start", opaque);
      const recovery = await started.json() as { recoveryId: string; cooldownEndsAt: number };
      // A valid PIN change commits while the recovery cooldown is pending.
      await storage.put("opaque:registrationRecord", "newer-pin-record");
      await storage.put("opaque:registrationVersion", 2);
      vi.setSystemTime(new Date(recovery.cooldownEndsAt + 1));
      const result = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/complete", {
        recoveryId: recovery.recoveryId, registrationRecord: "stale-recovery-record",
      }), "/pin/recovery/complete", opaque);
      expect(result.status).toBe(409);
      const status = await handleOpaqueAccountRequest(state, serverSetup, request("/pin/recovery/status", {}), "/pin/recovery/status", opaque);
      await expect(status.json()).resolves.toEqual({ status: "superseded" });
      expect(await storage.get("opaque:registrationRecord")).toBe("newer-pin-record");
      expect(await storage.get("account:key-envelope")).toEqual(envelope);
    } finally { vi.useRealTimers(); }
  });
});
