import type { ProtectedAccountKey } from "./account-key-vault";

/**
 * Account/device records are intentionally independent of backup archives.
 * This permits several authorized devices now and later synchronization
 * without changing the account identity or backup encryption formats.
 */
export type AccountStatus = "pending" | "active" | "recovery-pending" | "suspended";

export type AccountRecord = {
  schemaVersion: 1;
  accountId: string; // Server-verified Dropbox OIDC subject (dbid:...).
  status: AccountStatus;
  keyEnvelope?: ProtectedAccountKey; // Authenticated, account-bound encrypted ARK envelope.
  keyEnvelopeVersion: number;
  createdAt: number;
  updatedAt: number;
};

export type DeviceRecord = {
  schemaVersion: 1;
  deviceId: string; // Random server-issued identifier; not a user/device fingerprint.
  accountId: string;
  publicKey: string; // Device public key only; private key remains in OS secure storage.
  status: "pending" | "active" | "revoked";
  createdAt: number;
  lastSeenAt?: number;
  revokedAt?: number;
};

export type AccountRevision = {
  revision: number;
  updatedAt: number;
};

/**
 * Future sync metadata must be per-object/per-device and revisioned. Do not
 * treat Dropbox backup archives as a mutable shared-sync database.
 */
export type SyncReadinessMetadata = {
  schemaVersion: 1;
  accountId: string;
  revision: number;
  updatedAt: number;
};
