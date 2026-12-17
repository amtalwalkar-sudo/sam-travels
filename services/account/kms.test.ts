import { describe, expect, it } from "vitest";
import {
  AccountKeyVaultUnavailableError,
  WorkerSecretAccountKeyVault,
  type AccountKeyContext,
} from "./src/account-key-vault";

const context: AccountKeyContext = {
  accountId: "dbid:account12345678",
  purpose: "sam-travels-account-recovery-key",
};
function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
function config(secret = crypto.getRandomValues(new Uint8Array(32)), keyId = "account-wrap-v1") {
  return {
    ACCOUNT_KEY_WRAPPING_SECRET: base64Url(secret),
    ACCOUNT_KEY_WRAPPING_KEY_ID: keyId,
  };
}
function randomArk(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

describe("Cloudflare Worker-secret account-key envelope", () => {
  it("wraps and recovers the same 256-bit ARK", async () => {
    const vault = new WorkerSecretAccountKeyVault(config());
    const ark = randomArk();
    const envelope = await vault.wrapAccountKey(ark, context);
    expect(envelope).toMatchObject({
      format: "sam-travels-worker-envelope-v1",
      provider: "cloudflare-worker-secret",
      algorithm: "AES-256-GCM",
      keyId: "account-wrap-v1",
      context,
    });
    expect(envelope.ciphertext).not.toContain(base64Url(ark));
    expect(await vault.unwrapAccountKey(envelope, context)).toEqual(ark);
  });

  it("uses a fresh nonce for each envelope", async () => {
    const vault = new WorkerSecretAccountKeyVault(config());
    const ark = randomArk();
    const first = await vault.wrapAccountKey(ark, context);
    const second = await vault.wrapAccountKey(ark, context);
    expect(first.nonce).not.toBe(second.nonce);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it("rejects another Dropbox account and a changed purpose", async () => {
    const vault = new WorkerSecretAccountKeyVault(config());
    const envelope = await vault.wrapAccountKey(randomArk(), context);
    await expect(vault.unwrapAccountKey(envelope, {
      ...context, accountId: "dbid:anotheraccount123",
    })).rejects.toThrow("account_key_envelope_invalid");
    await expect(vault.unwrapAccountKey(envelope, {
      ...context, purpose: "other" as AccountKeyContext["purpose"],
    })).rejects.toThrow("account_key_context_invalid");
  });

  it("rejects ciphertext tampering and a different wrapping secret", async () => {
    const firstConfig = config();
    const vault = new WorkerSecretAccountKeyVault(firstConfig);
    const envelope = await vault.wrapAccountKey(randomArk(), context);
    const changed = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -1) + (envelope.ciphertext.endsWith("A") ? "B" : "A") };
    await expect(vault.unwrapAccountKey(changed, context))
      .rejects.toThrow("account_key_envelope_authentication_failed");
    await expect(new WorkerSecretAccountKeyVault(config()).unwrapAccountKey(envelope, context))
      .rejects.toThrow("account_key_envelope_authentication_failed");
  });

  it("fails closed when the Worker secret or key ID is missing or malformed", async () => {
    const ark = randomArk();
    await expect(new WorkerSecretAccountKeyVault({}).wrapAccountKey(ark, context))
      .rejects.toBeInstanceOf(AccountKeyVaultUnavailableError);
    await expect(new WorkerSecretAccountKeyVault({
      ACCOUNT_KEY_WRAPPING_SECRET: "not-base64url!",
      ACCOUNT_KEY_WRAPPING_KEY_ID: "account-wrap-v1",
    }).wrapAccountKey(ark, context)).rejects.toBeInstanceOf(AccountKeyVaultUnavailableError);
    await expect(new WorkerSecretAccountKeyVault({
      ACCOUNT_KEY_WRAPPING_SECRET: base64Url(new Uint8Array(16)),
      ACCOUNT_KEY_WRAPPING_KEY_ID: "account-wrap-v1",
    }).wrapAccountKey(ark, context)).rejects.toBeInstanceOf(AccountKeyVaultUnavailableError);
  });

  it("rejects malformed envelopes and non-256-bit recovery keys", async () => {
    const vault = new WorkerSecretAccountKeyVault(config());
    await expect(vault.wrapAccountKey(new Uint8Array(16), context))
      .rejects.toThrow("account_recovery_key_invalid");
    const envelope = await vault.wrapAccountKey(randomArk(), context);
    await expect(vault.unwrapAccountKey({ ...envelope, keyId: "other-key" }, context))
      .rejects.toThrow("account_key_envelope_invalid");
    await expect(vault.unwrapAccountKey({ ...envelope, nonce: "short" }, context))
      .rejects.toThrow("account_key_envelope_invalid");
  });
});
