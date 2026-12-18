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

The approved reset policy is Dropbox-account-based reset with an in-app warning, 24-hour cooldown, cancellation window, replay protection, and server-side rate limits. No external email delivery is implemented or claimed. Trusted-device confirmation is not mandatory.

Dropbox account control is the ultimate recovery authority. A takeover of the Dropbox account can therefore enable a reset; notification and cooldown provide warning and response time but do not eliminate this risk.

A reset must be able to recover the ARK even when the old PIN is forgotten. This requires server-side recovery escrow because Dropbox ownership must still permit recovery after the old PIN is forgotten. Keep the first implementation inside the existing Cloudflare account Worker; do not add AWS, Google Cloud, Akeyless, or a separate KMS subscription.

For the minimal implementation:
- Generate a random 256-bit server wrapping secret and configure it as a Cloudflare Worker secret. It must never be stored in Durable Object data, Dropbox, source control, or application configuration.
- Use a versioned AES-256-GCM envelope with a fresh random nonce and bind the verified Dropbox account ID plus a fixed purpose string as authenticated context.
- Store only ciphertext, nonce, and non-secret key-version metadata. Keep plaintext ARK in memory only for the minimum recovery operation and never log it.
- The Worker secret is a server-side trust anchor, not a dedicated KMS or equivalent to hardware-backed isolation. Worker code can access it; compromise of the Cloudflare account, deployment pipeline, or runtime could expose recovery authority. Document this trade-off plainly.
- Support key-version metadata and a deliberate rotation procedure. Never silently replace a wrapping secret while accounts depend on it.
- If the secret is absent, malformed, or the envelope cannot be verified, setup and recovery fail closed.
- Audit recovery operations using non-secret event IDs and coarse outcomes only.

The account service must be separate from the existing geocoder Worker. The geocoder has a different purpose and trust boundary.

## Setup and lifecycle

1. The client obtains a one-time identity nonce from the account service.
2. The client starts Dropbox authorization-code + PKCE with OIDC scopes and that nonce.
3. The account service validates the Dropbox ID token and binds the account using its verified `sub`.
4. The service provisions the account's OPAQUE registration and recovery state.
5. Generate the random ARK and create its protected account envelope.
6. Verify the envelope can be opened before marking setup complete.
7. Only after setup is verified may the app create its first backup using the ARK.

PIN change authenticates the existing PIN and replaces the OPAQUE registration record. The current ARK envelope is protected by the Worker wrapping secret, not by the PIN-derived OPAQUE export key, so this implementation preserves the same ARK by leaving that envelope unchanged. It does not perform a PIN-keyed ARK rewrap or re-encrypt backup archives; if PIN-keyed rewrapping is a hard product requirement, that is a separate architecture change before production.

Forgotten-PIN reset verifies Dropbox identity, creates a recovery transaction, displays an in-app warning, waits through the 24-hour cooldown, and replaces the OPAQUE registration record. The Worker-secret-protected ARK envelope remains unchanged. Use atomic version checks and one-time transaction consumption to prevent replay or concurrent stale writes.

## Storage boundaries

| Location | Allowed data |
| --- | --- |
| Dropbox | Encrypted backup archives and non-secret versioned account-envelope metadata |
| Account service | Verified Dropbox account ID, OPAQUE registration, recovery transaction state, rate-limit state |
| Cloudflare Worker secret | Server-side ARK wrapping secret; accessible to the account Worker only |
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
2. **Account-key bootstrap:** dedicated account Worker, per-account durable state, Cloudflare Worker-secret-backed recovery envelope, ARK provisioning, versioned envelope, and end-to-end setup verification.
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
- Setup fails closed if identity verification, the configured Worker wrapping secret, envelope verification, or account service is unavailable.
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

## Minimal recovery-key protection (no separate KMS)

The first implementation deliberately avoids a separate KMS account, subscription, or cloud billing setup. It uses a Cloudflare Worker secret as a server-side wrapping secret for the account ARK.

This is a simpler and less isolated security boundary than a dedicated KMS. It protects the ARK from exposure through ordinary Durable Object records and Dropbox backup storage, but it does not protect against compromise of the Cloudflare account, Worker deployment pipeline, or Worker runtime. The Worker can access the wrapping secret. This limitation must be documented; do not describe this design as equivalent to KMS or hardware-backed key protection.

Requirements:
- Generate a high-entropy 32-byte wrapping secret outside the application and configure it as the Cloudflare Worker secret `ACCOUNT_KEY_WRAPPING_SECRET`; configure the non-secret version label as `ACCOUNT_KEY_WRAPPING_KEY_ID` (initial value `account-wrap-v1`). Never commit the secret, expose it to clients, or store it in Durable Object data. The Wrangler config contains only the non-secret key-version label.
- Use AES-256-GCM with a fresh random nonce for each envelope. Bind the verified Dropbox account ID and a fixed purpose string as authenticated additional data.
- Persist only the encrypted ARK envelope and non-secret version metadata. Never persist plaintext ARK or PIN.
- Keep a key-version identifier in each envelope. This first slice supports one active wrapping secret only: do not rotate or replace it after account envelopes exist. Before production rotation is allowed, add a multi-version keyring and a tested rewrap migration so old envelopes remain readable.
- Limit use of the secret to the account Worker and keep plaintext ARK in memory only for the shortest possible operation.
- Missing configuration, invalid authentication tags, account-context mismatch, or service failure must fail closed.
- Keep recovery audit events free of PINs, ARKs, tokens, and ciphertext.

A dedicated KMS may be considered later only if the threat model or operational needs justify the additional cost and setup. It is not a prerequisite for the initial product.

### PIN protocol compatibility gate

Use a maintained implementation of final RFC 9807 OPAQUE so the six-digit PIN is not stored or used directly as an encryption key. Do not invent protocol primitives or use a plain salted PIN hash as a substitute.

#### Candidate review: Serenity Kit OPAQUE 1.1.1

The exact upstream source reviewed is Serenity Kit OPAQUE 1.1.1. Its JavaScript API provides client registration/login, server registration/login, and a stable client-only `exportKey`. The upstream Rust core uses `opaque-ke` 4.0.0 and identifies RFC 9807. The project references a 7ASecurity penetration test/white-box review; before production reliance, verify the report's scope and tested revision against the exact pinned source.

The published npm bundle is designed to inline the Wasm payload as base64 and initialize it from bytes. That default loader is not suitable for Cloudflare Workers. However, this does **not** make the protocol or its Wasm core inherently incompatible with Workers:

- Cloudflare Wrangler supports importing a `.wasm` file as a precompiled `WebAssembly.Module`.
- The `wasm-bindgen --target web` initializer accepts a precompiled `WebAssembly.Module`.
- The upstream Rust crate can therefore be built into a standalone Wasm artifact, with generated glue initialized from a static Worker module import rather than the published package's inline-byte loader.

The proposed adapter is a build-time/runtime packaging change only: pin the Serenity source revision and Rust dependency lock; compile the upstream crate for `wasm32-unknown-unknown`; generate `wasm-bindgen --target web` glue using the matching CLI; import the emitted `.wasm` as a Wrangler `CompiledWasm` module; initialize the generated glue with that module. Do not modify OPAQUE protocol primitives, ciphersuite, serialization, or message handling. Do not use dynamic `WebAssembly.compile` or `instantiate` on byte buffers in the Worker.

This adapter has now passed an **isolated Cloudflare Worker-runtime core probe** at pinned source revision `e7b7664bcd0ad80453a4fa256b08f7f67791f949`. The probe successfully initialized the statically imported precompiled Wasm module and completed OPAQUE registration, login, session-key agreement, and stable export-key checks. It currently runs both client and server calls inside the test Worker; it does **not** establish separate browser or Android WebView interoperability, persistent Worker-side registration, or production readiness. Build output and generated glue remain test-only.

#### Required compatibility proof

Use one pinned Serenity source revision and one ciphersuite/configuration for all three runtimes:

- **Cloudflare Worker:** static precompiled Wasm module import; initialize generated server glue; exercise server setup, registration response, login start and login finish under the actual Workers runtime.
- **Browser:** build the client glue from the same pinned source; exercise registration and login; verify the stable `exportKey`.
- **Android WebView:** run the same browser client build in the app's actual WebView runtime; exercise registration and login, including secure randomness and realistic device memory/time.
- **Cross-runtime agreement:** register from browser, log in from Android WebView, and vice versa, against the same Worker registration record. The two clients must derive byte-identical export keys. The Worker must never receive the PIN or client export key.
- **Negative/security cases:** wrong PIN, altered protocol messages, wrong account identifier, replayed completion, expired challenge, server setup mismatch, concurrent login attempts, and server restart/persistence.
- **Operational controls:** server setup persisted as a protected secret; registration records stored only in account-scoped Durable Object state; rate limits and anti-automation for six-digit PINs; no PIN/export-key logging; dependency provenance and audit scope; low-memory Android performance.
- **Protocol settings:** explicitly choose and test the RFC 9807 ciphersuite and Argon2id configuration. Do not silently rely on the library's memory-constrained default without measuring and reviewing it for this six-digit PIN use case.

Do not configure `OPAQUE_SERVER_SETUP` or deploy PIN endpoints until the production Worker tests and cross-runtime acceptance pass. The source contains fail-closed OPAQUE routes, not a deployed service. If the adapter cannot be built reproducibly or any runtime fails, evaluate another maintained, reviewed RFC 9807 implementation with explicit support for the affected runtime. Never fall back to draft-era OPAQUE or a plain PIN hash.

#### Dropbox-bound Worker integration

After successful server-side Dropbox OIDC verification, the account Worker creates a random 256-bit bearer session with a 15-minute lifetime. Only the SHA-256 digest is used as the Durable Object name; the session object stores the server-verified `dbid:` subject and expiry. The client does not choose the account identifier for OPAQUE routing. OPAQUE endpoints accept only the bearer session, resolve it server-side, and route to the account Durable Object derived from that verified subject.

The account Durable Object stores the OPAQUE registration record, short-lived single-use login server state, and account-level rate-limit window. `OPAQUE_SERVER_SETUP` is a separate Cloudflare Worker secret and is never stored in Durable Object data. It must remain unchanged while registration records exist; replacing it would invalidate those records, and no setup-secret rotation workflow is implemented. The Browser/Android client sends only OPAQUE protocol messages; the six-digit PIN and client export key remain on-device. The export key is stored through the existing credential-vault abstraction (Android Keystore bridge or encrypted Browser vault), not a duplicate vault.

Routes in the account Worker source:
- `POST /opaque/registration/start`
- `POST /opaque/registration/finish`
- `POST /opaque/login/start`
- `POST /opaque/login/finish`

These routes provide OPAQUE registration/login, account-scoped recovery authorization, PIN lifecycle, device enrollment/revocation, and account-ARK bootstrap/access. The final source/test slice hardens account-key bootstrap and concurrent recovery.


### Implementation safety gate

Account setup remains disabled until Dropbox identity verification, the Worker-secret-backed envelope wrap/unwrap round trip, and the selected PIN protocol's cross-runtime proof all pass. No account may be marked active and no backup may rely on the new account-key path before those checks succeed.

## Current implementation status

The PR contains Dropbox OIDC identity verification, a Worker-secret-backed AES-256-GCM account-key envelope, account-bound authenticated context, typed envelope metadata, and a bootstrap helper that generates a random 256-bit ARK and verifies a wrap/unwrap round trip before returning the protected envelope. Unit tests cover round-trip recovery, fresh nonces, wrong-account rejection, tampering, wrong secrets, malformed keys, missing configuration, and bootstrap fail-closed behavior. The old KMS module path is retained only as a deprecated re-export for source compatibility. The Worker secret is not configured in any environment, and no live Cloudflare wrap/unwrap round trip has been performed. The pinned Serenity Kit OPAQUE source revision `e7b7664bcd0ad80453a4fa256b08f7f67791f949` passes the isolated local Wrangler/Cloudflare Worker/DO browser proof. The actual Android Capacitor WebView also passes the pinned client + existing SecureVault persistence/restart acceptance test. The account Worker source now issues short-lived sessions only after Dropbox OIDC verification and exposes account-scoped OPAQUE registration/login routes that resolve the account from that server-issued session. The app has a client wrapper that sends only OPAQUE messages and stores the export key through the existing credential vault.

The implementation remains fail-closed outside configured test environments. The `OPAQUE_SERVER_SETUP` and `ACCOUNT_KEY_WRAPPING_SECRET` Worker secrets are not configured in production; no live Cloudflare Worker test or deployment has occurred. The pinned Serenity Kit client has passed isolated Worker compatibility and actual Android WebView SecureVault restart acceptance, but shared production Worker cross-runtime registration/login and reviewed Argon2id resource measurements remain final acceptance requirements. PIN lifecycle and user-facing account flows are source-implemented; device enrollment/revocation and account-ARK backup/restore are included in Slice 4. No account can be considered production-configured or recoverable until final integrated acceptance and live configuration are separately authorized.

### PIN lifecycle implementation (Slice 3)

The account Worker now supports PIN changes after a successful OPAQUE login and forgotten-PIN recovery after a fresh Dropbox-verified account session:

- PIN change uses a short-lived, digest-only, single-use grant issued after OPAQUE login. A version check and one-time consumption prevent stale or replayed changes from replacing a newer registration.
- Forgotten-PIN recovery is available only for an account with an existing OPAQUE registration. Starting recovery requires a valid Dropbox account session and reserves one account-scoped recovery transaction atomically.
- Recovery has a 24-hour server-enforced cooldown. The app displays an in-app warning, keeps the existing PIN active during the window, and allows cancellation before the cooldown expires. No email delivery is claimed or required.
- Recovery completion requires a fresh Dropbox identity session after the cooldown, then atomically replaces the OPAQUE registration record. Recovery start is limited to three attempts per account per 24 hours; login-start rate limiting remains in place.
- Both operations replace only the OPAQUE PIN registration record. They do not read, rotate, or rewrite the account recovery key envelope or encrypted backup archives. After recovery, the client logs in with the new PIN to retrieve the same ARK.
- The pending recovery registration record and cancellation handle are held through the existing credential vault. No PIN is persisted. A fresh Dropbox identity session is required after the existing 15-minute account-session expiry.
- Tests cover authenticated PIN change, wrong-PIN rejection, single-use grants, concurrent recovery reservation, cancellation, cooldown enforcement, recovery replay, and unchanged ARK envelope continuity.


- **Key-wrapping boundary:** this PIN lifecycle changes the OPAQUE registration record only. The existing ARK is encrypted under the Worker wrapping secret, independently of the PIN. The tests prove the same ARK remains available because the account envelope is not changed. This is not a PIN-keyed rewrap; do not describe it as one.

The lifecycle endpoints are source-implemented and remain subject to the complete PR CI and cross-runtime acceptance gates. No production Worker secrets have been configured and no deployment is authorized.

### User-facing account and device flows (Slice 4)

- The Backup settings surface now distinguishes first-time PIN setup from login on a new device. It reads registration status from the account Worker, allows a six-digit PIN to be set once, and exposes an explicit unlock action when the account ARK is not present in the current device vault.
- After successful PIN login, the existing credential-vault abstraction retains the OPAQUE export key and the same account ARK. The PIN itself is never persisted. A device with its ARK already stored does not prompt for the PIN during normal daily use.
- PIN change and forgotten-PIN recovery are exposed in the same settings surface. Recovery requires a Dropbox identity session no older than five minutes at both the UI and Worker boundary, uses the existing 24-hour cancellation window, and provides retry/status/cancel feedback.
- The account ARK now supplies the recovery key for new encrypted backup uploads and restores. On Android, the WorkManager backup-key adapter reads and writes the same account-scoped `SecureCredentialVault` entry used by the WebView OPAQUE client; it no longer maintains a separate backup-key vault or Keystore key. Scheduled native backups therefore use the ARK retrieved by PIN login. The UI no longer exposes a copyable recovery key or a manual recovery-key field; a replacement device signs in to the same Dropbox account and unlocks the same ARK with the account PIN. Backup archive formats and readers are unchanged.
- Each installation creates a P-256 device keypair and stores its private JWK through the existing secure credential vault. The public key and a generic device label are registered in the account-scoped Durable Object. The server-issued Dropbox session is bound to that device ID. For bound sessions, every authenticated account Worker request checks that the device remains active; revoking a device therefore invalidates its Worker session without rotating the PIN, ARK, or backup archives. This does not remotely revoke Dropbox OAuth tokens or erase ARK/backup copies already stored on that device, so it is not a remote-wipe guarantee.
- Legacy sessions created before device enrollment remain temporarily unbound and continue only until their existing 15-minute expiry; the updated app enrolls the installation when it reconnects. A revoked installation must re-verify Dropbox ownership before it can enroll a new device identity. Device revocation blocks future account Worker requests but cannot remotely revoke Dropbox OAuth tokens or erase locally stored ARK/backup copies.
- Browser rendered acceptance covers Dropbox connection retry, PIN setup/change/recovery cancellation, device revocation, account-ARK-gated backup/restore, and restore checkpoint verification/rollback. Android WebView acceptance continues to exercise the pinned OPAQUE client and SecureVault persistence across WebView restart.
- No external email notification provider is introduced. Recovery warning and cancellation remain in-app only. No production secrets, deployment, or merge are authorized by this slice.



### Account-key bootstrap and recovery completion (Slice 5 — final)

- Successful OPAQUE login finish issues a cryptographically random 256-bit, account-scoped, single-use grant. Only the SHA-256 digest of the grant is persisted in the account Durable Object; the grant expires after 60 seconds.
- The account-key access endpoint derives the Dropbox account identity from the server-verified, bearer-bound account session. It does not trust a caller-supplied account ID to select another account. The grant is consumed atomically with the account-envelope read-or-create operation.
- First access generates one random 256-bit ARK, wraps it with AES-256-GCM using the existing ACCOUNT_KEY_WRAPPING_SECRET, authenticates the Dropbox account ID and purpose as associated data, verifies a successful unwrap, and persists only the protected envelope and non-secret metadata.
- Subsequent authenticated logins unwrap and return the same ARK. Concurrent first logins with distinct grants converge on the single envelope committed by the Durable Object transaction; a replayed grant cannot retrieve the key again.
- The client accepts the ARK only after OPAQUE login and grant validation, then stores it in the existing account-scoped secure credential vault. The Android WorkManager adapter reads the same entry. No second vault, PIN-derived wrapping key, backup format, KMS, or external recovery account is added.
- Slice 5 acceptance covers one-time grant replay, cross-account isolation, same-grant concurrency, distinct-grant concurrent bootstrap, wrong-account envelope context, modified ciphertext authentication, missing wrapping secret, same-ARK subsequent login, and confirmation that plaintext ARK is not persisted.
- The Worker wrapping secret is a Cloudflare secret, not a checked-in Wrangler variable. It has not been configured in production; no live Cloudflare bootstrap/restore or deployment is claimed. The source/test slice can pass CI while production account provisioning remains disabled until secret provisioning and live acceptance are separately authorized.