# Development Plan

> **Plan provenance:** This document retains the staged architecture plan and its original phase decisions. Some scope guards below describe earlier documentation-only planning work and are historical, not a statement that the current PR is documentation-only. Current contract ownership is indexed in [docs/CONTRACT_INDEX.md](docs/CONTRACT_INDEX.md); current implementation and acceptance evidence must be read from the relevant audit at its named SHA.

## Permanent application architecture enhancement

The approved, frozen scope is [docs/PERMANENT_APPLICATION_ARCHITECTURE.md](docs/PERMANENT_APPLICATION_ARCHITECTURE.md). The Stage 0 repository audit and evidence-based gap matrix are [docs/PERMANENT_APPLICATION_ARCHITECTURE_AUDIT.md](docs/PERMANENT_APPLICATION_ARCHITECTURE_AUDIT.md). Implementation proceeds only through the approved stages and gates; Stage 5 remains authoritative. Current feature onboarding and acceptance are tracked by the owning feature contracts and their conformance audits.


Sam Travels is delivered through **seven phases**. Work proceeds in order, with reviewable gates. Phase 1 architecture and contracts are approved. Phase 2 establishes the application and persistence foundation on this same pull request.

## Phase 1 — Architecture and contracts (approved)

**Scope:** documentation and design only.

- Confirm single-driver product boundary and seven-phase delivery model.
- Define layered architecture, modular/add-on feature contracts, and UI/form/business-logic separation.
- Define runtime-wide local persistence ownership: Room for installed Android; IndexedDB for browser-only PWA.
- Define typed command/state contracts for PWA and native overlay.
- Define durable intent, atomic completion, outbox/inbox, idempotency, crash recovery, and failure-injection expectations.
- Define event-scoped GPS evidence, versioned reliability policy, time integrity, and timer semantics.
- Define user-controlled Internet Access gateway, offline defaults, and integration capability registration.
- Define Dropbox backup/restore, consistent snapshots, checkpoint-before-restore, reset safeguards, and security/compatibility expectations.

**Exit gate:** contracts agree on source of truth, transaction boundaries, command/event identity, offline behavior, GPS event boundaries, clock semantics, network policy, backup/restore safety, security, migration, and module compatibility. User approval is recorded; implementation proceeds to Phase 2.

## Phase 2 — Application and database foundation (complete)

- Create React + TypeScript + Vite PWA and Capacitor Android scaffold.
- Establish domain/application packages, typed feature registration, repository interfaces, and dependency rules.
- Implement browser IndexedDB and Android Room adapters with versioned migrations.
- Implement typed Capacitor bridge and shared state/command contracts.
- Add local network policy store/gateway foundation and secure credential abstractions without enabling integrations by default.
- Establish CI, architecture checks, unit tests, repository integration tests, migration tests, and Android build baseline.

**Exit gate (verified):** the browser PWA builds and runs its unit/repository tests; the Capacitor Android debug APK and Android instrumentation-test APK compile; Room and Dexie are the selected runtime authorities; the Room bridge compiles; network policy defaults closed. The Android Room instrumentation test is included and compiled in CI; emulator/physical-device execution and lifecycle validation remain part of Phase 7.

## Phase 3 — Shared driver workflow and PWA/native overlay synchronization

- Implement single-driver shift, ride/trip, approach, cancellation, and completion state machine.
- Implement immediate gesture feedback, durable intent enqueue, event-scoped GPS acquisition, and atomic completion.
- Implement event IDs, ordering, conflict rejection, idempotent replay, transactional outbox/inbox, and revision catch-up.
- Synchronize PWA and native overlay locally without refresh or internet.
- Implement Asia/Kolkata clock, persisted UTC transitions, timer derivation, and clock-integrity warnings.
- Keep all core workflows offline; no continuous GPS tracking.

**Implementation delivered; device acceptance outstanding:** shared versioned driver commands and transition rules; durable Room/Dexie intents, events, projection and outbox; event-scoped GPS bridge; PWA controls; native overlay; stale-command rejection and pending retry are implemented. Browser automated tests and CI must pass. Physical-device permission, GPS, overlay, process-death/reboot, and timing validation remain a release gate; do not claim those are complete from CI compilation alone.

**Approved detailed product workflow contract:** [DRIVER_WORKFLOW_CONTRACT.md](docs/DRIVER_WORKFLOW_CONTRACT.md) now records the shift/trip event distinctions, odometer requirements, Fare/Toll/Parking rules, operational-day assignment, and explicit PWA-controlled overlay lifecycle/full financial-entry parity. This is a documentation and product-rule milestone only. It does not claim that every detailed rule is implemented or accepted. Unresolved product decisions are listed in that contract and must be decided before their affected implementation slices are finalized.

**Approved shared form contract:** [FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md](docs/FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md) records the shared form architecture, form-specific policies, one Save-or-Submit action, lifecycle/status semantics, in-progress preservation, validation, fat-finger/illogical-entry safeguards, destructive-action safeguards, explicit units/currency/precision/rounding rules, adaptive viewport and scrolling policy, keyboard-safe layouts, automatic focus, Enter/Next sequential field navigation, appropriate numeric/custom keypad behaviour, forgiving correction, mobile touch/accessibility, compatibility, and conformance requirements. It defines universal repeated-entry workflows with form-declared save-per-entry or whole-batch completion, add-another/review/correction, duplicate prevention, interruption recovery, truthful status, and safe pause/resume. Section 20 now specifies the native Android overlay presentation: a transparent full-screen positioning window with a movable opaque form panel, dedicated drag handle, default bottom placement, remembered position independent of the underlying app, stable internal form geometry and primary-action location, thumb-zone ergonomics with left/right-hand preference, keyboard/safe-area adaptation, touch pass-through where supported, and PWA/native parity. This remains documentation only; it does not claim these guarantees are implemented or runtime-enforced.

## Phase 4 — Core workflow, persistence, recovery, and modularity hardening

- Audit and reduce oversized or multi-responsibility files; put every capability in its proper owner area.
- Enforce dependency direction, public capability contracts, source-size limits, and readable source formatting in CI.
- Keep domain, application, persistence, platform adapters, and presentation independently replaceable.
- Harden shared driver transitions and ensure the PWA and native overlay use the same authoritative state and atomic command boundary.
- Verify Room transactions for enqueue, completion, idempotency, conflict rejection, event history, and outbox.
- Verify Dexie transaction parity for browser-only PWA.
- Complete startup reconciliation, pending-intent recovery, stale-operation handling, and user-visible recovery states.
- Add failure-injection, concurrency, migration, and native repository tests.
- The original blanket business-module deferral was an earlier sequencing rule. Later explicit user approvals supersede it for the slices they authorize; further runtime expansion remains subject to the Phase 4B gate and current owner contracts.

**Automated CI gate passed; physical-device acceptance outstanding:** capability ownership and dependency rules are enforceable in CI; web UI state/orchestration has been separated from presentation; native transition policy and transactional store have explicit ownership; browser IndexedDB and Room close/reopen recovery are tested; concurrent PWA/native enqueue is serialized; and Android replay of a completed transition is tested both in-process and after durable Room reopen. Run #135 on commit `3ce16e5` completed successfully: web checks/build and Android build, unit tests, and emulator instrumentation all passed. Physical-device validation remains outstanding for permission changes, GPS retry, overlay/service restart, process interruption, offline relaunch, and reboot. Do not mark Phase 4 accepted until those device checks are recorded.

## Phase 4B — Mandatory shared foundation runtime enforcement and acceptance

**Separate implementation phase; required before further Phase 5 runtime expansion.** This phase turns the normative shared contract in [SHARED_FOUNDATION_ENFORCEMENT_CONTRACT.md](docs/SHARED_FOUNDATION_ENFORCEMENT_CONTRACT.md) into verified runtime and CI guarantees for every existing and future feature. It is separate from the Performance Phase 4 work. Later owner-approved Phase 5 slices have since received implementation work; this gate does not retroactively void those approvals or reinstate a blanket module deferral. It remains required for further runtime expansion. **The owner explicitly authorized Phase 4B implementation on 2026-12-07.** Current execution and evidence are tracked in [Phase 4B Shared Foundation Conformance Matrix](docs/PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md).

**Implementation sequence:**
- Audit existing TypeScript, Kotlin/Android, Room, IndexedDB, GPS, lifecycle, network, recovery, backup/restore, feature-registration, and diagnostics paths against the shared contract. Produce a gap matrix that distinguishes already implemented, partially implemented, missing, and device-only acceptance.
- Reuse existing shared services and contracts; remove or prevent feature-local competing persistence, GPS, lifecycle, sync, and recovery paths. Do not rewrite stable working foundations without evidence.
- Close runtime gaps in durable command/intent handling, atomic commits, revision/outbox handling, idempotent replay, startup/resume/reboot reconciliation, and explicit pending/failed/needs-attention outcomes.
- Ensure event-scoped GPS and time integrity are mediated by shared platform ports with honest permission/OS-deferral outcomes; no continuous tracking.
- Enforce PWA/native overlay parity through the same application use cases and Room-backed Android state.
- Complete feature registration and dependency/version validation, full backup participant discovery/restore validation, and bounded privacy-safe diagnostics at real operation/recovery boundaries.
- Extend architecture enforcement across TypeScript and Kotlin/Android boundaries. Keep CI checks deterministic and fail closed on detectable bypasses.
- Add/extend automated tests and failure injection. Preserve existing database, command, bridge, and backup compatibility; migrations must be explicit and repeatable-safe.

**Mandatory automated acceptance tests:**
1. **Authority and boundary:** browser-only PWA writes only through IndexedDB adapter; installed Android WebView and overlay write through the same Room-backed repository/application boundary; no Android IndexedDB business-store fallback or dual write.
2. **Atomic durability:** inject interruption before intent commit, after intent commit, during completion, and after commit/before outbox delivery. Only committed operations are reported durable; restart reconstructs the correct state.
3. **Idempotency and concurrency:** replay identical commands, deliver outbox messages repeatedly, submit stale revisions, and race PWA/overlay commands. No duplicate trip, shift boundary, fare, odometer entry, or other business effect; conflicts are explicit.
4. **Lifecycle recovery:** close/reopen the app, recreate WebView/overlay, background/foreground, kill the process at each durable boundary, and simulate reboot/reconciliation. Pending and committed operations recover without relying on UI/service memory.
5. **GPS evidence:** test distinct fixes for each GPS-required event; valid accuracy/age boundaries; stale, inaccurate, unavailable, permission-denied/revoked, and OS-deferred outcomes. A later fix must never be backdated or reused for another event.
6. **Time integrity:** test timezone/DST-independent UTC persistence, Asia/Kolkata operational-day boundary at 04:00, clock changes, app downtime across the boundary, and idempotent single logical-shift rotation without breaking the continuous Online session.
7. **Offline/network policy:** complete local workflows without connectivity; queue only durable work; reconnect and replay in order; deduplicate repeated delivery; prove all network calls pass through the shared policy gateway.
8. **Surface parity:** issue each supported driver command from PWA and overlay; verify identical validation, financial calculations, pending/final states, and convergence on the same Room revision.
9. **Feature registration:** missing/duplicate IDs, incompatible versions, missing migrations/dependencies, and missing backup/restore declarations block write enablement; valid feature registration succeeds deterministically.
10. **Backup completeness and restore:** register a test persistent feature and prove its records/references are included without a second allowlist; reject missing/unknown participants and unsupported schemas before replacement; inject restore interruption and prove checkpoint/rollback and source preservation.
11. **Diagnostics:** verify bounded retention, redaction of GPS/secrets/financial payloads, explicit export only, no network transmission, and that diagnostics failure never fails a business transaction.
12. **Cross-platform architecture gate:** add fixtures proving the CI architecture checker catches prohibited TypeScript and Kotlin imports, direct persistence/platform access, dependency-direction violations, and feature-entry-point bypasses.
13. **Migration/compatibility regression:** migrate every supported prior Room/schema/contract fixture; preserve stable IDs, event ordering, timestamps, idempotency keys, and both supported backup V1/V2 readers.
14. **Full regression:** run the complete web, architecture, Android unit/instrumentation, persistence, recovery, backup, and restore suites with no weakening or broad suppressions of existing gates.
15. **Native overlay form ergonomics and parity:** verify transparent-window/opaque-panel composition, no Sam Travels header or bottom navigation, default bottom placement, drag-handle-only vertical movement, safe-boundary clamping, remembered position across host apps and form reopen, stable panel geometry and Save/Submit location, right/left-hand thumb reachability, touch pass-through where supported, keyboard/IME and safe-inset adaptation, orientation/small-screen behaviour, preservation of form state while moving/repositioning, and PWA/native Fare and Cancellation Fee parity. Keep physical-device/OEM acceptance separate from emulator/CI results.
16. **Automated form architecture enforcement and conformance:** validate every registered form against a versioned definition schema; enforce TypeScript and Kotlin/Android dependency boundaries and prohibit presentation-layer business logic, form-local persistence/recovery, and application-boundary bypasses; run form lifecycle, validation, Save/Submit, persistence/recovery, idempotency, migration/restore, and PWA/native parity tests; include negative fixtures proving prohibited patterns fail; make applicable checks required CI gates with actionable, privacy-safe diagnostics. Keep emulator/CI evidence distinct from physical-device/OEM acceptance.

**Device acceptance (separate from automated CI):**
- Verify screen-off/wake, permission changes, background restrictions/Doze, process death, force-stop/relaunch, reboot, GPS availability, and overlay reattachment on a representative Android device.
- Record OS/device/API-level outcomes and repeatability. Architecture must adapt to supported Android versions and OEM restrictions; do not hard-code one handset model.
- A powered-off device cannot execute work while off. Acceptance proves already committed data survives and reconciliation is correct after boot; it does not require an impossible shutdown callback or fabricated GPS event.

**Exit gate — blocks Phase 5 runtime feature expansion:**
- Every automated acceptance test above passes in CI.
- TypeScript and Kotlin architecture gates are required checks, not advisory jobs.
- Runtime gap matrix is closed or has explicitly approved, bounded exceptions.
- No known data-loss, duplicate-effect, migration, restore, or privacy blocker remains.
- Device-only limitations and results are recorded separately; CI green is not represented as physical-device acceptance.
- User reviews the evidence and explicitly authorizes proceeding to the next runtime feature phase.

**Historical scope guard:** This paragraph records the original planning boundary; it is not a statement of the current scope or acceptance state of any active PR. Current scope is governed by the latest user-approved decisions, owner contracts, PR descriptions and exact-head evidence linked by the [Contract and Documentation Index](docs/CONTRACT_INDEX.md).

## Phase 5 — Business modules (incremental delivery and acceptance)

The original plan to defer all business modules until after core-workflow acceptance is a historical planning baseline. It is superseded by subsequent user-approved implementation slices and current owner contracts; it must not be used to narrow or defer already-approved Finance, Vehicle, Performance, Admin, Compliance or Maintenance work.

- Business capabilities are delivered in separately approved, owner-led slices. Individual implementation, verification and closure statuses are recorded in the current owner contracts, audits and exact-head traceability evidence.
- Finance, Vehicle, Performance, Admin, Compliance, Maintenance, Work/Shift and related capabilities have received implementation work. This does not mean Phase 5 as a whole, or every capability within it, is fully accepted; use the current acceptance evidence.
- Remaining or new modules and scope expansions require explicit approval. Preserve the single-driver boundary; do not introduce multi-driver or fleet features without approval.
- Preserve module isolation, historical dates, offline persistence, and independently tested calculations.

**Current approved financial scope — authoritative over earlier simplified product-scope wording:**

1. Expose separate **Operating Breakeven** and **Full-Cost Breakeven** outputs. Operating Breakeven excludes traffic challans. Full-Cost Breakeven includes the eligible Operating cost set plus traffic challans that were actually paid.
2. Use one canonical aggregate 18-month pre-business recovery pool for qualifying complete pre-start scheduled EMI, qualifying Compliance amounts, and eligible manual pre-business costs. A manual cost qualifies only with an explicit, valid business/effective date strictly before Business Start Date; creation and edit timestamps are not substitutes. Undated, invalid or unreviewed entries remain review-required and excluded until their actual effective date is explicitly assigned with correction/audit provenance. Performance owns manual entry records and their lifecycle; the Business Start Date allocation capability owns the shared schedule.
3. The same canonical recovery rows feed both breakeven outputs exactly once. Paid traffic challans remain the only intentional category difference between Operating and Full-Cost Breakeven; member rows and aggregate summaries are alternative representations and must never be added together. Driver Target uses the real, complete Full-Cost Breakeven result, not a placeholder or inferred cost total.
4. Driver Target is a fixed monthly surplus above Full-Cost Breakeven. Only the first Business-Start-Date calendar month is prorated; every later calendar month carries the full configured target regardless of active days, days off or selected report-range length. Active-day evidence affects classification and averages, not the monthly target.
5. Active-working-day evidence comes from authoritative Work/Shift records plus submitted completed-ride or cancellation-fee evidence assigned to that exact shift and operational date, following the 04:00 Asia/Kolkata operational-day boundary.
6. Passbook progress paces the applicable monthly obligation across calendar days. Later eligible surplus can recover an earlier shortfall; days off do not reduce the monthly obligation.
7. Full-Cost source failures and review reasons remain isolated to the correct component, while shared prerequisites remain explicit. A failure in one independent source must not unnecessarily block other source outputs.
8. Acceptance includes calculation and correction/idempotency regressions, rendered Performance verification, browser–Room parity, and backup/restore. CI evidence must be tied to the exact final head and does not replace separately deferred physical-phone/OEM acceptance.

Normative rules and current status are maintained in the [Breakeven and Driver Target Calculation Contract](docs/BREAKEVEN_AND_DRIVER_TARGET_CALCULATION_CONTRACT.md), [Business Start Date Cost Allocation Contract](docs/BUSINESS_START_DATE_COST_ALLOCATION_CONTRACT.md), [Calculation Input Dependency Investigation](docs/CALCULATION_INPUT_DEPENDENCY_INVESTIGATION.md), and [Calculation Implementation Traceability](docs/CALCULATION_IMPLEMENTATION_TRACEABILITY.md). Historical Fuel maturation/backfill was completed by merged PR #116; physical-phone/OEM acceptance remains separately deferred.

**Approved Phase 5 slice complete — Work/Shift capability modularity:** introduced `packages/features/work-shift/index.ts` as the public capability contract; routed the existing Work/Shift UI, platform adapter types, and contract tests through that entry point; and extended the architecture gate to enforce dependency direction, prohibit feature dependencies on UI/storage adapters, and reject external consumers that bypass the public Work/Shift entry point to import its domain/application implementation directly. Added `tests/work-shift-contract.test.ts` to exercise command creation, transition policy, and completion validation through the public entry point. This is a behaviour-preserving architecture/test completion only; it did not implement a business-module slice or permanently defer business modules subsequently approved. The broader module and financial requirements above are governed by their current owner contracts and acceptance evidence.

**Exit gate:** each requested module is separately scoped, reviewed, tested, and approved. Phase 5 is not globally closed merely because individual slices have been implemented. The Phase 4B shared-foundation gate remains applicable to further runtime expansion.

## Phase 6 — Recovery and resilience

**Automated engineering slice complete; external/device acceptance intentionally deferred.**

Implemented capabilities:
- Dropbox OAuth 2.0 Authorization Code + PKCE, least-privilege app-folder scopes, state validation, refresh-token lifecycle and revocation when online. Credentials are stored in Android Keystore-backed storage or the passphrase-encrypted browser vault; secrets are excluded from business records, snapshots, package contents, WorkManager inputs, and logs.
- Consistent versioned browser IndexedDB and Android Room snapshots; AES-256-GCM encrypted backup packages with authenticated manifest metadata, integrity validation, fresh DEK/nonce per package, Argon2id passphrase protection for V1, and recovery-key-only V2 support. V1 restore compatibility is retained.
- Restore flow with validation, explicit confirmation, durable checkpoint-before-replacement, staged transactional replacement, verification, rollback, and checkpoint retention until user verification/discard.
- Dropbox upload/download/history, refresh, bounded transient retry/backoff, collision-safe upload identity, remote metadata/size verification, retention with protection of the selected known-good backup, and NetworkGateway/Internet Access policy enforcement.
- Android daily best-effort WorkManager schedule with connected-network constraint, unique periodic/immediate jobs, bounded retry, policy re-check before requests, Keystore-protected recovery key, run status, interrupted-run reconciliation, and collision-safe V2 upload.
- Cross-runtime native V2 package fixture verified by the TypeScript parser/decryptor. Automated test coverage includes OAuth policy/state/token refresh, retry and retention decisions, interrupted-run status reconciliation, Room restore transaction rollback under injected failure, and secure recovery-key vault persistence.
- Android release variant and Android emulator instrumentation included in the automated CI gate.

**Automated verification:** CI run [#308](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/41835374476), head `b0e70d45db3becb8e53f8b756503e9da7fa25c25`, completed successfully. Web architecture checks, tests and production build passed; Android Capacitor sync, debug/unit/instrumentation test tasks and unsigned release assembly passed. This proves automated build/test status only.

**Acceptance still pending by explicit user deferral:**
- Real Dropbox app/client ID setup and account-backed OAuth redirect, authorization, refresh, upload/download and revocation acceptance. No credentials or tokens are to be committed.
- Physical Android acceptance of background execution across Doze, reboot, locked-device/Keystore availability, app/process interruption, offline deferral/retry, OAuth callbacks and restore recovery.
- User acceptance of the backup/restore experience with disposable data, including a real restore/rollback run.

Do not mark Phase 6 fully accepted until those external/device checks are completed and recorded. Reverse geocoding remains optional and outside this phase's required scope.

## Phase 7 — Automated release candidate and post-merge acceptance

- Run full unit, integration, browser, architecture, migration, security, failure-injection, and Android emulator instrumentation suites before merge.
- Assemble the unsigned Android release APK in CI. After the PR is merged, the push-to-main workflow publishes the APK as the `sam-travels-release-apk` GitHub Actions artifact.
- Verify the main-branch workflow succeeded and the APK artifact is present and downloadable before asking for physical-phone testing.
- Physical-device acceptance follows artifact publication, not precedes PR merge: validate permission flows, offline behavior, overlay lifecycle, event-based GPS, recovery, backup/restore, and clock integrity.
- Real Dropbox account/OAuth acceptance remains separately deferred by user decision; no credentials or tokens are committed.
- Signed production distribution remains a separate owner-controlled step requiring signing credentials and explicit release approval.

**Pre-merge exit gate:** required automated checks green, no unresolved automated data-integrity blocker, and PR ready to merge.
**Post-merge exit gate:** main-branch APK artifact verified; physical-device and Dropbox acceptance are recorded only when the user later performs those deferred checks.

## Cross-phase engineering gates

- **Permanent architecture inheritance:** every new capability and every change to an existing feature, workflow, calculation, screen/form, platform adapter, persistence path or recovery path must conform to the [Architecture Foundation](docs/ARCHITECTURE_FOUNDATION_CONTRACT.md), [Feature Module Contract](docs/FEATURE_MODULE_CONTRACT.md) and [Shared Foundation Enforcement Contract](docs/SHARED_FOUNDATION_ENFORCEMENT_CONTRACT.md). This is an ongoing acceptance requirement, not a separate decoupling project or a one-time cleanup.
- **Architecture-aware delivery:** before coding, read the relevant owner contracts and latest applicable evidence, identify affected dependency/ownership/API/composition boundaries, and agree the **largest coherent slice that can be completed and verified safely**. Keep the implementation itself no larger than necessary to complete that slice. Do not artificially split related work into extra rounds, and do not add unrelated work merely to enlarge a slice. During verification, run the relevant positive/negative architecture and behavioural tests plus all required CI gates on the exact final head. Update the existing owner documents and evidence records; do not duplicate rules or expand scope without approval.
- **Forms:** follow [Form Architecture and Behaviour Contract](docs/FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md); every current/future form uses the shared architecture and declares its own business-specific lifecycle, action, validation, date/time, editing, deletion, and presentation policies.
- **Persistence ownership:** Room is the sole Android business database; IndexedDB is authoritative only in browser-only PWA. No dual writes.
- **Transaction/recovery:** follow [Transaction and Recovery Contract](docs/TRANSACTION_AND_RECOVERY_CONTRACT.md); gesture feedback is not durable acceptance and transport is at-least-once/idempotent.
- **GPS/time:** follow [GPS Evidence and State Timing Contract](docs/LOCATION_AND_STATE_TIMING_CONTRACT.md); no continuous tracking; thresholds are explicit/versioned; later fixes are never backdated.
- **Network:** follow [Internet Access Control Contract](docs/NETWORK_ACCESS_CONTRACT.md); master policy defaults disabled and all requests pass through the gateway.
- **Backup:** follow [Dropbox Backup and Recovery Contract](docs/DROPBOX_BACKUP_CONTRACT.md); consistent snapshot, validation, checkpoint-before-restore, and explicit confirmation.
- **Modularity/security:** follow [Feature Module Contract](docs/FEATURE_MODULE_CONTRACT.md) and [Security, Privacy, and Compatibility Contract](docs/SECURITY_AND_COMPATIBILITY_CONTRACT.md).
- **Single-driver scope:** do not introduce multi-driver or fleet features without a new approved scope decision.

## Definition of done

- Acceptance criteria and failure cases are documented before implementation.
- Domain logic has unit tests; persistence has migration/recovery tests.
- UI flows have component/browser coverage.
- Native behavior has Android instrumentation and physical-device coverage where applicable.
- Offline, duplicate-event, crash, reboot, clock-change, and restore paths are tested.
- Architecture checks, CI, and tests are green; no secrets or tokens are committed.
- User-facing permissions, limitations, backup state, and recovery state are explicit.

## Delivery rule

Prefer the largest coherent, end-to-end slice that can be completed and verified safely over disconnected or artificially fragmented work. Keep implementation changes minimal within that slice; do not add unrelated work or redesign stable foundations. Do not merge unfinished features merely because the UI renders. Preserve stable contracts and expand them through reviewed, versioned changes.
