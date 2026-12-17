/**
 * Port to a dedicated external KMS.
 *
 * This is deliberately only the contract: Cloudflare Worker secrets and Durable
 * Object storage are not implementations of this interface. Account setup must
 * fail closed until a provider-backed implementation is configured and tested.
 */
export type AccountKeyContext = {
  accountId: string;
  purpose: "sam-travels-account-recovery-key";
};

export type ProtectedAccountKey = {
  format: "sam-travels-kms-envelope-v1";
  provider: string;
  keyId: string;
  algorithm: string;
  ciphertext: string;
  context: AccountKeyContext;
};

export interface AccountKeyKms {
  /** Protect a freshly generated 256-bit ARK; never persist the plaintext. */
  wrapAccountKey(plaintextArk: Uint8Array, context: AccountKeyContext): Promise<ProtectedAccountKey>;
  /** Recover the same ARK only inside the trusted account-recovery operation. */
  unwrapAccountKey(envelope: ProtectedAccountKey, context: AccountKeyContext): Promise<Uint8Array>;
}

export class AccountKeyKmsUnavailableError extends Error {
  constructor() {
    super("account_key_kms_unavailable");
    this.name = "AccountKeyKmsUnavailableError";
  }
}

/**
 * Validate the KMS result at the boundary before it is persisted or used.
 * Provider adapters must additionally authenticate the response and enforce
 * account-bound encryption context server-side.
 */
export function assertProtectedAccountKey(
  value: unknown,
  expectedContext: AccountKeyContext,
): asserts value is ProtectedAccountKey {
  if (!value || typeof value !== "object") throw new Error("account_key_envelope_invalid");
  const envelope = value as Partial<ProtectedAccountKey>;
  if (envelope.format !== "sam-travels-kms-envelope-v1" ||
      typeof envelope.provider !== "string" || !envelope.provider ||
      typeof envelope.keyId !== "string" || !envelope.keyId ||
      typeof envelope.algorithm !== "string" || !envelope.algorithm ||
      typeof envelope.ciphertext !== "string" || !envelope.ciphertext ||
      !envelope.context || envelope.context.accountId !== expectedContext.accountId ||
      envelope.context.purpose !== expectedContext.purpose) {
    throw new Error("account_key_envelope_invalid");
  }
}
