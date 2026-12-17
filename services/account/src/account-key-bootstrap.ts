import {
  type AccountKeyContext,
  type AccountKeyVault,
  type ProtectedAccountKey,
} from "./account-key-vault";

/**
 * Creates a fresh 256-bit account recovery key and proves the configured vault
 * can recover it before returning the protected envelope. Plaintext key bytes
 * are cleared from the local buffers before this operation completes.
 */
export async function bootstrapAccountKey(
  vault: AccountKeyVault,
  accountId: string,
): Promise<ProtectedAccountKey> {
  const context: AccountKeyContext = {
    accountId,
    purpose: "sam-travels-account-recovery-key",
  };
  const ark = crypto.getRandomValues(new Uint8Array(32));
  let recovered: Uint8Array | undefined;
  try {
    const envelope = await vault.wrapAccountKey(ark, context);
    recovered = await vault.unwrapAccountKey(envelope, context);
    if (recovered.length !== ark.length) throw new Error("account_key_bootstrap_verification_failed");
    let difference = 0;
    for (let index = 0; index < ark.length; index += 1) difference |= ark[index] ^ recovered[index];
    if (difference !== 0) throw new Error("account_key_bootstrap_verification_failed");
    return envelope;
  } finally {
    ark.fill(0);
    recovered?.fill(0);
  }
}
