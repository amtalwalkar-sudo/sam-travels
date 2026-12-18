import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { AccountState, type AccountIdentityEnv, type DurableObjectId, type DurableObjectNamespace, type DurableObjectStub, type DurableObjectState, type DurableObjectStorage, type DurableObjectTransaction } from "./src/index";

const ORIGIN = "https://app.example";
const CLIENT_ID = "dropbox-client-id";
const NOW = Math.floor(Date.now() / 1000);

class MemoryStorage implements DurableObjectStorage {
  private values = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> { return this.values.get(key) as T | undefined; }
  async put<T>(key: string, value: T): Promise<void> { this.values.set(key, value); }
  async delete(key: string): Promise<boolean> { return this.values.delete(key); }
  async transaction<T>(callback: (txn: DurableObjectTransaction) => Promise<T>): Promise<T> { return callback(this); }
}
class MemoryNamespace implements DurableObjectNamespace {
  private objects = new Map<string, DurableObjectStub>();
  constructor(
    private readonly opaqueServerSetup?: string,
    private readonly opaqueHandler?: (request: Request, path: string) => Promise<Response>,
  ) {}
  idFromName(name: string): DurableObjectId { return name as unknown as DurableObjectId; }
  get(id: DurableObjectId): DurableObjectStub {
    const name = id as unknown as string;
    let object = this.objects.get(name);
    if (!object) {
      const state: DurableObjectState = { storage: new MemoryStorage() };
      object = { fetch: request => new AccountState(
        state, { OPAQUE_SERVER_SETUP: this.opaqueServerSetup }, this.opaqueHandler,
      ).fetch(request) };
      this.objects.set(name, object);
    }
    return object;
  }
}
function environment(overrides: Partial<AccountIdentityEnv> = {}): AccountIdentityEnv {
  return {
    DROPBOX_CLIENT_ID: CLIENT_ID,
    ALLOWED_ORIGINS: ORIGIN,
    ACCOUNT_STATE: overrides.ACCOUNT_STATE ?? new MemoryNamespace(overrides.OPAQUE_SERVER_SETUP),
    ...overrides,
  };
}
function post(path: string, body?: unknown, origin = ORIGIN): Request {
  return new Request("https://account.example" + path, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function encodeJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}
async function signedIdToken(privateKey: CryptoKey, nonce: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const header = encodeJson({ alg: "RS256", kid: "dropbox-test-key", typ: "JWT" });
  const claims = encodeJson({
    iss: "https://www.dropbox.com",
    sub: "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc",
    aud: CLIENT_ID,
    exp: NOW + 300,
    iat: NOW,
    nonce,
    ...overrides,
  });
  const signingInput = header + "." + claims;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(signingInput));
  return signingInput + "." + base64Url(new Uint8Array(signature));
}

describe("Dropbox OIDC account identity worker", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function setup() {
    const pair = await crypto.subtle.generateKey({
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    }, true, ["sign", "verify"]);
    const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const jwk = { ...publicJwk, kid: "dropbox-test-key", alg: "RS256", use: "sig" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
    return { privateKey: pair.privateKey };
  }

  it("issues a one-time nonce and binds only the server-verified Dropbox subject", async () => {
    const { privateKey } = await setup();
    const env = environment();
    const challengeResponse = await worker.fetch(post("/identity/challenge"), env);
    expect(challengeResponse.status).toBe(200);
    const challenge = await challengeResponse.json() as { transactionId: string; nonce: string; expiresAt: number };
    expect(challenge.nonce).toHaveLength(43);
    expect(challenge.expiresAt).toBeGreaterThan(Date.now());

    const idToken = await signedIdToken(privateKey, challenge.nonce);
    const verified = await worker.fetch(post("/identity/verify", {
      transactionId: challenge.transactionId,
      idToken,
    }), env);
    expect(verified.status).toBe(200);
    const verifiedBody = await verified.json() as { accountId: string; sessionToken: string; expiresAt: number; verifiedAt: string };
    expect(verifiedBody).toMatchObject({
      accountId: "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc",
    });
    expect(verifiedBody.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verifiedBody.expiresAt).toBeGreaterThan(Date.now());
    expect(Date.parse(verifiedBody.verifiedAt)).toBeGreaterThan(Date.now() - 5_000);
    const tokenDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifiedBody.sessionToken));
    const tokenHash = Array.from(new Uint8Array(tokenDigest), byte => byte.toString(16).padStart(2, "0")).join("");
    const sessionState = env.ACCOUNT_STATE.get(env.ACCOUNT_STATE.idFromName("account-session:" + tokenHash));
    const validSession = await sessionState.fetch(new Request("https://account-state/session/resolve", { method: "POST" }));
    expect(validSession.status).toBe(200);
    const resolvedSession = await validSession.json() as { accountId: string; createdAt: number };
    expect(resolvedSession.accountId).toBe(verifiedBody.accountId);
    expect(resolvedSession.createdAt).toBeGreaterThan(Date.now() - 5_000);
    expect(resolvedSession.createdAt).toBeLessThanOrEqual(Date.now());
    const otherSessionState = env.ACCOUNT_STATE.get(env.ACCOUNT_STATE.idFromName("account-session:" + "0".repeat(64)));
    const crossAccountSession = await otherSessionState.fetch(new Request("https://account-state/session/resolve", { method: "POST" }));
    expect(crossAccountSession.status).toBe(401);
    const replay = await worker.fetch(post("/identity/verify", {
      transactionId: challenge.transactionId,
      idToken,
    }), env);
    expect(replay.status).toBe(401);
  });

  it("routes OPAQUE requests only to the account bound to the verified Dropbox session", async () => {
    const { privateKey } = await setup();
    const routedAccounts: string[] = [];
    const accountState = new MemoryNamespace("test-server-setup", async request => {
      routedAccounts.push(new URL(request.url).searchParams.get("account") ?? "");
      return Response.json({ registrationResponse: "test-response" });
    });
    const env = environment({ ACCOUNT_STATE: accountState, OPAQUE_SERVER_SETUP: "test-server-setup" });
    const issueSession = async (subject?: string) => {
      const challengeResponse = await worker.fetch(post("/identity/challenge"), env);
      const challenge = await challengeResponse.json() as { transactionId: string; nonce: string };
      const idToken = await signedIdToken(privateKey, challenge.nonce, subject ? { sub: subject } : {});
      const response = await worker.fetch(post("/identity/verify", {
        transactionId: challenge.transactionId, idToken,
      }), env);
      expect(response.status).toBe(200);
      return (await response.json() as { sessionToken: string }).sessionToken;
    };
    const firstSession = await issueSession();
    const firstResponse = await worker.fetch(new Request("https://account.example/opaque/registration/start", {
      method: "POST",
      headers: { Origin: ORIGIN, Authorization: "Bearer " + firstSession, "Content-Type": "application/json" },
      body: JSON.stringify({ registrationRequest: "opaque-client-message" }),
    }), env);
    expect(firstResponse.status).toBe(200);
    expect(routedAccounts).toEqual(["dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc"]);

    const secondSession = await issueSession("dbid:AnotherAccountIdentifier");
    const secondResponse = await worker.fetch(new Request("https://account.example/opaque/registration/start", {
      method: "POST",
      headers: { Origin: ORIGIN, Authorization: "Bearer " + secondSession, "Content-Type": "application/json" },
      body: JSON.stringify({ registrationRequest: "opaque-client-message" }),
    }), env);
    expect(secondResponse.status).toBe(200);
    expect(routedAccounts).toEqual([
      "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc",
      "dbid:AnotherAccountIdentifier",
    ]);
  });

  it("fails closed when the OPAQUE server setup is absent", async () => {
    const response = await worker.fetch(post("/opaque/registration/start", {
      registrationRequest: "untrusted-client-message",
    }), environment());
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "opaque_service_not_configured" });
  });

  it("rejects a token with a mismatched nonce without consuming the valid challenge", async () => {
    const { privateKey } = await setup();
    const env = environment();
    const challengeResponse = await worker.fetch(post("/identity/challenge"), env);
    const challenge = await challengeResponse.json() as { transactionId: string; nonce: string };
    const wrong = await signedIdToken(privateKey, "attacker-controlled-nonce");
    const rejected = await worker.fetch(post("/identity/verify", {
      transactionId: challenge.transactionId, idToken: wrong,
    }), env);
    expect(rejected.status).toBe(401);
    await expect(rejected.json()).resolves.toEqual({ error: "oidc_nonce_mismatch" });

    const valid = await signedIdToken(privateKey, challenge.nonce);
    const accepted = await worker.fetch(post("/identity/verify", {
      transactionId: challenge.transactionId, idToken: valid,
    }), env);
    expect(accepted.status).toBe(200);
  });

  it("rejects wrong issuer, audience, expired tokens and invalid subjects", async () => {
    const { privateKey } = await setup();
    for (const claims of [
      { iss: "https://attacker.example" },
      { aud: "another-client" },
      { aud: [CLIENT_ID, "another-client"] },
      { exp: NOW - 1 },
      { nbf: NOW + 120 },
      { sub: "not-a-dropbox-account-id" },
    ]) {
      const env = environment();
      const challengeResponse = await worker.fetch(post("/identity/challenge"), env);
      const challenge = await challengeResponse.json() as { transactionId: string; nonce: string };
      const token = await signedIdToken(privateKey, challenge.nonce, claims);
      const response = await worker.fetch(post("/identity/verify", {
        transactionId: challenge.transactionId, idToken: token,
      }), env);
      expect(response.status).toBe(401);
    }
  });

  it("rejects invalid signatures and unapproved origins", async () => {
    const { privateKey } = await setup();
    const env = environment();
    const challengeResponse = await worker.fetch(post("/identity/challenge"), env);
    const challenge = await challengeResponse.json() as { transactionId: string; nonce: string };
    const token = await signedIdToken(privateKey, challenge.nonce);
    const wrongOrigin = await worker.fetch(post("/identity/verify", {
      transactionId: challenge.transactionId, idToken: token,
    }, "https://attacker.example"), env);
    expect(wrongOrigin.status).toBe(403);

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ keys: [] }), { status: 200 })));
    const invalidKey = await worker.fetch(post("/identity/verify", {
      transactionId: challenge.transactionId, idToken: token,
    }), env);
    expect(invalidKey.status).toBe(401);
  });

  it("fails closed when the Dropbox signing-key service is unavailable", async () => {
    const { privateKey } = await setup();
    const env = environment();
    const challengeResponse = await worker.fetch(post("/identity/challenge"), env);
    const challenge = await challengeResponse.json() as { transactionId: string; nonce: string };
    const token = await signedIdToken(privateKey, challenge.nonce);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unavailable", { status: 503 })));
    const response = await worker.fetch(post("/identity/verify", {
      transactionId: challenge.transactionId, idToken: token,
    }), env);
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "oidc_key_service_unavailable" });
  });
});
