# Phase 6 — manual setup and acceptance guide

This guide is for the owner of the Sam Travels Dropbox app and the person validating the deployed PWA first, followed by the installed Android app after software readiness. Do not put Dropbox secrets, OAuth tokens, backup passphrases, or recovery keys in GitHub issues, pull requests, chat, screenshots, or source files.

## Current implementation status

The PR contains the encrypted backup format, consistent browser/Room snapshots, checkpointed restore and rollback, Dropbox OAuth 2.0 Authorization Code + PKCE, token refresh, Android Keystore storage, browser encrypted credential vault, network-policy gateway, upload/download/history, retry/backoff, and retention.

Historical Phase 6 implementation CI evidence: [run #308](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/41835374476) on head `b0e70d45db3becb8e53f8b756503e9da7fa25c25`; web and Android jobs passed, including Android emulator instrumentation and unsigned release assembly. This is not the latest repository CI run. CI uses mocked Dropbox endpoints; it does not validate a real Dropbox app or a physical phone. Current post-merge CI and release status is tracked in [PR #97 Architecture Conformance](PR_97_ARCHITECTURE_CONFORMANCE.md).

**Phase 6 implementation evidence is recorded; final acceptance remains open.** Live Dropbox account authorization, encrypted upload, remote discovery/download, and restore are required software acceptance and must be verified before physical-device testing. Physical Android/OEM acceptance is a separate later stage. Android WorkManager scheduling and the Keystore-protected recovery-key-only V2 worker have automated retry and interoperability coverage, but those checks do not prove physical-device execution.

## Part A — verify the Sam Travels Dropbox application configuration

1. Sign in to the Dropbox account that should own Sam Travels backups.
2. Open the [Dropbox App Console](https://www.dropbox.com/developers/apps) and select the existing **Sam Travels** app, not the legacy KFE Backup app. Do not create a second app for this acceptance run.
3. Confirm **Scoped access** and **App folder** access, with only these scopes enabled:
   - `files.metadata.read`
   - `files.content.read`
   - `files.content.write`
4. Confirm OAuth 2.0 Authorization Code with PKCE and offline/refresh-token access. Do not enable the legacy implicit grant.
5. Confirm the exact deployed PWA HTTPS origin and pathname are registered as a redirect URI. The PWA callback is its current `window.location.origin + window.location.pathname`; the URI must match exactly.
6. Keep the Android callback registered as `samtravels://oauth` for the later physical-device acceptance stage.
7. The Dropbox app key is a public client identifier. Sam Travels uses its configured public client ID; no app secret, access token, or refresh token belongs in the client, source control, screenshots, or chat.

## Part B — connect Dropbox through the deployed PWA (live software acceptance)

1. Open the deployed Sam Travels PWA at its registered HTTPS origin.
2. Open **Settings → Backup**.
3. Tap **Connect Dropbox**. Sam Travels should open Dropbox's own authorization page.
4. Sign in to the intended Dropbox account if asked, then approve the Sam Travels App Folder permissions.
5. Return to the same PWA tab. Wait for the Backup panel to show **CONNECTED**. The callback and token exchange should complete automatically.
6. If Dropbox reports an invalid redirect URI, stop and capture only the non-secret error text. Correct the registered URI to the exact deployed origin/path; do not switch to an insecure token flow.
7. Never share the authorization URL, callback URL, authorization code, access token, or refresh token.

## Part C — create and verify the first encrypted backup

1. In **Settings → Backup**, tap **Back up now**. The app creates an encrypted backup and securely retains the generated recovery key; it does not ask for a Dropbox password or a backup passphrase.
2. Wait for the success message confirming the encrypted backup was uploaded.
3. Tap **Show recovery key for another device**, then copy the key and save it in a password manager or another secure location outside the app. Anyone with this key can decrypt the backup. Never send it in chat or store it in the repository.
4. Refresh backup history. Confirm a new `.stbackup` item appears.
5. In Dropbox, confirm the object is present in the Sam Travels App Folder. Do not share screenshots containing account identifiers or private files.

## Part D — verify refresh, offline behavior, and retention

1. Close and reopen the deployed PWA. Confirm Dropbox still shows as connected after the browser session restarts.
2. With network connectivity available, refresh backup history. This should refresh an expired short-lived access token using the stored refresh token.
3. Disable Wi-Fi/mobile data or enable airplane mode in Android quick settings, then try refreshing history. The app should report the offline condition without clearing local credentials or backup history.
4. Restore connectivity and retry history refresh. Also confirm local disconnect remains available while offline; remote token revocation may be unavailable, but local credentials must still be cleared safely.
5. Create at least three test backups. Set retention to keep one backup and protect a different selected backup. Apply retention.
6. Confirm the newest backup and the explicitly protected backup remain. Confirm only the expected older unprotected item was deleted.
7. Restore the device's normal network settings after testing.

## Part E — restore safety test (use disposable test data only)

**Restore replaces the current workspace. Do not do this against business data you need to keep.**

1. Use a test workspace with disposable records, or first export and independently preserve anything important.
2. Create an encrypted backup and securely save the generated recovery key.
3. Add a harmless test record after the backup so the current workspace differs from the backup.
4. Select the backup, enter the recovery key from the device that created it, and tick the explicit replacement confirmation.
5. Restore. The app must create a local recovery checkpoint before replacing records.
6. Verify that the restored workspace matches the selected backup and that the local checkpoint remains listed as unverified.
7. If the restored workspace is wrong, use **Roll back** on that checkpoint and confirm the pre-restore test record returns.
8. Only after inspecting and accepting the restored workspace should you choose **Verify and discard checkpoint**.
9. Repeat once with an incorrect recovery key. It must fail before replacing the current workspace and must leave the current data intact.

## Part F — physical Android resilience checks

Perform these only after Parts A–E work. Keep the phone charged and do not use important data for destructive restore tests.

1. Connect Dropbox, create a backup, then force-stop and reopen Sam Travels. Confirm the secure credential remains readable and history can refresh.
2. Begin Dropbox authorization, complete it in the external browser, and return to Sam Travels while the app is already running. Confirm the warm-start callback is consumed.
3. Repeat authorization after force-stopping Sam Travels before returning from the browser. Confirm the cold-start callback is consumed.
4. Disconnect Wi-Fi/mobile data using Android quick settings, reopen the app, and confirm local driver records and recovery controls remain usable. Restore connectivity when ready.
5. Start a test restore, then exercise the checkpoint/rollback controls. Do not kill the app during a destructive restore against real data.
6. Reboot the phone and confirm the unique daily WorkManager job remains scheduled. With the device offline, confirm the worker defers without a Dropbox request; restore connectivity and confirm eligible work can resume.
7. Exercise offline deferral, then restore connectivity and confirm WorkManager retries. Toggle the Android lock screen during a scheduled run and confirm Keystore-protected key access behaves safely (defer/retry rather than upload an unencrypted package).
8. Enable battery optimization/Doze and observe that execution may be delayed; record actual execution time rather than assuming an exact 24-hour run.
9. Record Android version, device model, app build/version, the exact step, and the non-secret error text for any failure. Never include access tokens, refresh tokens, passphrases, recovery keys, authorization codes, or full callback URLs.

## Part G — daily backup scheduling gate

Android WorkManager scheduling is implemented in this PR but is not yet accepted on a physical device. Do not treat CI compilation as proof of daily execution. The PWA remains best-effort-on-next-open only. The native worker uses a stable, user-saved recovery key protected at rest by Android Keystore; it does not require or persist a passphrase.

Before accepting unattended jobs, verify:
- A durable unique schedule and bounded retry state that survives process death/reboot (automated scheduling semantics are implemented; reboot acceptance still requires a physical device).
- A background-safe encryption key strategy for Android using Keystore, without persisting the user's passphrase.
- A PWA strategy that works only where the browser supports the required background execution and can safely access the encryption material without persisting a plaintext passphrase.
- NetworkGateway enforcement, bounded retries, idempotent backup naming/upload, and user-visible last-success/last-failure state.
- Tests for app termination, reboot, locked-device/Keystore availability, revoked Dropbox authorization, offline periods, retry exhaustion, and duplicate job execution. The shared fixture verifies native V2 output with the TypeScript restore parser; worker resilience tests cover interrupted-I/O retry decisions and re-checking connected-network availability before retry.

This gate requires CI plus physical-device acceptance. The implementation is present, but Phase 6 remains open until these checks are recorded.

## What to send back after each manual step

Tell me only the step number and result, for example: `Part A, step 6 — app created; App key copied.` If an error occurs, send the exact non-secret error text. I will guide the next step based on the result.


## Current post-merge acceptance status — 2026-11-17

PR #96 and PR #97 have merged. The latest main workflow at the start of the final software-quality pass is [run #44110381218](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44110381218) on `b54181330e4e89d1f25b2e1e56a40b8264f19014`; Architecture and Web passed, Android failed in the Maintenance correction driver-form acceptance, and the Integrated regression gate failed downstream. The preceding main run #44107617073 passed the production geocoder; the later run skipped geocoder because Android failed. Do not interpret the historical Phase 6 CI result above as current release verification.

The following remain separate owner-run gates even after automated CI is green:

- Real Dropbox app registration and account-backed OAuth, upload/download/history, revocation and restore acceptance.
- Physical Android device/OEM acceptance, explicitly deferred by the owner to the final phone-testing stage.
- User acceptance of the backup/restore experience with disposable data and a real restore/rollback run.

Do not provide Dropbox app keys, OAuth tokens, recovery keys or backup passphrases in chat, source files, screenshots or GitHub issues. These gates are not waived by the final software-quality pass.
