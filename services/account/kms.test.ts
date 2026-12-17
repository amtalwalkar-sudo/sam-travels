import { describe, expect, it } from "vitest";
import { assertProtectedAccountKey, AccountKeyKmsUnavailableError, type AccountKeyKms } from "./src/kms";

const context = { accountId: "dbid:account12345678", purpose: "sam-travels-account-recovery-key" as const };
const envelope = {
  format: "sam-travels-kms-envelope-v1" as const,
  provider: "external-kms",
  keyId: "account-wrap-key-v1",
  algorithm: "provider-managed-aead",
  ciphertext: "opaque-ciphertext",
  context,
};

describe("external account-key KMS boundary", () => {
  it("accepts only a versioned envelope bound to the expected account and purpose", () => {
    expect(() => assertProtectedAccountKey(envelope, context)).not.toThrow();
    expect(() => assertProtectedAccountKey({ ...envelope, context: { ...context, accountId: "dbid:otheraccount123" } }, context))
      .toThrow("account_key_envelope_invalid");
    expect(() => assertProtectedAccountKey({ ...envelope, context: { ...context, purpose: "other" } }, context))
      .toThrow("account_key_envelope_invalid");
  });

  it("rejects incomplete envelopes rather than falling back to Worker secrets", () => {
    expect(() => assertProtectedAccountKey({ ...envelope, ciphertext: "" }, context))
      .toThrow("account_key_envelope_invalid");
    expect(new AccountKeyKmsUnavailableError().message).toBe("account_key_kms_unavailable");
  });

  it("defines only remote wrap and unwrap operations", () => {
    const unavailable: AccountKeyKms = {
      wrapAccountKey: async () => { throw new AccountKeyKmsUnavailableError(); },
      unwrapAccountKey: async () => { throw new AccountKeyKmsUnavailableError(); },
    };
    return expect(unavailable.wrapAccountKey(new Uint8Array(32), context))
      .rejects.toThrow("account_key_kms_unavailable");
  });
});
