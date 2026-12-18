import { afterEach, describe, expect, it, vi } from "vitest";
import accountWorker, { AccountState, type AccountIdentityEnv, type DurableObjectStorage, type DurableObjectTransaction } from "./src/index";
import { getOpaqueServerRuntime } from "./src/opaque-worker-runtime";

class MemoryStorage implements DurableObjectStorage {
  private readonly values = new Map<string, unknown>();
  private tail: Promise<void> = Promise.resolve();
  async get<T>(key: string): Promise<T | undefined> { return this.values.get(key) as T | undefined; }
  async put<T>(key: string, value: T): Promise<void> { this.values.set(key, value); }
  async delete(key: string): Promise<boolean> { return this.values.delete(key); }
  async transaction<T>(callback: (txn: DurableObjectTransaction) => Promise<T>): Promise<T> {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try { return await callback(this); } finally { release(); }
  }
}
class MemoryAccountNamespace {
  private readonly objects = new Map<string, AccountState>();
  constructor(private readonly accountEnv: Pick<AccountIdentityEnv, "OPAQUE_SERVER_SETUP" | "ACCOUNT_KEY_WRAPPING_SECRET" | "ACCOUNT_KEY_WRAPPING_KEY_ID"> = {}) {}
  idFromName(name: string): string { return name; }
  get(id: unknown): AccountState {
    const key = String(id);
    let object = this.objects.get(key);
    if (!object) { object = new AccountState({ storage: new MemoryStorage() }, this.accountEnv); this.objects.set(key, object); }
    return object;
  }
}
function base64Url(value: Uint8Array | string): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function makeIdentityToken(privateKey: CryptoKey, nonce: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "worker-e2e-key" }));
  const payload = base64Url(JSON.stringify({ iss: "https://www.dropbox.com", aud: "worker-e2e-client",
    sub: "dbid:WorkerVerifiedSubject", exp: now + 300, iat: now, nonce }));
  const input = header + "." + payload;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(input));
  return input + "." + base64Url(new Uint8Array(signature));
}
describe("account Worker Dropbox identity and Durable Object session", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("verifies identity, binds the subject to a server session, and consumes the challenge once", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
    const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      keys: [{ ...publicJwk, kid: "worker-e2e-key", alg: "RS256", use: "sig" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } })));
    const namespace = new MemoryAccountNamespace();
    const env = { DROPBOX_CLIENT_ID: "worker-e2e-client", ALLOWED_ORIGINS: "https://app.test", ACCOUNT_STATE: namespace } as unknown as AccountIdentityEnv;
    const origin = "https://app.test";
    const challengeResponse = await accountWorker.fetch(new Request("https://account.test/identity/challenge", {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{}",
    }), env);
    expect(challengeResponse.status).toBe(200);
    expect(challengeResponse.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    const challenge = await challengeResponse.json() as { transactionId: string; nonce: string };
    const idToken = await makeIdentityToken(pair.privateKey, challenge.nonce);
    const verifyRequest = () => new Request("https://account.test/identity/verify", {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ transactionId: challenge.transactionId, idToken }),
    });
    const verifiedResponse = await accountWorker.fetch(verifyRequest(), env);
    expect(verifiedResponse.status).toBe(200);
    const verified = await verifiedResponse.json() as { accountId: string; sessionToken: string; expiresAt: number };
    expect(verified.accountId).toBe("dbid:WorkerVerifiedSubject");
    expect(verified.sessionToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(verified.expiresAt).toBeGreaterThan(Date.now());
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verified.sessionToken));
    const tokenHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    const session = await namespace.get("account-session:" + tokenHash).fetch(
      new Request("https://account-state/session/resolve", { method: "POST" }));
    expect(session.status).toBe(200);
    await expect(session.json()).resolves.toMatchObject({ accountId: "dbid:WorkerVerifiedSubject" });
    const replayResponse = await accountWorker.fetch(verifyRequest(), env);
    expect(replayResponse.status).toBe(401);
    await expect(replayResponse.json()).resolves.toMatchObject({ error: "identity_challenge_expired_or_used" });
  });
  it("rejects an unapproved origin before issuing an identity challenge", async () => {
    const env = { DROPBOX_CLIENT_ID: "worker-e2e-client", ALLOWED_ORIGINS: "https://app.test",
      ACCOUNT_STATE: new MemoryAccountNamespace() } as unknown as AccountIdentityEnv;
    const response = await accountWorker.fetch(new Request("https://account.test/identity/challenge", {
      method: "POST", headers: { Origin: "https://untrusted.test", "Content-Type": "application/json" }, body: "{}",
    }), env);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: "origin_not_allowed" });
  });



});
