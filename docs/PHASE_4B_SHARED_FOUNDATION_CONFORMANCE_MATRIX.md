# Phase 4B — Shared Foundation Conformance Matrix

**Latest completed exact-head verification:** PR #148 head `3c77ea045dfb3c4aee36d2ff9bff18d21ea411c5` passed all six required gates in [run #49121555135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49121555135). This head includes PWA/Room legacy terminal-command retry-after-reopen parity. The documentation reconciliation below creates a new candidate head and requires a fresh exact-head six-gate run before that documentation-inclusive head is called verified.

**Execution authorization:** owner-approved 2026-12-07.  
**Implementation branch:** `feature/shared-foundation-phase4b`.  
**Baseline:** Phase 4 PR #118 head `2f27b19276a44119595bbd7610a3fbeb3769f90c`.  
**Status:** implementation in progress; this matrix is an audit map, not a completion certificate.

## Purpose and scope

Phase 4B makes the existing shared foundation enforceable across current and future features. It must reuse stable owners and transaction boundaries. It does not authorize a rewrite of working persistence, workflow, GPS, network, backup, or form systems.

The normative requirements remain in `SHARED_FOUNDATION_ENFORCEMENT_CONTRACT.md` and the owner contracts indexed by `CONTRACT_INDEX.md`. The 16 mandatory acceptance groups below are retained without weakening.

## Existing implementation and test evidence map

| # | Required acceptance group | Existing implementation / automated evidence | Initial disposition |
|---|---|---|---|
| 1 | Authoritative store and boundary | `docs/LOCAL_PERSISTENCE_CONTRACT.md`; `apps/web/src/native-store.ts::RoomRecordRepository` and `createPlatformRepository`; `apps/web/src/main.tsx::bootstrap`; `packages/storage-browser/src/database.ts`, `index.ts`, `driver-workflow.ts`, `feature-extension-upgrade-transaction.ts`, `backup-snapshot.ts`; Android `LocalDatabase.kt`, `RoomStorePlugin.kt`, `DriverWorkflowPlugin.kt`, `DriverWorkflowStore.kt`, `DriverOverlayService.kt`, `DriverOverlayRuntimeFactories.kt`, `BackupPlugin.kt`, `DailyDropboxBackupWorker.kt`, and all 15 explicit gateways in `KotlinArchitectureBoundaryTest.kt`; `scripts/check-architecture.mjs`; `tests/transaction-recovery-guarantees.test.ts` | **Audit complete — authoritative boundary proven for the inspected production tree.** Browser-only mode selects Dexie; Android selects one `RoomRecordRepository` through the sole `RoomStore` JS bridge; the WebView bootstrap shares one repository across feature services; overlay and backup components open the same `sam-travels.db`. Kotlin PSI regression scans production Kotlin and rejects direct Room DAO/SQLite access outside the 15-file allowlist. No competing business store or out-of-boundary DAO bypass was found. Group 1 closes as an audit-only item; no product-code change was required. |
| 2 | Atomic durability at every commit window | Browser Dexie owners: `DexieRecordRepository.compareAndSetMany`, `DexieFeatureExtensionUpgradeTransaction.run`, `DexieDriverWorkflowRepository.queueIntent`/`completeIntent`, backup snapshot/restore and schema upgrades. Room owners: `RoomStorePlugin` CAS/batch, `DriverWorkflowStore.queue`/`complete`, feature-record operation receipts, workflow side-records, financial submissions, shared backup/restore and migrations. Full source owner maps and evidence distinctions are in the Gap Register. | **Expanded production-path evidence; latest exact-head automated verification passed.** PR #148 head `4437ab88020497a128bac999dcc13ca2ac89236b` passed all six required gates in [run #49090064656](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49090064656). Browser rollback/reopen/retry cases and the consolidated Room operation-receipt, workflow side-record, financial-submission, shift-rotation, and Timeline recovery cases are included. Owner-performed live Android Dropbox acceptance now demonstrates account connection, encrypted upload, remote history discovery, same-device restore, business-record inspection and checkpoint clearance (recorded in the Gap Register). Standalone download and cross-device recovery remain unproven. Group 2 remains open pending the complete owning acceptance review; no group closure is implied. |
| 3 | Idempotency, stale revisions and concurrency | `packages/storage-browser/src/driver-workflow.ts` (`queueIntent`, `completeIntent`, `listUndeliveredEvents`, `markEventDelivered`); `packages/application/src/driver-workflow-service.ts` (`replayCommittedEvents`, `publishCommittedEvent`); `packages/features/work/application/work-application-coordinator.ts` (`initialize`, `resume`, consumer receipt before producer acknowledgement); `packages/application/src/work-event-consumer-receipt.ts`; `tests/transaction-recovery-guarantees.test.ts`; `tests/work-event-consumer-receipt.test.ts` (lost producer acknowledgement, payload identity conflict, failed-effect retry, simultaneous duplicate delivery, expired processing-lease recovery); `tests/work-shift-rotate-logbook-integration.test.ts` (production Dexie replay, acknowledgement loss and simultaneous replay serialization before Maintenance/Log Book effects); `DriverWorkflowOutboxTest.kt`; `DriverWorkflowStaleWriteInterleavingTest.kt`; `DriverWorkflowConflictEvidenceTest.kt` | **Partial — expanded software evidence; latest PR #148 exact-head CI passed** — run #49090064656 passed all six required gates on `4437ab88020497a128bac999dcc13ca2ac89236b`; browser and Room queue races assert one durable winner and conflict evidence; simultaneous completion asserts one event/revision/outbox row; receiver CAS prevents simultaneous duplicate effects; expired processing leases are reclaimable after interruption; producer acknowledgement remains after consumer success. Batch 2 remains open pending remaining Groups 1–8 acceptance evidence and the final exact-head verification after the next implementation slice. |
| 4 | Startup, resume, process interruption and reboot recovery | `tests/recovery-lifecycle.test.ts`; `DriverWorkflowProcessRestartTest.kt`; `DriverOverlayServiceRecoveryPresentationTest.kt`; `NativeBackupStartupRecoveryTest.kt` (`failedStartupRecoveryDoesNotCacheReadinessAndCanBeRetried`; `readinessForOneDatabaseDoesNotSkipAnotherDatabaseRecovery`) | **Partial — software recovery tests and Android instrumentation passed on PR #148 head `4437ab8` (run #49090064656).** Database-specific readiness, failure/retry and reopened recovery are automated-verified. Physical-device/OEM lifecycle behaviour and background execution under real device conditions remain unverified; do not infer them from emulator CI. |
| 5 | Event-scoped GPS and permission/OS outcomes | `tests/browser-event-location-provider.test.ts`; `DriverWorkflowNativeGpsBridgeAcceptanceTest.kt` (six independent WebView-to-native captures, listener cleanup after success and partial request-setup failure); `DriverWorkflowV2Test.kt`; `FuelLocationCapturePolicyTest.kt` | **Partial — native bridge acquisition and cleanup regression tests are present and the Android gate passed on PR #148 head `4437ab8` (run #49090064656).** Automated evidence covers independent fixes and listener cleanup, including the injected partial-acquisition failure. Keep permission denial/provider availability, physical OS/OEM behaviour and all required event-specific outcomes distinct; no physical-device acceptance is claimed. |
| 6 | UTC time integrity and 04:00 Asia/Kolkata operational date | Shared `operationalDateCases` and `clockChangeCases` in `contracts/operational-truth-v1.json`; PWA `tests/operational-truth-contract.test.ts` and `tests/operational-boundary-resume.test.ts`; Room `OperationalTruthContractParityTest.clockCorrectionsKeepOneDeterministicBoundaryWithoutAutoRotation` and `OperationalBoundaryRotationRecoveryTest.confirmedRotationAfterDowntimeSurvivesRoomReopenAndRecordedReplayExactlyOnce` | **Partial — software clock-change, downtime/resume and confirmed single-rotation evidence is present and Android/Web gates passed on PR #148 head `4437ab8` (run #49090064656).** The semantics require confirmed odometer evidence; startup or clock crossing alone does not rotate a shift. Physical-device/OEM clock and lifecycle behaviour remains unverified. |
| 7 | Offline-first work and shared network gateway | `docs/NETWORK_ACCESS_CONTRACT.md`; `contracts/network-call-inventory-v1.json`; `tests/network-call-inventory.test.ts`; Cloudflare Geoapify proxy; PWA `TimelineEnrichmentQueue`; Android `TimelineEnrichmentWorker`; proxy/PWA/Room failure-classification tests | **Partial — direct app-runtime transport inventory is explicit and enforced; this candidate also aligns PWA and Room due-batch ordering.** PWA already selected oldest work by source creation time and envelope creation time; Android Room previously relied on storage listing order. The candidate adds the same oldest-first ordering and a stable event-ID tie-break to both runtimes, with tests for a bounded five-row batch and equal-time ordering (`tests/timeline-enrichment-order.test.ts`; `TimelineEnrichmentStoreTest.dueWorkUsesOldestCreatedAtAndStableIdTieBreakBeforeBatchLimit`). Implementation commit is `782ab72c4a3d0a5de9c5e511808e8bb7f72c01d1`; documentation-inclusive head `f7b7502dbe5e8ea099d4780b5373588fbd021cd2` passed all six required gates in [run #49094751146](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49094751146). Broader durable queue retry/replay ordering and end-to-end offline/resume outcomes remain open. |
| 8 | PWA/native overlay business and revision parity | Shared `commandTransitionCases`, `legacyCommandCases` and `invalidTransitionCases` fixtures; `tests/driver-workflow-v2.test.ts`; `tests/driver-workflow-legacy-parity.test.ts`; Room `DriverWorkflowV2Test`; Room `DriverWorkflowLegacyParityTest`; `DriverWorkflowCrossSurfaceEventParityTest` | **Partial — committed outcome and stale-revision parity are tested across all ten supported command transitions; legacy needs-attention retry after reopen is now tested in both runtimes.** Each happy-path commit is checked against the shared fixture for prior/next state and workflow version, matching event revision, expected revision increment, and undelivered outbox record. Stale-revision rejection and durable conflict reopen are also covered across all ten fixture commands. The PWA and Room additionally retry the two legacy terminal aliases (`trip_end` and `ride_cancel`) after `trip_start` has been persisted as `needs_attention`, the database is closed/reopened, and the intent is reactivated. Exact code head `3c77ea045dfb3c4aee36d2ff9bff18d21ea411c5` passed all six gates in [run #49121555135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49121555135), including Android instrumentation and rendered PWA journeys. Retry/interruption parity for V2 command paths and remaining Group 8 acceptance criteria remain open. |
| 9 | Feature registration, versions, dependencies and migrations | `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json`; `tests/canonical-backup-participant-inventory.test.ts`; `registerFeatures` / `registerBackupParticipants`; `NativeBackupCoverageTest.discoversFeatureTables`; `NativeBackupManifestCompatibilityTest.canonicalInterchangeManifestFailsClosedForOmittedFeatureRows`; `tests/storage-migrations.test.ts` | **Implementation evidence complete; exact source-checkpoint CI passed** — the latest PR #148 run #49090064656 passed all six required gates on `4437ab88020497a128bac999dcc13ca2ac89236b`. The checked-in deterministic map covers TS/Kotlin record-envelope owners, backup snapshot schema, browser v1/v2/v3/v4/v6 schema declarations, Room v1→2→3 plus snapshots, and all 11 feature schema/migration/record-validator/participant/snapshot/restore-validator links. `tests/canonical-backup-participant-inventory.test.ts` cross-checks the live registry and source owners. |
| 10 | Complete backup participant discovery and safe restore | Browser fail-closed table inventory and checkpoint restore; `tests/backup-snapshot.test.ts` (`can roll back a restored dataset from its retained pre-restore checkpoint`; `recovers feature-owned records when restore is interrupted after writes`); `tests/backup-restore-failure-recovery.test.ts` (`rolls back to the pre-restore snapshot when a table write is interrupted`); native 13-participant Room discovery and canonical 11-owner manifest; `NativeBackupCoverageTest.rollsBackFeatureOwnedRoomRestoreWhenAnInjectedFailureInterruptsReplacement`; `BackupRestoreTransactionFailureTest.injectedFailureDuringReplacementRollsBackTheRoomTransaction`; `NativeBackupRestoreCoordinatorTest.productionRestoreReopenRecoveryAndReexportPreservePreRestoreGraph`; `NativeBackupRestoreCoordinatorTest.injectedPostReplacementFailureUsesProductionRollbackAndPreservesBaseline`; all owner-specific tests listed in the inventory | **Implementation evidence complete; exact source-checkpoint CI passed** — the latest completed PR #148 run #49090064656 passed all six required gates on `4437ab88020497a128bac999dcc13ca2ac89236b`. All 11 owners have exact owner-specific semantic/round-trip tests in the inventory. Shared browser and Room injected rollback tests exercise the common production transaction boundary; owner-specific tests separately prove each adapter's serialization, restore and relationship semantics. The common database transaction is the atomicity owner; no separate transaction per adapter is claimed. Live Android Dropbox evidence now proves OAuth connection, encrypted upload, remote history discovery and same-device restore through the real account flow, followed by record inspection and checkpoint clearance (see Gap Register). A separate standalone download action and cross-device recovery remain unproven. Physical-device/OEM acceptance remains deferred until software readiness. CI/mocks are not live account proof. |
| 11 | Bounded, private, non-blocking diagnostics | `packages/core/src/diagnostics.ts`; `packages/storage-browser/src/local-diagnostics.ts`; `tests/local-diagnostics.test.ts` (including injected diagnostics-table failure while a workflow intent is committed); `android/app/src/main/java/in/samtravels/app/LocalDiagnostics.kt`; `LocalDiagnosticsTest.kt` (injected `getSharedPreferences` failure followed by a committed Room workflow intent) | **Partial** — retention bounds, token/coordinate/payload redaction and best-effort failure isolation are now proven independently on browser and Android; complete end-to-end retention/privacy checks across every diagnostic entry point |
| 12 | TypeScript and Kotlin architecture enforcement | `scripts/check-architecture.mjs`; `tests/architecture-import-parser.test.ts`; `tests/architecture-import-policy.test.ts`; `KotlinArchitectureBoundaryTest.kt` | **In progress** — this branch adds Kotlin PSI negative/positive fixtures for platform imports, Room/Capacitor declarations and bypass detection |
| 13 | Migration and backup compatibility | `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json`; `tests/canonical-backup-participant-inventory.test.ts`; `tests/storage-migrations.test.ts`; `LocalDatabaseMigrationTest.kt` (`failedMigrationRollsBackWithoutDeletingVersionOneRecords`; `failedVersionTwoToThreeMigrationRollsBackAndRetriesWithoutDuplicatingLogBookEvents`); `tests/feature-extension-upgrade-coordinator.test.ts`; backup crypto/interoperability tests | **Implementation evidence complete; exact source-checkpoint CI passed** — the latest PR #148 run #49090064656 passed all six required gates on `4437ab88020497a128bac999dcc13ca2ac89236b`. Room proves failure rollback/retry on v1→v2 and v2→v3. Browser test `aborts a browser schema upgrade atomically and retries through the production schema` injects v4→v6 upgrade failure, verifies v4 records/vault data remain intact, then retries to v6 through production Dexie declarations. Historical schema preservation and future-version rejection remain covered. |
| 14 | Full regression with required gates | `.github/workflows/ci.yml`: Architecture, Web/PWA, Android Room/workflow, production geocoder, cross-platform encrypted restore and integrated regression | **Latest exact-head verification passed** — all six required gates completed successfully on PR #148 head `3c77ea045dfb3c4aee36d2ff9bff18d21ea411c5` in [run #49121555135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49121555135). This is the latest verified code checkpoint before this documentation reconciliation; any subsequent commit requires all six gates to run again on the new final head. |
| 15 | Native overlay form ergonomics and parity | `DriverOverlayServicePresentationTest.kt`; `DriverOverlayServiceRecoveryPresentationTest.kt`; `DriverTripFinancialPanelPresentationTest.kt`; `DriverOverlayBoundsGestures.kt` | **Partial** — emulator coverage does not certify physical-device/OEM touch, safe-area or IME behavior |
| 16 | Form schema, lifecycle and cross-runtime conformance | `packages/application/src/form-definition-inventory.ts` (19 canonical forms); `packages/application/src/shared-form-runtime.ts`; `packages/application/src/record-form-working-copy-repository.ts`; `tests/form-definition-conformance.test.ts` (all 19 forms now persist and recover through the authoritative Dexie record repository using a fresh runtime before save/submit); `tests/form-definition-inventory.test.ts`; `tests/shared-form-runtime.test.ts`; `tests/shared-form-runtime-recovery.test.ts`; `tests/shared-form-business-expense-recovery.test.ts`; `tests/shared-form-dexie-recovery.test.ts`; `AdminFormsCapacitorAcceptanceTest.kt`; Stage 5 CI gate | **Partial** — all 19 forms now have real persistent PWA draft/reopen/save-or-submit coverage; still prove form-by-form action and draft parity through native overlay/Room presentation and repository paths |

## Diagnostics non-interference acceptance

The browser diagnostics suite now injects a diagnostics-table write failure and verifies two independent properties: recording the diagnostic remains best-effort (it does not reject), and the authoritative Dexie workflow repository can still persist its pending intent with the expected unchanged operational snapshot. Android now has a corresponding Room-side failure-isolation instrumentation test: diagnostic SharedPreferences failures are injected before an authoritative Room workflow intent is committed. This complements the browser diagnostics-table failure test; it does not certify physical-device storage behavior.

## Expanded acceptance evidence — transaction and durability slice

The browser workflow acceptance suite now also exercises true concurrent calls against the production Dexie repository:

- Two different surfaces submit competing transitions against the same expected state/revision at once. Exactly one intent may be accepted; the losing command must be represented by durable conflict evidence; operational state and revision remain unchanged until completion.
- Two callers complete the same durable intent simultaneously. Both callers must resolve to the same committed snapshot while exactly one event, one revision increment, one recorded intent and one outbox row exist.
- Existing failure-injection coverage remains in place for each completion write boundary (event, state, intent and outbox), followed by IndexedDB close/reopen checks proving that only the pre-existing pending intent survives a failed completion.

These tests close the browser-side concurrency gap only. They do not substitute for physical-device interruption tests or external backup acceptance. Room queue concurrency is covered by a two-thread instrumentation test that releases PWA and overlay commands against the same revision together and asserts one pending intent plus one durable conflict. Room duplicate completion is separately released from two threads and asserts one event, one revision, one recorded intent and one outbox row. Room atomicity now also injects failure into the workflow-v2 selected-driver lock side-record write; after failure and database reopen, the shift remains idle, its intent remains pending, no event/outbox row exists, and the driver remains unlocked.

## Phase 4B implementation slice started

The first code slice strengthens the Kotlin architecture guard using compiler PSI rather than text-only matching:

- Positive/negative fixtures distinguish platform-neutral Kotlin imports from Android/Room/Capacitor/Dropbox/Java-I/O dependencies.
- Room declarations are constrained to `LocalDatabase.kt`; Capacitor bridge methods are constrained to `*Plugin.kt` adapters.
- The tests use Kotlin PSI tree annotation collection and import directives so comments and string literals cannot spoof those checks. The declaration fixture explicitly proves that Room and Capacitor annotations are rejected outside their owning adapters.
- The existing TypeScript architecture checker and all existing architecture assertions remain intact.

The new fixtures are not considered passed until the required Android unit/instrumentation CI job succeeds on the resulting branch head.

## Scope controls

Execution sequencing, mandatory scope guardrails, change-control and stop rules are governed by [Phase 4B Execution Plan and Scope Guardrails](PHASE_4B_EXECUTION_AND_SCOPE_GUARDRAILS.md). That document does not weaken this matrix or the normative owner contracts.

- Reuse existing Room, IndexedDB, command, outbox, GPS, network, lifecycle, backup, diagnostics and form owners. No parallel framework.
- No mass file moves, wholesale bootstrap rewrite, UI redesign, new expense categories, predictive calculations, fleet/multi-driver workflows or unrelated Admin restructuring.
- Do not weaken existing tests, lower package limits, or add broad suppressions to make a gate green.
- Physical-device/OEM acceptance is the only activity deferred until software readiness. Live Dropbox account/OAuth, backup upload, remote discovery/download and restore are mandatory software acceptance under `EXECUTION_CONTRACT.md`; CI and mocks do not prove live account behavior.
- PRs #116, #117 and #118 were merged on 2026-12-07. The earlier draft/unmerged note is historical and superseded by GitHub merge records. Phase 4B work remains separately tracked by this matrix.

## Exit gate

Phase 4B is complete only when all 16 automated acceptance groups have an explicit production-path mapping and passing positive/negative or failure-injection tests where applicable; the runtime gap matrix has no unresolved software blocker or has a narrowly documented, explicitly approved exception; TypeScript and Kotlin architecture checks are required CI gates; full required CI is green on the exact final head; and external/device limitations are accurately recorded.

After Phase 4B evidence is complete, proceed to Phase 5. The first Phase 5 module slice will be Log Book, following the module order in `DEVELOPMENT_PLAN.md`; each module remains independently scoped and acceptance-gated. Any previously recorded Phase 6 automated implementation status does not satisfy the mandatory live Dropbox software acceptance: supported OAuth/account authorization, upload, remote discovery/download and restore must be verified against a real account. Physical-device/OEM acceptance follows software readiness.


## Expanded evidence — inventory, migration and form persistence slice

- The browser backup inventory acceptance test now registers all existing feature adapters and verifies every live Dexie table is classified. It injects both an unknown table and omission of each actual table; all such mismatches must fail closed.
- The Android `NativeBackupCoverageTest.discoversFeatureTables` acceptance test enumerates all 13 registered participant IDs, verifies that the discovered set equals the registered set, and verifies all Room tables are covered. This is native inventory evidence, not yet a complete browser-to-native semantic validator equivalence proof.
- Browser migration fixtures now exercise every historical schema explicitly declared by `SamTravelsDatabase` (v1, v2, v3 and v4) to current v6, preserving record/workflow/checkpoint rows. v5 is not a declared schema version; v6 is the current schema. Room file-backed tests continue to cover v1/v2 to v3 and rollback on migration failure.
- All 19 canonical forms now run through the real `RecordFormWorkingCopyRepository` backed by `DexieRecordRepository`: a fresh runtime reopens each draft, verifies values/revision, then saves or submits and verifies terminal persistence. This closes the browser persistent-draft evidence gap only; native overlay/Room parity remains open.

- Android diagnostics now has a failure-injection instrumentation test: a Context whose diagnostic SharedPreferences always throws is passed through both diagnostic recorders, then the authoritative Room workflow still accepts and durably stores a pending intent. This complements the browser diagnostics-table failure test; it does not certify physical-device storage behavior.


## Expanded evidence — feature financial side-record rollback

The native cancellation-fee submission acceptance test now injects failure independently at each write in the multi-record submission transaction: the financial obligation update, the canonical form working-copy update, and creation of the next-trip continuation record. For each injected failure it verifies that the obligation remains pending, the draft remains in progress with its saved fee, and no continuation record is committed. The database is closed and reopened before repeating those assertions, proving the rollback is durable rather than an in-memory observation. This is targeted Room evidence for this feature transaction; it does not yet certify every feature side-record owner or cross-runtime semantic parity.


## Expanded evidence — persistence ownership inventory and migration retry

`docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json` is now the checked-in machine-readable source map for the shared persistence layer. It records TypeScript and Kotlin record-envelope validation, backup snapshot schema, browser schema declarations (v1, v2, v3, v4 and current v6), Room current v3 with migrations 1→2 and 2→3 plus checked-in schema snapshots 2 and 3, and all 11 canonical feature owners with their feature schema/migration chain, persisted-record validator source, backup participant/snapshot version and restore validator. `tests/canonical-backup-participant-inventory.test.ts` derives the live feature catalogue and asserts exact equality with the artifact, including participant and restore-validator identity.

Room migration failure/retry now has explicit coverage for both edges. `LocalDatabaseMigrationTest.failedMigrationRollsBackWithoutDeletingVersionOneRecords` injects a v1→v2 failure, verifies the raw v1 file is intact, then retries through the production chain. `LocalDatabaseMigrationTest.failedVersionTwoToThreeMigrationRollsBackAndRetriesWithoutDuplicatingLogBookEvents` injects failure after the v2→v3 table creation/copy/delete operations, verifies SQLite rolled back to v2 with the source row intact and target table absent, then retries through production migrations and verifies exactly one Log Book event.

Browser IndexedDB upgrade coverage exercises every declared historical schema v1/v2/v3/v4 to current v6, preserves rows and rejects a future version. The current Dexie declarations are schema/index-only (no application data-transform callbacks); no injected upgrade-abort/retry test has been added. Group 13 therefore remains partial until that failure/retry boundary is tested or the schema-only IndexedDB transaction guarantee is explicitly resolved as an accepted constraint.


## Expanded evidence — cross-runtime backup ownership

The native backup acceptance suite now exercises the canonical interchange ownership boundary rather than only checking the Room-local 13-participant registry. It verifies that the canonical manifest has 11 owners after the two finance sub-participants are intentionally collapsed to the browser's single `finance-records` owner. Backward compatibility may omit an empty business-expenses participant, but the same omission is rejected when records owned by that feature are present. A separate round-trip check confirms that canonical finance rows are mapped back to the exact Room payment and prepayment validator IDs by their stable record namespaces. These tests are pending exact-head CI validation; they do not yet constitute the complete generated manifest-to-migration-to-validator inventory required by Group 9/10.

## Native form coverage boundary

The current Android end-to-end Admin acceptance traverses and persists the business-start, vehicle, driver, compliance, loan, loan-payment, loan-prepayment, platform-fee, miscellaneous-expense, maintenance-visit, maintenance-expense and per-kilometre-rate paths through the Room-backed WebView. Loan payment and prepayment assert durable feature-record readback through the authoritative Room repository after the native-hosted form actions. Native overlay financial presentation is separately covered by `DriverTripFinancialPanelPresentationTest`, and fuel recovery by `FuelCorrectionCapacitorAcceptanceTest` / `Stage3AdminFuelRecoveryAcceptance`. These are valuable path-specific proofs, not proof that all 19 canonical form definitions have native presentation, draft reopen, save/submit and repository parity. The loan settlement form is still not committed by this Android scenario; remaining gaps include its complete submit path and a per-form native draft-reopen/lifecycle mapping across all 19 IDs. Group 16 remains partial until every canonical form is explicitly mapped and exercised against its native owner path.


## Exact-head CI failure review — run #47715929386

- Head: `ef5c1dfa09127bcad224dab7952529670b511b01`; PR #119 was merged on 2026-12-07; this checkpoint's draft/unmerged status is historical and superseded. Merge does not itself close all Phase 4B groups.
- Architecture: passed.
- Web/PWA: passed.
- Android: failed in `AdminFormsCapacitorAcceptanceTest.replacementAdminFormsUseRoomBackedWebView`, at the prepayment-preview assertion (source line 182 at this head). The run summary reports one instrumentation failure among 215 tests. The failure message/underlying prepayment validation cause must be recovered from the Android test report before changing production code or fixture data.
- Integrated regression: failed because its required Android result was failure; this is a downstream aggregate failure, not a separate diagnosed root cause.
- Cross-platform encrypted backup/restore: skipped.
- Production geocoder verification: skipped.
- Disposition: run is not green. Do not treat skipped gates as passes. The next implementation action is to retrieve the exact instrumentation failure detail, inspect the prepayment service's documented eligibility rules and test fixture state, then make the smallest evidence-based correction. After correction, rerun all required gates under the workflow's required conditions and record the exact resulting head.


## Exact-head CI validation — run #47717865696

- PR #119 head: `14e42f8d17c56206e184f3c43e7d789983741dbd`.
- Run result: completed successfully; PR head exactly matches the run head.
- Architecture: passed.
- Web/PWA: passed.
- Android: passed.
- Production geocoder verification: passed.
- Cross-platform encrypted backup/restore: passed.
- Integrated regression: passed.
- PR #119 was merged on 2026-12-07; this checkpoint's draft/unmerged status is historical and superseded. Merge does not itself close all Phase 4B groups.
- This is a validated checkpoint, not Phase 4B final acceptance. Any subsequent implementation commit changes the head and requires the six-gate final verification again.


## Owner-by-owner restore/rollback evidence reconciliation

The machine-readable `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json` now records exact owner-specific semantic/round-trip test names for all 11 owners and lists the common rollback tests separately. The evidence source candidate is `a634069f3662d46d987d7d8c122e1aac78f51602`; this documentation change requires a new exact-head CI run.

**Direct owner evidence:** platform (`NativeBackupCoverageTest.featureTableBackupRoundTrip`); work (`tests/semantic-backup-lifecycle-fixture-validator-parity.test.ts`, `tests/stage5-work-outbox-encrypted-restore.test.ts`, `NativeBackupWorkRestoreReplayTest`, `SharedSemanticBackupValidatorParityTest`); logbook (semantic fixture parity and `NativeBackupCoverageTest.featureTableBackupRoundTrip`); business settings (`tests/business-settings-backup.test.ts` clean-store and legacy-omission restore cases; `NativeBusinessSettingsBackupTest`); vehicle (`tests/vehicle-backup.test.ts` required participant/canonical record; `NativeVehicleBackupTest`); driver records (`tests/driver-records-backup.test.ts` profiles and assignment history; `NativeDriverRecordsBackupTest`); compliance (`tests/compliance-backup.test.ts` relationship restore and overlap/correction history; `NativeComplianceBackupTest`); maintenance (`tests/maintenance-backup.test.ts` visits/rate history and immutable accrual restore; `NativeMaintenanceBackupTest`, `NativeMaintenanceBackupRoomTest`); finance (`tests/finance-backup.test.ts` loan/payment/prepayment round-trip; `NativeFinancePaymentBackupTest`, `NativeBackupManifestCompatibilityTest.canonicalFinanceInterchangeRoundTripsToPreciseRoomOwners`); business expenses (`tests/business-expenses-backup.test.ts` fuel facts and correction history; `NativeBusinessExpensesBackupTest`, `NativeBusinessExpensesRoomBackupTest`); performance (`tests/performance-backup.test.ts` target and independent pre-business costs; `NativePerformanceBackupTest`).

**Shared rollback evidence only:** browser `can roll back a restored dataset from its retained pre-restore checkpoint`, `recovers feature-owned records when restore is interrupted after writes`, and `rolls back to the pre-restore snapshot when a table write is interrupted`; Room `NativeBackupCoverageTest.rollsBackFeatureOwnedRoomRestoreWhenAnInjectedFailureInterruptsReplacement`, `BackupRestoreTransactionFailureTest.injectedFailureDuringReplacementRollsBackTheRoomTransaction`, `NativeBackupRestoreCoordinatorTest.productionRestoreReopenRecoveryAndReexportPreservePreRestoreGraph`, and `NativeBackupRestoreCoordinatorTest.injectedPostReplacementFailureUsesProductionRollbackAndPreservesBaseline`.

**Disposition:** no independent owner-specific rollback failure-injection test has been identified for any of the 11 owners. The owner-specific suites prove their stated round-trip/semantic behavior, not independent rollback behavior. Group 10 remains **partial/open**; no per-owner rollback claim is closed. Physical-device/OEM and owner-run restore remain manual gates.


## Batch 3 closeout

Batch 3 covers Groups 9, 10 and 13 only. The ownership inventory, all-11-owner semantic/round-trip reconciliation, shared production rollback boundary evidence, Room migration retry and browser IndexedDB upgrade abort/retry test are now recorded. Implementation commits: `3c8b9b21089d6bbbecff13f2a1d374e5ebabd276` (browser upgrade abort/retry) and `6fade10be9afbbec65331aa04f225d6f07e7f99b` (exact owner test inventory). Batch 3 is ready for final exact-head CI validation; Phase 4B remains open, and Batch 2/Batch 4 remain untouched.


## Exact-head Batch 2 CI checkpoint — run #47741722378

- PR: #120 (`feature/phase4b-batch2-durability-parity`), merged on 2026-12-07. Its exact-head evidence remains a historical Batch 2 checkpoint.
- Exact PR head tested: `6808032e0188f070af079f799581f3f08f7f5cd9`.
- GitHub Actions run: [#47741722378](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47741722378) — completed successfully on that exact head.
- All six required gates passed: Web/PWA, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.
- This is a passing Batch 2 checkpoint only. It does not close Batch 2 or Groups 1–8; the next bounded Group 3 acceptance gap is simultaneous duplicate delivery at the production receiver and proof that downstream effects are not duplicated.
- Any subsequent commit invalidates this exact-head CI claim for the new head and requires all six gates again.


## Group 3 — simultaneous receiver delivery slice (implementation; CI pending)

- `packages/application/src/work-event-consumer-receipt.ts` now acquires a compare-and-set `processing` receipt before running consumer effects. Completed receipts remain replay no-ops; failed effects move the claim to `retryable`; an abandoned processing claim can be reclaimed after its 30-second lease. Existing schema-v1 completed receipts remain recognized.
- `tests/work-event-consumer-receipt.test.ts` now holds the first consumer effect in flight and delivers the same immutable event concurrently; the second delivery is rejected as in-progress, the effect runs once, and a later replay observes the completed receipt. The failure/retry test now verifies the durable retryable state.
- `tests/work-shift-rotate-logbook-integration.test.ts` now races two production `WorkApplicationCoordinatorV1` outbox replays and asserts Maintenance accrual, Log Book projection refresh, and producer acknowledgement each occur once.
- Implementation commits: `3c9311e9c3c96332ca5c157b1cd3874ac9defc8f`; focused race test `b0c51012a4da03ec94e68c6b836e70005fd688ed`; production replay race `52b5c9890dab3630667b9eacbd34a9de00976d4b`.
- Validation is pending. Run #47744272375 was queued against the implementation head before this documentation update; all six gates must be rerun on the final documentation head. Group 3 remains open until that validation passes and the lease/recovery behavior is verified by CI.


## Group 3 Android CI correction — run #47744429524

- Validation run [#47744429524](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47744429524) failed on PR #120 head `d3badfc2e1f5fb798029b88704676b646f02161e`.
- Architecture and Web gates passed. Android failed in `DriverWorkflowCapacitorBridgeTest.roomOutboxReplayRunsSharedWorkCoordinatorMaintenanceAndLogBookIntegrationAfterWebViewRestart`: the test still expected consumer receipt payload `schemaVersion=1`, while the new versioned receipt payload is schema version 2. The record envelope remains schema version 1; the nested receipt payload is schema version 2.
- Integrated regression failed because Android failed; production geocoder and cross-platform encrypted backup restore were skipped as dependent gates. This is not a six-gate pass.
- Corrected only the stale Android assertion to expect payload schema version 2 in commit `4b9984a98868d7e07f61317f92a84a511a7c6874`.
- Re-run all six required gates on the updated final head. Do not close Group 3 until Android and all dependent gates pass.

## Group 3 — successful six-gate validation (run #47747077201)

- Validation run [#47747077201](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47747077201) completed successfully for PR #120 head `9b5ab40a46b390a734148ecd8653ddfb2e569278`.
- All six required jobs passed: architecture, web, android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression gate.
- The Android receipt schema assertion correction in `4b9984a98868d7e07f61317f92a84a511a7c6874` is validated by this run; the simultaneous duplicate receiver-delivery tests and production coordinator replay race also passed in the complete suite.
- This run validates the pre-evidence documentation head only. Updating these tracking documents creates a new head, so all six gates must run again on that exact final documentation head before Batch 2 or Group 3 is closed.


## Batch 2 merged-head CI reconciliation — 2026-12-11

- PR #120 was merged on 2026-12-07 at final head `a5b2880700e985f0e58b94daa400f11e86136cd7`.
- [Workflow run #47749925462](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47749925462) passed all six required jobs on that exact head: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore and Integrated regression gate.
- The six-gate pass is verification evidence for that head; it does not, by itself, close every Batch 2 matrix group. Group status remains governed by the production-path and acceptance evidence recorded in the consolidated gap register. Phase 4B remains open until all required groups and separately deferred manual gates are accurately dispositioned.


## Startup recovery — retry and database-isolation evidence (CI pending)

- `NativeStartupRecovery.ensure` keys readiness by the physical Room database path (with a per-instance fallback for in-memory databases). Recovery is marked ready only after `NativeBackupRecovery.recoverPending` returns successfully; exceptions leave the database eligible for a later retry.
- `NativeBackupStartupRecoveryTest.failedStartupRecoveryDoesNotCacheReadinessAndCanBeRetried` injects a SQLite trigger failure during checkpoint rollback, verifies the failed recovery leaves the restored data intact, removes the injected fault, and verifies the same database retries successfully and becomes idempotently ready.
- `NativeBackupStartupRecoveryTest.readinessForOneDatabaseDoesNotSkipAnotherDatabaseRecovery` marks one database ready, seeds a pending restore in a distinct Room database, and verifies the second database independently rolls back its checkpoint.
- Existing `recoversRestoredUnverifiedRoomCheckpointAfterDatabaseReopen` and `DriverWorkflowProcessRestartTest` remain complementary evidence for reopened-database recovery and workflow survival across the CI force-stop/OS-reboot boundary.
- Implementation/test commit: `ba024c00222fc529e985143ed92af9ce04da8b0a`. CI run [#48915615292](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48915615292) was triggered for this test head; validation is pending. Do not close the startup-recovery group until the six required gates pass on the final head.
- These tests exercise Room recovery on CI; physical-device/OEM and live Dropbox acceptance remain separate manual gates.


## Native GPS acquisition cleanup — implementation and regression evidence (CI pending)

- `DriverWorkflowPlugin.requestReliableFix` now removes a location listener and pending timeout on the partial-acquisition exception path, in addition to releasing the wake lock. This covers providers that register a listener and then throw while completing request setup.
- `DriverWorkflowNativeGpsBridgeAcceptanceTest.sixSequentialCapacitorGpsCapturesUseIndependentNativeFixes` now also injects that provider failure after listener registration and verifies the WebView receives the failure and the native listener is removed.
- Existing coverage continues to verify six independent native requests/fixes, listener cleanup after successful capture, the 50m/30s GPS evidence policy, and rejection of inaccurate, stale, or invalid coordinates.
- Implementation/test commit: `5487ba031860c40758913daaa412a39704f5b3bd`. Validation is pending on the final PR head; do not close GPS parity until all six required gates pass.


## Operational-date shared fixture expansion — CI pending

The shared operational-truth fixture now exercises both browser and Room date classification at the 04:00 Asia/Kolkata boundary: immediately before/at/after, UTC/IST date rollover, year rollover and equivalent offset-form timestamps. The PWA and Android instrumented parity tests consume the same contract data. This is narrow deterministic classification evidence only; it does not close clock-change, downtime/resume or production rotation idempotency acceptance. Group 6 remains partial/open until those cases and all six CI gates pass on the exact final PR head.


## Network failure classification — CI pending

The Cloudflare proxy now returns sanitized failure categories, distinguishing provider authentication/configuration, rejected requests and transient provider unavailability. Browser and Android durable queues persist terminal `failed` status for permanent failures and retain bounded backoff for transient failures. Targeted tests cover proxy secret redaction, PWA adapter classification, durable IndexedDB terminal state in `tests/timeline-enrichment-failure-classification.test.ts`, native category mapping and Room exclusion of terminal rows from automatic retry. Group 7 remains partial until the complete application network-call inventory and retry/replay-order acceptance are proven. No CI pass is claimed for this head yet.


## PWA/native supported-command parity map — CI pending

The shared parity fixture now declares all 10 accepted driver event types and their state transitions. Both the PWA domain transition function and Android Room transition policy consume the same fixture. Existing production-path evidence compares the same interruption scenario's state sequence, final revision, event count, outbox count and recovered intent; the live cross-surface test verifies a PWA trip-create followed by native-overlay ride-start against the shared Room projection. This is not yet a full committed-outcome/revision comparison for every command: legacy `trip_end`/`ride_cancel`, all per-command negative/stale cases and retry paths remain open. Group 8 remains partial.


## Batch 2 closeout evidence addendum — operational date and legacy-command parity

This addendum supersedes the earlier Group 6 and Group 8 statements above only for the specifically named subgaps below. It does not broaden their acceptance claims.

### Group 6 — operational-date clock changes and confirmed recovery

- Shared fixture: `tests/fixtures/operational-truth-v1.json::clockChangeCases` (before 04:00, forward jump across 04:00, backward correction before boundary, and forward crossing again).
- PWA: `tests/operational-truth-contract.test.ts::keeps the same 04:00 boundary identity across forward and backward wall-clock corrections`.
- Room: `OperationalTruthContractParityTest.clockCorrectionsKeepOneDeterministicBoundaryWithoutAutoRotation`.
- PWA downtime/resume: `tests/operational-boundary-resume.test.ts::retains the old shift across downtime, then commits one confirmed rotation after reopen`.
- Room persistent recovery: `OperationalBoundaryRotationRecoveryTest.confirmedRotationAfterDowntimeSurvivesRoomReopenAndRecordedReplayExactlyOnce`.
- Existing active-trip and 04:00 persistence checks remain: `DriverWorkflowV2Test.defersFourAmRotationDuringActiveTripAndCommitsItOnceAfterTripCloses`; `DriverWorkflowParityInterruptionTest.operationalDayBoundarySurvivesRoomReopenAndUsesFourAmIndiaCutover`.
- Contract interpretation: wall-clock changes affect the pending indicator and operational-date classification; the deterministic boundary identity remains stable. Clock crossing, app startup, or resume does not autonomously rotate a shift. Rotation requires explicit confirmation with odometer evidence. Rollback before 04:00 clears the pending indicator without mutating workflow state.
- Disposition: the named software clock-change/downtime/confirmed-rotation subgap is covered. Physical-device/OEM clock behavior remains manual; Group 6 as a whole remains partial if other production-path requirements are outstanding.

### Group 8 — legacy aliases and invalid-transition rejection

- Shared fixture: `tests/fixtures/driver-workflow-parity-v1.json::legacyCommandCases` and `invalidTransitionCases`.
- PWA: `tests/driver-workflow-legacy-parity.test.ts::commits both legacy terminal aliases with the same state and revision sequence as Room`; `rejects every shared invalid transition before writing intents or events`.
- Room: `DriverWorkflowLegacyParityTest.legacyTripStartEndAndRideCancelCommitSameStateAndRevisionSequencesAsPwa`; `invalidLegacyAndV2TransitionsAreRejectedWithoutPersistingIntentsOrEvents`.
- Production guard: `packages/storage-browser/src/driver-workflow.ts::DexieDriverWorkflowRepository.queueIntent` now checks `transitionTarget` before persistence while retaining the established specific validation-error precedence. Android `DriverWorkflowStore.queue` already applied the matching guard.
- Disposition: legacy `trip_end`/`ride_cancel` commit parity and shared invalid-transition pre-write rejection are covered. The complete per-command valid/stale/retry/interruption same-outcome matrix remains open; Group 8 remains partial.

### Candidate validation record

- Code candidate: `afdcc15c5433f077e15b8fc679e9565bc66fe810`.
- [Run #48934854135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48934854135) passed all six required gates on that exact code candidate: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.
- This evidence predates this documentation addendum. The documentation-inclusive head must receive a fresh six-gate run before the addendum is considered finally validated. PR #139 remains draft/open/unmerged; physical-device/OEM and live Dropbox acceptance remain manual.


## Documentation-inclusive exact-head closeout — 2026-12-12

- Frozen PR #139 head: `6a623daa23c7dbb202535ba76f303d3cc39f8005` (`feature/phase4b-batch2-recovery-parity`).
- [Workflow run #48936117207](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48936117207) passed all six required gates on that exact SHA: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression gate.
- This is the verified exact-head CI closeout for this candidate. It validates the named software evidence recorded above, not blanket closure of Batch 2, all 16 Phase 4B groups, or the separately documented manual acceptance activities.
- PR #139 is confirmed open/draft/unmerged. Keep it that way unless the owner explicitly authorizes a status change or merge.


## Documentation-inclusive exact-head CI reconciliation — 2026-12-12

- PR #139 head tested: `748a74b062907a1a6d576c0f99724ab340df7ca1` on `feature/phase4b-batch2-recovery-parity`.
- [Workflow run #48938738563](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48938738563) completed successfully on that exact SHA. All six required jobs passed: Architecture, Web, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.
- The earlier #48936117207 record remains historical evidence for its own exact SHA; it does not validate the newer tested SHA.
- This confirms the named software evidence on the tested head only. It does not close all Batch 2 Groups 1–8, all Phase 4B groups, or the separately documented manual acceptance activities. Physical-device/OEM and live Dropbox/owner-run restore remain manual.
- PR #139 was rechecked as open, draft, and unmerged. No merge or draft-status change is authorized.
- This documentation reconciliation is committed after the tested head. The resulting documentation-inclusive head requires its own six-gate run before it can be described as final-head validated.


## Group 1 — authoritative store and boundary audit (2026-12-12; reconciled production source inventory)

**Audited production source head:** PR #139, `a01b755dd413b20f472d6bf77b0efd890553fe6d`; reconciled checkpoint head: `a2476c03bcbcc46cecc87dbab9217a623dcc6eef`. **Audit disposition:** the WebView repository selector and bootstrap composition root have been traced; browser and Android write owners are mapped; the 15-file Room gateway allowlist and Kotlin PSI negative bypass regression are reconciled. No competing business store or out-of-boundary DAO bypass was found in the inspected production tree. Group 1 is closed as an audit-only item; this does not close Groups 2–8 or Phase 4B.

### Runtime and write-owner map

- **Browser-only PWA:** `packages/storage-browser/src/database.ts` defines the single Dexie database (`sam-travels-browser`, schema v6) and its authoritative tables. `packages/storage-browser/src/index.ts::DexieRecordRepository` owns record-envelope get/put/list/remove and revision-guarded `compareAndSetMany` writes. `packages/storage-browser/src/driver-workflow.ts::DexieDriverWorkflowRepository` owns workflow intent, event, state and outbox transactions. `packages/storage-browser/src/feature-extension-upgrade-transaction.ts::DexieFeatureExtensionUpgradeTransaction` owns feature-upgrade writes and installed-version publication in one IndexedDB transaction. `packages/storage-browser/src/backup-snapshot.ts` owns consistent snapshot/restore coordination; diagnostics are separately non-authoritative in `local-diagnostics.ts`.
- **Android WebView:** `android/app/src/main/java/in/samtravels/app/RoomStorePlugin.kt` is the Capacitor `RoomStore` bridge/repository adapter. It opens `sam-travels.db` and exposes record get/put/list/remove, revision-guarded `compareAndSetStoredRecord`, and atomic `commitFeatureUpgradeBatch`. Generic record deletion is restricted to the transient form-working-copy namespace. Business feature and workflow writes are expected to enter through this repository boundary or their explicit application gateway, not IndexedDB.
- **Android workflow WebView bridge:** `DriverWorkflowPlugin.kt` obtains its database from `DriverOverlayDatabaseFactory` and delegates commands to `DriverWorkflowStore`; the store commits queued intents and completed event/state/intent/outbox/side-record changes under Room transactions. Specialized owners include `DriverWorkflowOutbox.kt`, `OperationalConflictStore.kt`, `DriverCancellationFeeStore.kt`, `DriverFinancialContinuationStore.kt`, `WorkDriverContextResolver.kt`, and `WorkDailyBusinessKilometreStore.kt`.
- **Android native overlay:** `DriverOverlayService.kt` dispatches to the same `DriverWorkflowStore` and specialized Room gateways. `DriverOverlayRuntimeFactories.kt::DriverOverlayDatabaseFactory` opens `sam-travels.db` in production (the alternate name is a test-only override). The overlay's Room handle is a separate connection, not a separate business database; multi-instance invalidation is enabled.
- **Android backup/recovery and background worker:** `BackupPlugin.kt`, `DailyDropboxBackupWorker.kt`, `NativeBackupCoverage.kt`, and `NativeFeatureBackupParticipants.kt` operate on the same Room database. Snapshot/checkpoint, replacement, rollback, and verification writes are owned by the shared Room transaction/recovery coordinator. Dropbox transport status and OAuth/overlay preferences are operational metadata, not a second business-record store.
- **Physical schema owner:** `LocalDatabase.kt` declares the Room `records` and `logbook_events` tables, DAOs, schema version, and ordered migrations. `docs/LOCAL_PERSISTENCE_CONTRACT.md` defines IndexedDB as browser-only authority and Room as installed-Android authority, with WebView and overlay as clients of the same Room-backed boundary.

### Enforcement and regression evidence

- `android/app/src/test/java/in/samtravels/app/KotlinArchitectureBoundaryTest.kt::productionRoomDaoCallsStayInsideApprovedGateways` walks all production Kotlin sources and uses Kotlin PSI to reject `records()`, `logBookEvents()`, and raw SQLite calls outside the explicit 15-file gateway allowlist. Its negative fixture proves direct DAO reads/writes and raw SQL outside that allowlist are rejected; comments and string literals do not spoof the scan.
- `scripts/check-architecture.mjs` walks TypeScript/JavaScript/Kotlin/Java sources and enforces platform-neutral layering, feature public-entry imports, and the rule that browser persistence modules are private to the browser adapter. The Architecture CI job passed on the audited source head.
- `tests/transaction-recovery-guarantees.test.ts` exercises the production Dexie workflow repository: injected failure at each event/state/intent/outbox write boundary rolls back to the pre-existing pending intent after close/reopen; duplicate completion produces one event/revision/outbox; competing PWA/overlay intents produce one winner and durable conflict evidence.
- `tests/driver-workflow-side-record-atomicity.test.ts`, `tests/feature-record-dexie-atomicity.test.ts`, and the Room `DriverWorkflowAtomicFailureTest` / `DriverCancellationFeeStoreTest` cover the separately owned multi-record commit windows; they are Group 2 atomicity evidence, not a substitute for Group 1 call-site inventory.

### Group 1 audit reconciliation — completed

1. The WebView composition root creates one platform repository and shares it with application services; Android selects the Room-backed bridge while browser-only mode selects Dexie.
2. The production write-owner map identifies the authoritative repository or named transaction gateway for workflow, feature records, projections/obligations, timeline enrichment and backup/restore. The 15-file Room DAO/SQLite allowlist is explicitly enforced by the Kotlin PSI architecture regression and its negative bypass fixture.
3. Multiple Room handles are connections to the same `sam-travels.db`; browser IndexedDB and Android Room are separate runtime-specific authorities, with no Android business-history dual-write identified.

These are completed audit findings, not remaining Group 1 work. Group 1 is closed as an audit-only item.

No product code was changed by this audit. PR #139 remains open/draft/unmerged. Physical-device/OEM and owner-run live Dropbox restore remain separate manual acceptance gates.

**Historical source-head CI:** [run #48940498016](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48940498016) passed all six gates on `a01b755dd413b20f472d6bf77b0efd890553fe6d`. **Latest verified source checkpoint:** [run #8687](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48942581600) passed all six required gates on `a2476c03bcbcc46cecc87dbab9217a623dcc6eef`. This run validates that source/test checkpoint, not the subsequent tracking-document reconciliation commits. Any later commit creates a new head and requires a fresh six-gate run.

## Group 2 — Room feature-record operation receipt atomicity

- Production owner: `FeatureRecordService.commitOperation` commits a feature-owned record and its durable operation receipt through `AtomicRecordBatchRepository.compareAndSetMany`. Android `RoomRecordRepository.compareAndSetMany` delegates to the production `RoomStore.commitFeatureUpgradeBatch` Room transaction.
- `RoomFeatureRecordOperationReceiptAtomicityTest.featureRecordCreateAndOperationReceiptRollbackTogetherAcrossReopenAndRetry` injects a SQLite abort on the receipt insert after the target create, closes/reopens Room, verifies both records are absent, retries the identical batch successfully, and verifies a repeated stale batch cannot create another effect.
- `RoomFeatureRecordOperationReceiptAtomicityTest.featureRecordUpdateAndOperationReceiptRollbackTogetherAcrossReopenAndRetry` injects the same failure after the target update, proves the original target and absent receipt survive reopen, retries successfully, and verifies the target advances only once.
- Implementation/test commit: `7b9dac04650e482045bd6d42ef5980ba3fc6c18a`. Exact-head Android and six-gate CI verification is pending for the documentation-inclusive candidate.
- This closes only the identified Room operation-receipt transaction evidence gap. The complete feature-owned multi-record transaction inventory remains open; Group 2 and Batch 2 remain open.

## Group 2 — additional Room workflow side-record transaction evidence

The Room workflow transaction-path inventory has been extended with four failure-injection/reopen/retry cases in `RoomWorkflowSideRecordAtomicityTest.kt`:

| Production side-record path | Failure boundary | Required rollback/retry evidence |
|---|---|---|
| Completed-ride financial obligation | Obligation insert during `end_ride` completion | No event/state/intent/outbox/obligation partial commit after reopen; same completion retries successfully |
| Daily business-kilometre projection | Later outbox insert after projection append during `shift_end` | Projection, workflow state, event, intent, outbox and selected-driver lock all roll back; retry commits one projection |
| Financial continuation claim | Intent insert after `markAttempting` during `trip_create` queue | Continuation remains pending and unclaimed after reopen; same command retries |
| Financial continuation completion | Continuation update after trip-create event/state/intent/outbox writes | Workflow writes roll back while continuation remains attempting; same completion retries and acknowledges |

These tests use SQLite triggers against the production Room transaction path. They are targeted evidence only; the broader feature-owned transaction-path inventory is still incomplete. Group 2 remains open. PR #144 exact head `8d240a759f4f46ffc8ada269a276f0cbf881ab7c` passed Android and all six required CI gates in run `48998591441`.


## Group 2 — Room financial form submission transaction evidence

The two financial submission owners are now covered by `RoomTripFinancialSubmissionAtomicityTest.kt`:

| Production transaction | Injected failure boundary | Verified recovery |
|---|---|---|
| Completed-ride financial submission | Continuation insert after obligation and working-copy updates | Both prior writes roll back across Room reopen; same submission retries and creates the continuation |
| Cancellation-fee submission | Continuation insert after obligation and working-copy updates | Both prior writes roll back across Room reopen; same submission retries and creates the continuation |

The tests exercise the production Room gateways and SQLite transaction boundary, not mocks. They extend existing cancellation-fee failure-boundary tests and completed-ride submission invariants. Group 2 remains open pending the complete feature-owned transaction-path inventory. The test implementation commit is `b5bc3a0f7fd806550d82c883af91bba8c2ded413`; final documentation-inclusive six-gate CI is required.

## Group 2 — consolidated Room transaction-path inventory

The complete Room transaction-owner map, including single-record and read-only boundaries, is maintained in the Gap Register's **consolidated Room transaction-path inventory** section. The audit covered every Android production Kotlin source file and found no additional unclassified multi-record transaction owner.

Key evidence distinctions:
- Feature-record batch writes and durable operation receipts use the shared Room compare-and-set batch transaction; tests inject failure between target and receipt/chain-head writes.
- Workflow queue/completion transactions own the related state, event, intent, outbox, selected-driver lock, daily-distance projection, trip obligations and financial continuation state. The existing rotation rollback tests now also retry the same event successfully after Room reopen.
- Financial form submission commits obligation, working-copy and continuation together; the two submission paths have close/reopen rollback and retry tests.
- Backup/restore uses one shared database transaction boundary across feature adapters; owner-specific semantic tests are not misrepresented as independent adapter transactions.
- Single-row state changes and independent per-row timeline reconciliation are not classified as multi-record atomic commits.

**Disposition:** source inventory complete. Group 2 remains open pending exact-head Android instrumentation and all six required CI gates, plus the broader Group 2 acceptance requirements. This inventory does not close the group, authorize a merge, or replace live Dropbox software acceptance.

## Group 2 — browser Dexie transaction-path inventory

The browser owner inventory is maintained alongside the Room inventory in the Gap Register. It covers Dexie feature-record CAS batches, feature extension migration/publication, driver workflow queue/completion, backup snapshot/restore, schema upgrades, and the single-row/best-effort paths. Browser automated evidence remains explicitly distinct from Room instrumentation evidence; no cross-runtime substitution is claimed.

**Disposition:** both persistence-adapter source inventories are complete. Group 2 remains open pending exact-head Android instrumentation, all six required CI gates, and the broader acceptance requirements.


## Group 2 — consolidated Timeline and completed-ride financial recovery evidence

| Production owner | Failure boundary | Recovery proof | Source contribution |
|---|---|---|---|
| `TimelineEnrichmentStore.enqueueDriverEventLocations` | Second ordered derived queue insert | Durable first row; Room reopen; replay inserts only the missing row without revising the first | PR #145 |
| `TimelineEnrichmentStore.normalizeLegacyNetworkDisabledRows` | Second ordered legacy-row rewrite | Durable per-record progress; Room reopen; replay normalizes the remaining row exactly once | PR #145 |
| `DriverTripFinancialStore.submit` | Completed-ride obligation update | Obligation/draft/continuation remain unchanged across reopen; retry commits together | PR #147 |
| `DriverTripFinancialStore.submit` | Canonical form working-copy update | Obligation/draft/continuation remain unchanged across reopen; retry commits together | PR #147 |

Timeline reconciliation is intentionally resumable per record, not an all-or-nothing batch. These targeted proofs preserve independent failure boundaries; Group 2 remains open.


## Group 2 — consolidated exact-head verification update (2026-12-13)

The consolidated PR #148 head `7f9c4cd59ebe8b2c1693be2cc1ccc5ab1b2a1e15` completed Android instrumentation and all six required CI gates successfully in [workflow run #49064831381](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49064831381). This exact-head result supersedes the earlier pending-verification wording above for the consolidated candidate only.

The verified head includes the Room feature-event/chain-head and operation-receipt rollback cases; workflow side-record and shift-rotation rollback/retry cases; completed-ride and cancellation-fee submission rollback; and the Timeline partial-progress/reopen/retry evidence. The source inventory is complete, and the evidence continues to distinguish independent per-record reconciliation from all-or-nothing transaction atomicity.

**Disposition:** exact-head Android and six-gate verification for this consolidated candidate passed. Group 2 and Batch 2 remain open pending the full owning acceptance review and explicit owner authorization; this result does not close either, prove separately owned live Dropbox acceptance, or imply software readiness. PR #148 remains draft/unmerged; protected PRs #139 and #141 remain open/draft/unmerged and untouched.


## Group 2 — browser Dexie reopen/retry evidence addendum (2026-12-13)

- **Feature upgrade publication failure:** `tests/feature-extension-upgrade-coordinator.test.ts::rolls back real IndexedDB migration writes when installed-version publication fails, then reopens and retries` injects the failure at the production adapter's installed-version metadata write after the migration record write. Both rows are absent after database close/reopen; the same upgrade then succeeds and both rows are present.
- **Backup restore interruption:** `tests/backup-restore-failure-recovery.test.ts::rolls back to the pre-restore snapshot when a table write is interrupted` now verifies the pre-restore record and durable `rollback_complete` checkpoint after database close/reopen, then retries the same snapshot and verifies the restored data and `restored_unverified` checkpoint.
- Both are browser/Dexie production-path automated regressions. They supplement, rather than replace, the Room reopen/retry evidence.
- **Exact-head verification:** PR #148 commit `f8746bfad4c6f2b8d53f1c1f414c80ae04bad659` passed all six required CI gates in [workflow run #49077540294](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49077540294): Architecture, Web, Android, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression gate. All six jobs completed successfully on that exact SHA. Automated and rendered-Web results do not substitute for live Dropbox account OAuth/upload/discovery/download/restore. Group 2 remains open.

## Group 2 — latest exact-head verification update (2026-12-13)

PR #148 head `4abe66fc289279738cfee95d3b202f5a3a4bb324` passed all six required CI gates in [workflow run #49086433981](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49086433981). The six successful jobs were Architecture, Web (including the rendered PWA acceptance journeys), Android (including Room instrumentation), Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression gate. Each result belongs to this exact commit.

The consolidated Android evidence on this head includes:
- `RoomWorkflowSideRecordAtomicityTest`: completed-ride obligation creation, daily-distance projection, continuation claim/intent, trip-create completion, and completed-ride financial side-record failures; rollback is checked after Room close/reopen, with retry where applicable.
- `RoomFeatureRecordOperationReceiptAtomicityTest`: feature-record create and update roll back together with their durable operation receipt, survive database reopen without partial state, and accept the same retry without duplicate effects.
- `RoomTripFinancialSubmissionAtomicityTest`: completed-ride and cancellation-fee submissions preserve pending obligations and drafts when continuation creation fails, then retry successfully after reopen.
- `DriverWorkflowContinuationRotationRollbackTest`: continuation and shift-rotation side-record failure windows preserve the prior workflow state across reopen and retry.
- `TimelineEnrichmentReconciliationRecoveryTest`: independently persisted queue/normalization rows resume safely after partial progress and database reopen; this is explicitly resumable per-record behavior, not an all-or-nothing batch claim.

The browser regressions on this same head also prove IndexedDB rollback after close/reopen and successful retry for feature-upgrade publication and interrupted restore. The Web job completed the rendered PWA journeys; Android instrumentation completed in the Android job.

**Disposition:** this is exact-head automated verification, not Group 2 closure. Group 2 and Batch 2 remain open pending the complete owning acceptance review and any remaining cross-group requirements. Mocked Dropbox calls do not prove live Dropbox authorization, account upload, remote discovery/download, or restore; those remain mandatory software acceptance. Physical-device/OEM checks remain separate. PR #148 remains draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 2 — live Android Dropbox account acceptance (2026-12-13)

**Owner-performed live integration evidence (Android APK):**
- Real Dropbox OAuth connection returned to the app and displayed `CONNECTED`.
- Manual encrypted backup uploaded to the account; remote history listed the uploaded `.stbackup` file.
- The selected remote backup was restored on the same device using the saved local recovery key.
- The app created a recovery checkpoint and exposed `restored unverified`; the owner inspected and confirmed the restored business records.
- The owner verified/discarded the checkpoint; refresh showed no pending recovery checkpoints.

**Verification classification:** live same-device Dropbox connection, encrypted upload, remote discovery, restore, and checkpoint lifecycle demonstrated. The selected artifact was retrieved as part of restore; a separate standalone download action was not shown. Cross-device portable-key restore, background scheduler/Doze/offline/reboot behavior, and deployed PWA OAuth/credential persistence remain unverified. This evidence does not close Group 2 or Batch 2. PR #148 remains draft/unmerged; protected PRs #139 and #141 remain untouched.


## Exact-head update — cross-runtime Timeline due-order parity (2026-12-13)

Current PR #148 head `f7b7502dbe5e8ea099d4780b5373588fbd021cd2` passed all six required gates in [workflow run #49094751146](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49094751146). The run completed successfully for Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression. The PWA and Room due-batch ordering regressions are included on this exact head. Group 7's identified ordering divergence is verified; broader retry/replay ordering and offline/resume acceptance remain open. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched.


## Group 8 — per-command committed outcome parity (implemented; code-head CI passed)

- Expanded the existing PWA and Room V2 and legacy production-path tests to assert every supported command transition in the shared fixture, rather than checking only the final state sequence.
- For each exercised command, both runtimes compare the committed prior/next state and workflow version with `commandTransitionCases`; then compare the committed event revision with the resulting snapshot revision and the command's expected revision increment.
- Both runtimes also verify the matching undelivered `work.driver-event-committed` outbox row, including stable row ID, event ID, revision, integration ID and event name.
- PWA coverage: `tests/driver-workflow-v2.test.ts` and `tests/driver-workflow-legacy-parity.test.ts`.
- Room coverage: `DriverWorkflowV2Test.kt` and `DriverWorkflowLegacyParityTest.kt`; Android instrumentation stages and reads the same `driver-workflow-parity-v1.json` fixture.
- Code commit: `bde338f995976016a49d22975ddda608a5ef6da0`. [Workflow run #49103217498](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49103217498) completed successfully on that exact code head: Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.
- Android completed `gradle assembleDebug assembleDebugAndroidTest testDebugUnitTest assembleRelease`, the focused GPS lifecycle contract test, and the required Room/workflow/backup reliability instrumentation step successfully.
- This closes the identified committed happy-path outcome parity gap only. Stale-revision, retry and interruption parity across every command, broader cross-surface lifecycle acceptance, and Group 8 as a whole remain open. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — stale-revision rejection parity (implemented; exact-head CI passed)

- Added PWA/Dexie and Android/Room production-path tests for all ten supported command transition cases in the shared parity fixture.
- Each test attempts to commit a command with expected revision 0 while the durable state is at revision 1. Both runtimes assert the same stale-revision rejection and durable conflict decision, with unchanged workflow state/revision and no partial intent, event, or outbox writes.
- The conflict record is checked for command/event identity, command type, expected revision/prior state, and actual current revision/state.
- PWA: `tests/driver-workflow-stale-revision-parity.test.ts`; Room: `DriverWorkflowStaleRevisionParityTest`.
- Exact code head `15e02b05d71e109efbc1696f1906691c76ddb219` passed all six required gates in [workflow run #49110341684](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49110341684): Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.

This closes the identified stale-revision rejection/conflict-record parity gap only. Retry/interruption parity across every command and broader Group 8 acceptance remain open. Group 2, Batch 2 and Phase 4B remain open; PR #148 remains draft/unmerged and PRs #139 and #141 remain protected and untouched.


## Group 8 — durable stale-conflict reopen parity (implemented; exact-head CI passed)

- Extended the PWA/Dexie stale-revision test to close and reopen the real IndexedDB database, then reassert unchanged workflow snapshot, no pending intents/events/outbox rows, and exactly one unchanged durable stale-revision conflict record.
- Added Android Room instrumentation test `DriverWorkflowStaleRevisionDurabilityParityTest.allTenStaleRevisionConflictsSurviveRoomCloseAndReopenWithoutPartialWrites`. It exercises all ten shared command-transition cases against a file-backed Room database, closes/reopens between each case, and rechecks conflict durability and absence of partial writes.
- Exact PR #148 head `58d8fff935455b2ae06166bc1fe1ad02b30efe91` passed all six required gates in [workflow run #49116104813](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49116104813): Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.
- This closes only the database-reopen durability check for stale-revision conflicts across these ten command cases. Retry/interruption parity, other conflict/recovery paths, broader Group 8 lifecycle acceptance, and Group 2/Batch 2/Phase 4B remain open. PR #148 remains open/draft/unmerged; protected PRs #139 and #141 remain open/draft/unmerged and untouched. No merge or closure is implied.


## Expanded evidence — Group 8 legacy retry after durable recovery

- PWA: `tests/driver-workflow-legacy-parity.test.ts::retries both legacy terminal aliases after durable needs-attention recovery` exercises the real Dexie repository and `DriverWorkflowService.retry`. It persists the intent as `needs_attention` with `location_unavailable`, closes/reopens IndexedDB, retries using the original transition time for GPS capture, and verifies the recorded intent, state/revision, committed event and undelivered outbox.
- Room: `DriverWorkflowLegacyRecoveryParityTest.bothLegacyTerminalAliasesRecoverAndRetryAfterRoomReopenWithPwaParity` performs the corresponding file-backed Room sequence, closes/reopens the database before retry, and checks the same state/revision/event/outbox contract.
- Both use the shared legacy fixture sequences `trip_start → trip_end` and `trip_start → ride_cancel`.
- The initial Android regression run found a timestamp-ordering defect in the new test setup, not production code. The fixture now captures its base time at test execution and queues each intent with a fresh creation timestamp. The production timestamp contract remains unchanged.
- Exact code head `3c77ea045dfb3c4aee36d2ff9bff18d21ea411c5` passed all six required gates in [run #49121555135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49121555135).

This evidence closes only the legacy terminal-alias retry/reopen subgap. It does not prove V2 retry/interruption parity across the other command transitions, full cross-surface lifecycle acceptance, Group 8 completion, or Group 2/Batch 2/Phase 4B completion. PR #148 remains draft/unmerged; PRs #139 and #141 remain protected and untouched.


## Expanded evidence — V2 durable needs-attention retry/reopen parity (five core commands)

- PWA/Dexie: `tests/driver-workflow-v2-retry-parity.test.ts::reopens and retries each core V2 lifecycle command without partial commits` verifies a durable `needs_attention` intent survives IndexedDB close/reopen and is retried through `DriverWorkflowService.retry`. It checks no pre-retry event/outbox partial write and then checks the recorded intent, next revision, event and undelivered outbox row.
- Android/Room: `DriverWorkflowV2RetryParityTest.coreV2CommandsPersistNeedsAttentionAcrossRoomReopenAndRetryWithPwaParity` uses a file-backed Room database, verifies the stored reason/status after reopen, reactivates and completes, then checks matching state/revision/event/outbox outcomes.
- Covered V2 command sequence: `shift_start`, `trip_create`, `start_ride`, `end_ride`, `shift_end`; both runtimes finish idle at revision 5 with five events and five undelivered outbox rows.
- The Android assertion was corrected to read the actual Room outbox envelope (fields are top-level, not nested under `data`). This was a test-fixture/assertion correction only; production code and safeguards were unchanged.
- Exact code head `63c510a7d4bad2a91b9362460802f6ee8454b4d2` passed all six required gates in [run #49128788609](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49128788609).

This evidence is limited to the five named V2 commands. V2 `cancel_ride` and `shift_rotate` retry/reopen are not covered by this slice. It does not establish retry/interruption parity for every command or broader Group 8 acceptance. Group 2, Batch 2 and Phase 4B remain open; PR #148 remains open/draft/unmerged and protected PRs #139 and #141 remain open/draft/unmerged and untouched. No merge or closure is implied.


## Expanded evidence — V2 durable needs-attention retry/reopen parity (seven command types)

- PWA/Dexie: `tests/driver-workflow-v2-retry-parity.test.ts` exercises the five core V2 lifecycle commands plus `cancel_ride` and `shift_rotate`. It persists each intent as `needs_attention`, closes/reopens IndexedDB, retries through `DriverWorkflowService.retry`, and checks the resulting committed state/revision/event/outbox and scenario-specific effects.
- Android/Room: `DriverWorkflowV2RetryParityTest` performs corresponding file-backed Room recovery/retry sequences and verifies durable status/reason after reopen, final state/revision, committed event and undelivered outbox.
- Covered command types: `shift_start`, `trip_create`, `start_ride`, `end_ride`, `shift_end`, `cancel_ride`, and `shift_rotate`. The cancellation-fee obligation survives the cancellation retry; shift rotation verifies daily-distance projection and selected-driver lock transfer.
- The initial Android run found a missing `cancel_ride` expected-state mapping in the test helper. Adding the expected `shift_active` result corrected the fixture; production behavior and test safeguards were unchanged.
- Exact code head `dc73000b40a05ed2f66d8ddf820b9765847a74e7` passed all six required gates in [workflow run #49139142822](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49139142822).

This evidence covers the seven named command types and does not establish retry/interruption parity for every command or every transition combination. Broader Group 8 lifecycle acceptance remains open. Group 2, Batch 2 and Phase 4B remain open; PR #148 remains open/draft/unmerged and protected PRs #139 and #141 remain open/draft/unmerged and untouched. No merge or closure is implied.

## Group 8 — V2 retry failure classification survives reopen (2026-12-14)

The V2 retry parity evidence now includes a failed second attempt, not only recovery from an initial `needs_attention` state. PWA/Dexie forces the real retry GPS-capture callback to fail with `gps_permission_denied`, verifies no partial event/outbox commit, closes/reopens IndexedDB, confirms the intent remains `needs_attention` with the same reason, and then retries successfully. The corresponding Room test verifies the persisted status/reason transition and close/reopen durability through the Room store before a successful completion; it does not claim to invoke the PWA GPS service. The seven covered command types are `shift_start`, `trip_create`, `start_ride`, `end_ride`, `shift_end`, `cancel_ride`, and `shift_rotate`. Cancellation obligation and shift-rotation projection/driver-lock assertions remain in place.

Exact code head `63fedc8730aac410c6114745dacc7edf2bfa167a` passed all six required CI gates in [run #49149591130](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49149591130). This is a bounded Group 8 subgap result, not Group 8 or Group 2 closure. Broader retry/interruption parity, all-transition coverage and the remaining Phase 4B acceptance requirements remain open.



## Group 8 — PWA V2 startup-resume parity after IndexedDB restart (2026-12-14)

`tests/driver-workflow-v2-retry-parity.test.ts` now queues each of the five core V2 commands (`shift_start`, `trip_create`, `start_ride`, `end_ride`, `shift_end`) as a pending-location intent, closes/reopens IndexedDB, creates a fresh `DriverWorkflowService`, and invokes `resumePendingBackground`. Each recovered intent must become `recorded` with exactly one next-revision event and one matching undelivered outbox entry. The test verifies no event/outbox partial write before recovery and finishes with idle state, revision 5, five events and five outbox entries.

This is PWA startup/service-instance recovery evidence only. It is not Android OS process-restart/reboot proof, and does not imply broader native overlay or all-command interruption parity. Exact code head `fea7932aa6e86761fa71cc65b132a19a1cb4fa51` passed all six required gates in [workflow run #49154672933](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49154672933). Group 8, Group 2, Batch 2 and Phase 4B remain open; PR #148 remains open/draft/unmerged and protected PRs #139 and #141 remain open/draft/unmerged and untouched.


## Group 8 — native overlay expired shift-command startup recovery (2026-12-14)

The Android native overlay service-restart instrumentation now covers expired GPS recovery for `shift_end` and `shift_rotate`:
- `DriverOverlayServiceRecoveryPresentationTest.overlayStartupRecoveryRetainsExpiredShiftEndIntentWithoutPartialWrites`
- `DriverOverlayServiceRecoveryPresentationTest.overlayStartupRecoveryRetainsExpiredShiftRotateIntentWithoutPartialWrites`

Each case seeds a real active shift and matching selected-driver lock, queues an expired native-overlay command, restarts the overlay service, and checks that the original command is retained as `needs_attention` with `gps_recovery_window_expired`. It also checks that workflow state/revision, events, outbox, daily business-kilometre projection, and selected-driver lock are unchanged. No production behavior changed in this slice.

This is actual Android overlay service-restart coverage, not an Android OS reboot/process-death test. It is limited to the two named expired shift-command paths; it does not establish native startup recovery for every command or interruption combination.

Exact code head `1038221b7c1743747dc2b4f9bc363a27a8a8ec0a` passed all six required gates in [workflow run #49221908399](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49221908399): Architecture, Web/rendered PWA, Android/Room instrumentation, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression. The Android job completed the required Room/workflow/backup reliability gate and published its populated semantic backup artifact; the cross-platform restore job downloaded and successfully tested that artifact.

This is code-head CI evidence only. The acceptance documentation is being updated in the next commit, which requires a fresh six-gate run on the resulting documentation-inclusive exact head. Group 8, Group 2, Batch 2 and Phase 4B remain open. PR #148 remains draft/unmerged; protected PRs #139 and #141 remain untouched.


## Group 8 — native overlay expired ride-command startup recovery (2026-12-14)

- Android instrumentation adds `DriverOverlayServiceRideRecoveryPresentationTest.overlayStartupRecoveryRetainsExpiredStartRideIntentWithoutPartialWrites`, `overlayStartupRecoveryRetainsExpiredEndRideIntentWithoutPartialWrites`, and `overlayStartupRecoveryRetainsExpiredCancelRideIntentWithoutPartialWrites` in `android/app/src/androidTest/java/in/samtravels/app/DriverOverlayServiceRideRecoveryPresentationTest.kt`.
- Each scenario seeds the corresponding active-ride state, queues a native-overlay command with an expired GPS recovery window, restarts the actual overlay service, and verifies the original command remains `needs_attention` with `gps_recovery_window_expired`.
- Assertions verify that workflow snapshot/revision, committed event history, outbox contents, and completed-trip financial-obligation records are unchanged. The test does not separately assert every possible cancellation-fee or other side-record namespace.
- The Android CI job's remaining instrumentation suite includes these new tests; the Android gate completed successfully. The job also completed the populated Room lifecycle fixture and published the Android-produced semantic backup used by the cross-platform restore gate.
- This is native overlay service-restart coverage for the three named expired ride-command paths. It is not Android OS reboot/process-death coverage, does not cover native `shift_start`, and does not establish all-command or all-interruption recovery parity.
- Exact code head `fa68950b80d47bac1b848144e81bb7103ba6e991` passed all six required CI gates in [workflow run #49229069344](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49229069344): Architecture, Web/rendered PWA, Android/Room instrumentation, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.

This closes only the tested expired native-overlay startup-recovery subgap for `start_ride`, `end_ride`, and `cancel_ride`. Together with the separately recorded expired `shift_end` and `shift_rotate` service-restart cases, this does not prove native `shift_start`, Android OS reboot/process-death coverage for these commands, all interruption combinations, or full Group 8 acceptance. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains draft/unmerged; protected PRs #139 and #141 remain untouched. No merge or closure is implied.


## Group 8 — native overlay expired trip-create recovery after Android OS reboot (2026-12-14)

- Production path under test: file-backed Room database `sam-travels.db` plus the actual `DriverOverlayService` foreground service.
- Test pair: `DriverOverlayProcessRestartTest.preparePendingNativeOverlayCommandForOsReboot` and `DriverOverlayProcessRestartTest.nativeOverlayServiceRecoversExpiredIntentAfterOsReboot`.
- The CI Android 14 emulator seeds an active shift and expired native-overlay `trip_create` intent, captures boot count/process ID/workflow snapshot/events/outbox/financial obligations, force-stops both app packages, performs a full OS reboot, and starts recovery from a new instrumentation process.
- The post-reboot test verifies durable Room survival, incremented boot count and changed process ID, unchanged workflow/event data before service start, actual foregrounded host activity and actual overlay service startup, then `needs_attention` / `gps_recovery_window_expired` for the original command. It verifies no service-caused workflow snapshot/revision, event, outbox or financial-obligation writes. The host app's independent outbox replay is allowed to settle before the service-specific outbox baseline is captured.
- Both reboot instrumentation phases reported `OK (1 test)` in Android job `151500309462` of [run #49244483649](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49244483649). The remaining Android instrumentation suite completed 264/264 tests with zero skipped and zero failed. All six required gates passed on exact code head `09d2e01207aeefaea7b34bfcf765774a42cf33ad`.
- Limitation: service startup is explicitly invoked by the test after reboot; this is not automatic boot receiver evidence. Only expired `trip_create` is covered across the OS reboot boundary. Emulator evidence does not replace physical-device/OEM acceptance.

This is a bounded Group 8/Group 4 lifecycle subgap result, not Group 8, Group 4, Group 2, Batch 2 or Phase 4B closure. Native reboot coverage for other commands, automatic boot startup, all interruption combinations and staged physical-device/OEM acceptance remain open. PR #148 remains open/draft/unmerged; protected PRs #139 and #141 remain open/draft/unmerged and untouched. No merge or closure is implied.
