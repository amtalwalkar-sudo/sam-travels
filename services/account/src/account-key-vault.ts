/**
 * Minimal account-recovery key envelope backed by a Cloudflare Worker secret.
 * This is not a KMS: Worker code can access the wrapping secret.
 */
export type AccountKeyContext = {
  accountId: string;
  purpose: "sam-travels-account-recovery-key";
};
export type ProtectedAccountKey = {
  format: "sam-travels-worker-envelope-v1";
  provider: "cloudflare-worker-secret";
  keyId: string;
  algorithm: "AES-256-GCM";
  nonce: string;
  ciphertext: string;
  context: AccountKeyContext;
};
export type AccountKeyVaultConfig = {
  ACCOUNT_KEY_WRAPPING_SECRET?: string;
  ACCOUNT_KEY_WRAPPING_KEY_ID?: string;
};
export class AccountKeyVaultUnavailableError extends Error {
  constructor() {
    super("account_key_vault_unavailable");
    this.name = "AccountKeyVaultUnavailableError";
  }
}
const PURPOSE = "sam-travels-account-recovery-key" as const;
const FORMAT = "sam-travels-worker-envelope-v1" as const;
const PROVIDER = "cloudflare-worker-secret" as const;
const ALGORITHM = "AES-256-GCM" as const;
const ARK_BYTES = 32;
const NONCE_BYTES = 12;
function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid_base64url");
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (encodeBase64Url(bytes) !== value) throw new Error("noncanonical_base64url");
  return bytes;
}
function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
}
function additionalData(context: AccountKeyContext): Uint8Array {
  return new TextEncoder().encode([PURPOSE, context.accountId, FORMAT].join(String.fromCharCode(0)));
}
function assertContext(context: AccountKeyContext): void {
  if (!context || typeof context.accountId !== "string" ||
      !/^dbid:[A-Za-z0-9_-]{8,}$/.test(context.accountId) || context.purpose !== PURPOSE) {
    throw new Error("account_key_context_invalid");
  }
}
function readConfig(config: AccountKeyVaultConfig): { keyId: string; secret: Uint8Array } {
  const keyId = config.ACCOUNT_KEY_WRAPPING_KEY_ID;
  const encodedSecret = config.ACCOUNT_KEY_WRAPPING_SECRET;
  if (!keyId || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId) || !encodedSecret) {
    throw new AccountKeyVaultUnavailableError();
  }
  try {
    const secret = decodeBase64Url(encodedSecret);
    if (secret.length !== 32) throw new Error("invalid_key_length");
    return { keyId, secret };
  } catch {
    throw new AccountKeyVaultUnavailableError();
  }
}
async function importWrappingKey(secret: Uint8Array): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey("raw", asArrayBuffer(secret), { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally {
    secret.fill(0);
  }
}
export interface AccountKeyVault {
  wrapAccountKey(ark: Uint8Array, context: AccountKeyContext): Promise<ProtectedAccountKey>;
  unwrapAccountKey(envelope: ProtectedAccountKey, context: AccountKeyContext): Promise<Uint8Array>;
}
export class WorkerSecretAccountKeyVault implements AccountKeyVault {
  constructor(private readonly config: AccountKeyVaultConfig) {}
  async wrapAccountKey(ark: Uint8Array, context: AccountKeyContext): Promise<ProtectedAccountKey> {
    assertContext(context);
    if (!(ark instanceof Uint8Array) || ark.length !== ARK_BYTES) throw new Error("account_recovery_key_invalid");
    const { keyId, secret } = readConfig(this.config);
    const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    const key = await importWrappingKey(secret);
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: asArrayBuffer(nonce), additionalData: asArrayBuffer(additionalData(context)), tagLength: 128 },
      key, asArrayBuffer(ark),
    );
    return {
      format: FORMAT, provider: PROVIDER, keyId, algorithm: ALGORITHM,
      nonce: encodeBase64Url(nonce), ciphertext: encodeBase64Url(new Uint8Array(encrypted)),
      context: { accountId: context.accountId, purpose: PURPOSE },
    };
  }
  async unwrapAccountKey(envelope: ProtectedAccountKey, context: AccountKeyContext): Promise<Uint8Array> {
    assertContext(context);
    if (!envelope || envelope.format !== FORMAT || envelope.provider !== PROVIDER ||
        envelope.algorithm !== ALGORITHM || envelope.keyId !== this.config.ACCOUNT_KEY_WRAPPING_KEY_ID ||
        !envelope.context || envelope.context.accountId !== context.accountId ||
        envelope.context.purpose !== PURPOSE) throw new Error("account_key_envelope_invalid");
    const { secret } = readConfig(this.config);
    let nonce: Uint8Array;
    let ciphertext: Uint8Array;
    try {
      nonce = decodeBase64Url(envelope.nonce);
      ciphertext = decodeBase64Url(envelope.ciphertext);
    } catch {
      throw new Error("account_key_envelope_invalid");
    }
    if (nonce.length !== NONCE_BYTES || ciphertext.length !== ARK_BYTES + 16) {
      throw new Error("account_key_envelope_invalid");
    }
    try {
      const key = await importWrappingKey(secret);
      const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: asArrayBuffer(nonce), additionalData: asArrayBuffer(additionalData(context)), tagLength: 128 },
        key, asArrayBuffer(ciphertext),
      );
      const ark = new Uint8Array(plaintext);
      if (ark.length !== ARK_BYTES) throw new Error("invalid_ark_length");
      return ark;
    } catch {
      throw new Error("account_key_envelope_authentication_failed");
    }
  }
}
