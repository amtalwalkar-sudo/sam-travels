import { describe, expect, it } from "vitest";
import { bootstrapAccountKey } from "./src/account-key-bootstrap";
import { WorkerSecretAccountKeyVault } from "./src/account-key-vault";

function secret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}

describe("account recovery-key bootstrap", () => {
  it("creates a protected envelope only after a successful unwrap verification", async () => {
    const vault = new WorkerSecretAccountKeyVault({
      ACCOUNT_KEY_WRAPPING_SECRET: secret(),
      ACCOUNT_KEY_WRAPPING_KEY_ID: "account-wrap-v1",
    });
    const envelope = await bootstrapAccountKey(vault, "dbid:account12345678");
    expect(envelope.format).toBe("sam-travels-worker-envelope-v1");
    expect(envelope.context.accountId).toBe("dbid:account12345678");
  });

  it("fails closed when the wrapping secret is unavailable", async () => {
    const vault = new WorkerSecretAccountKeyVault({});
    await expect(bootstrapAccountKey(vault, "dbid:account12345678"))
      .rejects.toThrow("account_key_vault_unavailable");
  });

  it("rejects an unverified Dropbox subject", async () => {
    const vault = new WorkerSecretAccountKeyVault({
      ACCOUNT_KEY_WRAPPING_SECRET: secret(),
      ACCOUNT_KEY_WRAPPING_KEY_ID: "account-wrap-v1",
    });
    await expect(bootstrapAccountKey(vault, "not-a-dropbox-account"))
      .rejects.toThrow("account_key_context_invalid");
  });
});
