import { describe, expect, it } from "vitest";
import type { DurableObjectState, DurableObjectStorage, DurableObjectTransaction } from "./src/index";
import { handleAccountKeyAccess, issueOpaqueAccountKeyGrant } from "./src/account-key-access";
import { WorkerSecretAccountKeyVault, type ProtectedAccountKey } from "./src/account-key-vault";

class Storage implements DurableObjectStorage {
  private values = new Map<string, unknown>();
  private tail: Promise<void> = Promise.resolve();
  async get<T>(key: string): Promise<T | undefined> { return this.values.get(key) as T | undefined; }
  async put<T>(key: string, value: T): Promise<void> { this.values.set(key, value); }
  async delete(key: string): Promise<boolean> { return this.values.delete(key); }
  async transaction<T>(callback: (txn: DurableObjectTransaction) => Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.tail;
    this.tail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try { return await callback(this); } finally { release(); }
  }
  snapshot(): Array<[string, unknown]> { return [...this.values.entries()]; }
}
function state(): DurableObjectState { return { storage: new Storage() }; }
function secret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
const config = () => ({ ACCOUNT_KEY_WRAPPING_SECRET: secret(), ACCOUNT_KEY_WRAPPING_KEY_ID: "account-wrap-v1" });
function request(accountId: string, grant: string): Request {
  return new Request("https://account-state/account-key/access?account=" + encodeURIComponent(accountId), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grant }),
  });
}

describe("OPAQUE-authorized account-key access", () => {
  it("provisions once and rejects replay of the same grant", async () => {
    const account = state(); const env = config();
    const grant = await issueOpaqueAccountKeyGrant(account);
    const first = await handleAccountKeyAccess(account, env, request("dbid:account12345678", grant));
    expect(first.status).toBe(200);
    const key = await first.json() as { accountRecoveryKey: string };
    expect(key.accountRecoveryKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const replay = await handleAccountKeyAccess(account, env, request("dbid:account12345678", grant));
    expect(replay.status).toBe(401);
    await expect(replay.json()).resolves.toMatchObject({ error: "opaque_grant_expired_or_consumed" });
  });

  it("returns the same ARK on a later authenticated device login", async () => {
    const account = state(); const env = config();
    const firstGrant = await issueOpaqueAccountKeyGrant(account);
    const first = await handleAccountKeyAccess(account, env, request("dbid:account12345678", firstGrant));
    const firstKey = (await first.json() as { accountRecoveryKey: string }).accountRecoveryKey;
    const secondGrant = await issueOpaqueAccountKeyGrant(account);
    const second = await handleAccountKeyAccess(account, env, request("dbid:account12345678", secondGrant));
    const secondKey = (await second.json() as { accountRecoveryKey: string }).accountRecoveryKey;
    expect(second.status).toBe(200);
    expect(secondKey).toBe(firstKey);
  });
  it("allows only one concurrent bootstrap using a single grant", async () => {
    const account = state(); const grant = await issueOpaqueAccountKeyGrant(account); const env = config();
    const results = await Promise.all([
      handleAccountKeyAccess(account, env, request("dbid:account12345678", grant)),
      handleAccountKeyAccess(account, env, request("dbid:account12345678", grant)),
    ]);
    expect(results.map(result => result.status).sort()).toEqual([200, 401]);
  });

  it("returns one identical ARK when two independently authenticated logins bootstrap concurrently", async () => {
    const account = state(); const env = config();
    const [firstGrant, secondGrant] = await Promise.all([
      issueOpaqueAccountKeyGrant(account),
      issueOpaqueAccountKeyGrant(account),
    ]);
    const results = await Promise.all([
      handleAccountKeyAccess(account, env, request("dbid:account12345678", firstGrant)),
      handleAccountKeyAccess(account, env, request("dbid:account12345678", secondGrant)),
    ]);
    expect(results.map(result => result.status)).toEqual([200, 200]);
    const keys = await Promise.all(results.map(async result =>
      (await result.json() as { accountRecoveryKey: string }).accountRecoveryKey));
    expect(keys[1]).toBe(keys[0]);
    const stored = await account.storage.get<{ envelope: ProtectedAccountKey }>("account:key-envelope");
    expect(stored?.envelope.format).toBe("sam-travels-worker-envelope-v1");
    const snapshot = (account.storage as Storage).snapshot();
    expect(snapshot.some(([, value]) => value === keys[0])).toBe(false);
    expect(JSON.stringify(snapshot)).not.toContain(keys[0]);
  });

  it("rejects a modified ciphertext envelope without replacing it with a new ARK", async () => {
    const account = state(); const env = config();
    const vault = new WorkerSecretAccountKeyVault(env);
    const ark = crypto.getRandomValues(new Uint8Array(32));
    const envelope = await vault.wrapAccountKey(ark, {
      accountId: "dbid:account12345678", purpose: "sam-travels-account-recovery-key",
    });
    ark.fill(0);
    const corrupted = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -1) + (envelope.ciphertext.endsWith("A") ? "B" : "A") };
    await account.storage.put("account:key-envelope", { envelope: corrupted, createdAt: Date.now() });
    const grant = await issueOpaqueAccountKeyGrant(account);
    const response = await handleAccountKeyAccess(account, env, request("dbid:account12345678", grant));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "account_key_access_failed" });
    const persisted = await account.storage.get<{ envelope: ProtectedAccountKey }>("account:key-envelope");
    expect(persisted?.envelope.ciphertext).toBe(corrupted.ciphertext);
  });

  it("does not accept a grant issued in another account Durable Object", async () => {
    const first = state(); const second = state();
    const grant = await issueOpaqueAccountKeyGrant(first);
    const response = await handleAccountKeyAccess(second, config(), request("dbid:otheraccount1234", grant));
    expect(response.status).toBe(401);
  });

  it("rejects an envelope whose authenticated account context differs", async () => {
    const account = state(); const env = config();
    const vault = new WorkerSecretAccountKeyVault(env);
    const ark = crypto.getRandomValues(new Uint8Array(32));
    const envelope = await vault.wrapAccountKey(ark, { accountId: "dbid:account12345678", purpose: "sam-travels-account-recovery-key" });
    ark.fill(0);
    await account.storage.put("account:key-envelope", { envelope, createdAt: Date.now() } satisfies { envelope: ProtectedAccountKey; createdAt: number });
    const grant = await issueOpaqueAccountKeyGrant(account);
    const response = await handleAccountKeyAccess(account, env, request("dbid:otheraccount1234", grant));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "account_key_access_failed" });
  });

  it("fails closed when the Worker wrapping secret is missing", async () => {
    const account = state(); const grant = await issueOpaqueAccountKeyGrant(account);
    const response = await handleAccountKeyAccess(account, {}, request("dbid:account12345678", grant));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ error: "account_key_vault_unavailable" });
  });
});