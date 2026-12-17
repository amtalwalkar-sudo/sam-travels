# Dropbox Account Identity and Recovery Design

Status: approved architecture baseline; implementation not yet complete.

## Product decision

Sam Travels uses the driver's existing Dropbox account as the account identity. There is one freely changeable PIN per Sam Travels account. Dropbox remains the encrypted-backup storage provider. The driver must never need to view, copy, store, or type a recovery key.

This is a brand-new setup. There are no existing backup archives or device recovery keys that need to be migrated. Do not implement legacy-key enrollment or historical-key inventory as part of initial account setup.

## User-visible experience (approved)

Keep the driver's experience to the following:

- First setup: connect Dropbox and choose one six-digit PIN.
- Normal use: backups continue automatically to Dropbox; no routine PIN prompt and no recovery-key handling.
- New phone: sign in to the same Dropbox account, enter the PIN, and restore.
- Forgotten PIN: sign in to the original Dropbox account, verify ownership, choose a new six-digit PIN, and restore. No recovery key, separate recovery account, or manual key entry.
- PIN change: authenticate with the current PIN and choose a new one. Re-protect the same ARK; do not rewrite backup archives.

Notification, a short cancellation window, rate limits, and replay/concurrency protection are behind-the-scenes safeguards for forgotten-PIN reset. They must not introduce a recovery key or another account into the driver's recovery flow. Dropbox account takeover remains a recovery risk and must be stated clearly in security documentation.

## Identity

Use Dropbox OpenID Connect (OIDC), not email address or display name, as the identity proof.

Dropbox OIDC requires the `openid` scope and at least one of `profile` or `email`. The signed ID token's `sub` claim is the Dropbox account ID (for example, a `dbid:` identifier). Email is mutable and must never be the account primary key.

Dropbox currently documents OIDC as a developer preview. Before production rollout:
- Enable the required OIDC scopes in the Dropbox app's developer-console permissions.
- Verify the actual app's authorization-code + PKCE flow on Browser and Android.
- The account service must validate the ID token signature using Dropbox's published JWKS, and validate issuer, audience, expiry, issued-at time, and a one-time server-issued nonce.
- Never trust an ID token merely because the client decoded it. Never accept a client-supplied account ID as proof of identity.
- Do not send Dropbox refresh/access tokens to the account service.

Dropbox OIDC references:
- https://docs.dropboxapi.com/dropbox-api/docs/oidc
- https://www.dropbox.com/.well-known/openid-configuration
- https://www.dropbox.com/.well-known/jwks

## Key hierarchy

- Generate one random 256-bit Account Recovery Key (ARK) during account setup.
- Keep the ARK out of ordinary application data, logs, analytics, and user interfaces.
- Each backup continues to use its own random 256-bit DEK and AES-256-GCM payload encryption.
- The ARK wraps each backup DEK using the existing recovery-key envelope in the current backup package format.
- PIN authentication protects access to the account key envelope; the PIN is not itself an encryption key.
- Keep existing backup-encryption-v1 and backup-encryption-v2 readers unchanged for compatibility. New account-based backups use the existing v2 recovery-key-only wire format unless a future, separately versioned format is justified.

## PIN authentication

Use a maintained implementation of final OPAQUE as specified by RFC 9807. Do not implement OPAQUE primitives or protocol messages from scratch. Before selecting a package, verify:
- It implements final RFC 9807 rather than an obsolete draft.
- Browser, Android WebView, and Cloudflare Workers runtime compatibility.
- Maintenance status, security audit scope, dependency provenance, and reproducible package version.
- The exact client export-key and server-record APIs needed for the ARK envelope.

The service stores OPAQUE registration records, not plaintext PINs. Apply account-level and network-level abuse controls. A short PIN is low entropy; an ordinary salted hash or a PIN-derived Dropbox envelope is not sufficient protection against offline guessing.

## Recovery authority

The approved reset policy is Dropbox-account-based reset with notification, cooldown, cancellation window, replay protection, and server-side rate limits. Trusted-device confirmation is not mandatory.

Dropbox account control is the ultimate recovery authority. A takeover of the Dropbox account can therefore enable a reset; notification and cooldown provide warning and response time but do not eliminate this risk.

A reset must be able to recover the ARK even when the old PIN is forgotten. This requires a protected server-side recovery authority (for example, KMS-wrapped escrow). Treat that service as a highly trusted security boundary:
- Restrict decryption permissions to the account-recovery workload.
- Use workload identity federation and short-lived credentials where supported; do not commit cloud access keys.
- Audit recovery operations without logging secrets.
- Never return or persist plaintext ARK beyond the minimum in-memory operation needed to create the new envelope.
- Document service/KMS compromise and disaster-recovery consequences.

The account service must be separate from the existing geocoder Worker. The geocoder has a different purpose and trust boundary.

## Setup and lifecycle

1. The client obtains a one-time identity nonce from the account service.
2. The client starts Dropbox authorization-code + PKCE with OIDC scopes and that nonce.
3. The account service validates the Dropbox ID token and binds the account using its verified `sub`.
4. The service provisions the account's OPAQUE registration and recovery state.
5. Generate the random ARK and create its protected account envelope.
6. Verify the envelope can be opened before marking setup complete.
7. Only after setup is verified may the app create its first backup using the ARK.

PIN change authenticates the existing PIN, recovers the ARK, and creates a new versioned envelope. It must not re-encrypt backup archives.

Forgotten-PIN reset verifies Dropbox identity, creates a recovery transaction, sends notification, waits through the configured cooldown, and then re-protects the same ARK under the newly registered PIN. Use atomic version checks and one-time transaction consumption to prevent replay or concurrent stale writes.

## Storage boundaries

| Location | Allowed data |
| --- | --- |
| Dropbox | Encrypted backup archives and non-secret versioned account-envelope metadata |
| Account service | Verified Dropbox account ID, OPAQUE registration, recovery transaction state, rate-limit state |
| KMS | Server-side wrapping key / protected escrow boundary |
| Browser vault | Local Dropbox OAuth credentials and device session material |
| Android Keystore | Local Dropbox OAuth credentials and device session material |
| Logs/analytics | Non-secret event IDs and coarse failure categories only |

Do not store plaintext PIN, ARK, Dropbox tokens, backup plaintext, or unwrapped DEKs in logs, analytics, ordinary preferences, or WorkManager input.

## Existing repository integration points

- `packages/features/backup/dropbox-oauth.ts`: existing Dropbox authorization-code + PKCE flow and token vault.
- `packages/features/backup/crypto.ts`: existing per-backup DEK, AES-GCM and recovery-key envelope implementation.
- `apps/web/src/backup-service.ts`: Browser/Android Dropbox session construction.
- `apps/web/src/backup-runtime.ts`: current runtime-specific backup/restore adapters.
- `apps/web/src/ui/BackupPanel.tsx`: current backup setup and recovery-key UI; replace recovery-key exposure only after account setup is complete.
- `android/app/src/main/java/in/samtravels/app/DailyDropboxBackupWorker.kt`: unattended backup path; must obtain account ARK from a protected native account-session/vault interface without placing key material in WorkManager input.
- `android/app/src/main/java/in/samtravels/app/BackupRecoveryKeyVault.kt`: existing local recovery-key vault; do not repurpose or delete until account-key storage is implemented and tested.

## Implementation slices

1. **Dropbox identity slice:** OIDC authorization, server-issued nonce, ID-token verification, stable account-ID binding, account-switching tests, and Browser/Android PKCE acceptance. No PIN or ARK provisioning until server-side identity verification is working.
2. **Account-key bootstrap:** dedicated account Worker, per-account durable state, KMS-backed recovery authority, ARK provisioning, versioned envelope, and end-to-end setup verification.
3. **PIN lifecycle:** final OPAQUE registration/authentication, PIN change, cooldown-based Dropbox-only reset, notifications, replay/concurrency protection.
4. **Client integration:** Browser vault, Android Keystore, native background worker, backup panel UX, and no-recovery-key UI.
5. **Security and compatibility acceptance:** cross-platform tests, failure injection, KMS/service outages, backup restore, and confirmation that v1/v2 readers remain unchanged.

## Acceptance requirements

- Account identity is always derived from a server-verified Dropbox OIDC `sub`.
- Wrong Dropbox account cannot access another account's key material.
- OIDC nonce is one-time, server-issued, short-lived, and atomically consumed.
- No email/display-name account binding.
- No plaintext PIN or ARK in storage/logs/analytics.
- PIN changes and resets preserve the same ARK and never rewrite backup archives.
- A replacement device can sign in with Dropbox, set a new PIN after authorized reset, and restore the account's backups.
- Concurrent/replayed reset requests cannot overwrite newer key-envelope versions.
- Android background backup can use protected account key material after the app is closed, without putting secrets in WorkManager input.
- Existing v1/v2 backup readers and golden fixtures continue to pass.
- Setup fails closed if identity verification, KMS, envelope verification, or account service is unavailable.
- No account setup is considered complete until a test backup can be decrypted after a simulated fresh-device recovery.

## Explicit non-goals

- No migration of historical backups or device-local recovery keys; the deployment starts empty.
- No separate username/password system.
- No Dropbox password collection or storage.
- No custom cryptographic primitives or home-grown PAKE.
- No unrelated changes to geocoding, driver workflow, GPS, or backup payload schemas.

## Multi-device foundation (approved)

- One Dropbox-verified account owns one ARK and one PIN registration, independent of device count.
- Each device receives a server-issued device ID and registers a public key; the corresponding private key stays in Android Keystore or the browser's protected credential store.
- Device authorization, revocation, and last-seen state are account-scoped. Revoking one device must not rotate the account ARK or affect other devices.
- Device records and account key-envelope revisions are separate from backup archive records.
- The account model is revisioned so concurrent device enrollment, PIN changes, and recovery cannot silently overwrite newer state.
- Future synchronization must use explicit per-object revisions/conflict handling. Dropbox backup archives remain immutable backup objects; they are not repurposed as a live sync database.
- Full synchronization, conflict resolution UI, and live multi-device data replication are explicitly deferred.

## KMS implementation gate

`services/account/src/kms.ts` defines the provider-neutral, fail-closed account-key KMS contract. It is not itself a KMS provider or a production encryption implementation.

- Do not put the wrapping key in Worker secrets, Secrets Store, Durable Object storage, or application configuration.
- Do not mark account setup complete until a dedicated external KMS provider is selected, configured, and its wrap/unwrap round trip is verified.
- The KMS provider must support workload authentication without a long-lived credential embedded in the account Worker, account-bound authenticated encryption context, audit events, key rotation/versioning, and documented availability/recovery behavior.
- The account Worker may receive the ARK only for the minimum in-memory operation needed to wrap/unwrap it; the KMS master/wrapping key itself must never leave the provider.
- The provider choice remains open. Cloudflare is approved as the account/recovery runtime, not as a replacement KMS. Akeyless is only a candidate pending confirmation that the free plan supports the required workload-authentication flow and production-safe service use.

## Provider compatibility decision (checked 2026-12-18)

Cloudflare is approved as the account/recovery runtime. It is not the KMS.

Provider checks:
- **Akeyless Free:** includes one DFC/Classic encryption key and API-key authentication, but excludes OAuth2/JWT and SAML/OIDC/LDAP authentication, excludes Multi-Cloud KMS, and retains only three days of audit logs. Akeyless explicitly says API-key authentication is not recommended for production. This does not meet the production workload-identity requirement; do not deploy it using a permanent API key as a workaround.
- **Google Cloud KMS via Cloudflare federation:** technically compatible. Cloudflare's federated credential binding can call Google APIs using short-lived credentials that are not exposed to Worker code. However, Google Cloud KMS requires a billing-enabled Google Cloud project. It therefore does not satisfy the user's no-payment-details constraint unless the user separately approves creating/enabling billing.
- **AWS KMS via Cloudflare federation:** technically compatible but requires an AWS account and billing setup; it does not satisfy the user's previously stated no-AWS/no-card constraint.
- **Cloudflare Secrets Store / Worker secrets:** not a KMS. Worker code can read those values; do not use them to hold the master wrapping key.

**Decision:** no provider currently verified meets all three requirements simultaneously: dedicated KMS, Cloudflare-native workload identity without a permanent Worker API key, and no payment details / paid cloud account. Do not select Akeyless Free as a production workaround. Do not configure Google Cloud or AWS billing without explicit user approval.

### PIN protocol compatibility gate

OPAQUE must implement final RFC 9807, not an obsolete draft. The current candidate ecosystem includes `opaque-ke` (Rust) and `@serenity-kit/opaque` (WASM wrapper), but the package's published documentation contains mixed historical statements about RFC finalization, and Cloudflare Workers restrict dynamic WebAssembly compilation/instantiation. Before adding it as a production dependency, run a small compatibility proof against the exact pinned package version in:
- Cloudflare Workers (server-side registration/login),
- Browser (client registration/login),
- Android WebView (client registration/login).

The proof must establish final RFC 9807 conformance, compatible WASM loading, stable export-key behavior, and cross-runtime registration/login interoperability. Do not implement OPAQUE primitives manually or store a PIN hash as a substitute.

### Implementation safety gate

Until a KMS provider is explicitly selected and a deployed wrap/unwrap round trip succeeds using Cloudflare workload identity, account setup remains disabled. Until the OPAQUE cross-runtime proof passes, PIN registration/login endpoints remain disabled. Until both pass, no ARK may be provisioned, no account may be marked active, and no backup may rely on the new account-key path.

## Current implementation status

The existing PR contains Dropbox OIDC identity verification plus the typed KMS port and revisioned multi-device account model. It does not yet contain a provider-backed KMS adapter, OPAQUE PIN registration/authentication, ARK provisioning, device enrollment endpoints, PIN reset, notifications/cooldown, or client/native integration. These remain implementation and acceptance work; no account can be marked configured or recoverable yet.
