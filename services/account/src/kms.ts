/**
 * @deprecated External KMS integration was removed from the initial design.
 * Use WorkerSecretAccountKeyVault from ./account-key-vault instead.
 */
export {
  AccountKeyVaultUnavailableError,
  WorkerSecretAccountKeyVault,
  type AccountKeyContext,
  type AccountKeyVaultConfig,
  type ProtectedAccountKey,
} from "./account-key-vault";
