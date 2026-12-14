# Phase 4B — Consolidated Gap Register

**Latest Batch 2 implementation checkpoint:** PR #120 branch `feature/phase4b-batch2-durability-parity`, stacked on Batch 3 closeout head `7f23642d40ff7cfd1a4d21f264e00e314305a2f5` from PR #119, was merged on 2026-12-07. The merge is a repository-history fact, not proof that every assigned Batch 2 gap is closed.  
**Batch 2 plan:** [Phase 4B Batch 2 Execution Plan](PHASE_4B_BATCH_2_EXECUTION_PLAN.md).  
**Prior Batch 3 evidence:** inventory reconciliation `6fade10be9afbbec65331aa04f225d6f07e7f99b`; browser upgrade abort/retry test `3c8b9b21089d6bbbecff13f2a1d374e5ebabd276` (assertion hardening `947f756d2b460f6cce39b6518ba971dd2946d746`).  
**Status:** Batch 3 is closed. Batch 2 is active; Group 1 is closed as an audit-only item, while Groups 2–8 remain open/partial pending their distinct production-path acceptance evidence. Latest completed exact-head verification: PR #148 head `3c77ea045dfb3c4aee36d2ff9bff18d21ea411c5` passed all six required CI gates in [run #49121555135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49121555135). This head includes the PWA/Room legacy terminal-command retry-after-reopen regression described in the Group 8 addendum below. The tracking documents are now being reconciled; their resulting head requires its own exact-head six-gate rerun. Batch 4 remains untouched. Phase 4B remains open.
**Authority:** [Conformance Matrix](PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md), [Execution Plan and Scope Guardrails](PHASE_4B_EXECUTION_AND_SCOPE_GUARDRAILS.md), and normative owner contracts.

This register consolidates the currently documented gaps. It is deliberately conservative: an item is not marked closed merely because a related test exists or the latest CI checkpoint is green. Each item must be rechecked against production source and updated with commit/test evidence as it is completed.

## Gap register

| Group | Existing owner / evidence baseline | Remaining gap to close | Batch / disposition |
|---|---|---|---|
| 1. Authoritative store and boundary | `docs/LOCAL_PERSISTENCE_CONTRACT.md`; `apps/web/src/native-store.ts`, `apps/web/src/main.tsx`; `packages/storage-browser/src/database.ts`, `index.ts`, `driver-workflow.ts`, `feature-extension-upgrade-transaction.ts`, `backup-snapshot.ts`; Android `LocalDatabase.kt`, `RoomStorePlugin.kt`, `DriverWorkflowPlugin.kt`, `DriverOverlayService.kt`, `DriverOverlayRuntimeFactories.kt`, `BackupPlugin.kt`, `DailyDropboxBackupWorker.kt`, and the complete 15-file Room gateway allowlist in `KotlinArchitectureBoundaryTest.kt`; `scripts/check-architecture.mjs`; `tests/transaction-recovery-guarantees.test.ts` | Complete production entry-point map: one browser Dexie repository in browser-only mode; one Android `RoomRecordRepository` through the sole `RoomStore` JS bridge; the WebView composition root shares one repository instance across feature services; native overlay, backup plugin and background worker use the same `sam-travels.db`. All direct Room DAO/SQLite call sites are confined to the explicit 15-file owner allowlist; no competing business store or out-of-boundary DAO bypass was found. | Batch 1 audit — **Group 1 audit complete**; no in-scope bypass found; no product code change required |
| 2. Atomic durability | Browser owners inventoried: `DexieRecordRepository.compareAndSetMany` (multi-row revision-guarded batch), `DexieFeatureExtensionUpgradeTransaction.run` (migration writes + installed-extension publication), `DexieDriverWorkflowRepository.queueIntent`/`completeIntent` (workflow state/event/intent/outbox and Work side records), browser backup snapshot/restore transactions, and Dexie schema upgrades. Room owners inventoried: `RoomStorePlugin` CAS/batch, `DriverWorkflowStore.queue`/`complete`, feature-record operation receipts, workflow side-records, completed-ride/cancellation-fee financial submissions, shared backup/restore, and Room migrations. Single-row transactional updates and best-effort diagnostic/per-row reconciliation writes are classified separately. | **Browser and Room transaction-owner inventories are recorded; named rollback/reopen/retry evidence is expanded across feature batches/receipts, workflow side-records, financial submissions, shift rotation, backup/restore, schema upgrades, and Timeline reconciliation.** PR #148 head `4437ab88020497a128bac999dcc13ca2ac89236b` passed exact-head Android instrumentation and all six required CI gates in [run #49090064656](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49090064656). Owner-performed live Android Dropbox acceptance proves account connection, encrypted upload, remote history discovery, same-device restore, record inspection and checkpoint clearance. Standalone download and cross-device recovery remain unproven. Group 2 remains open pending the complete owning acceptance review and cross-group requirements. |
| 3. Idempotency, stale revisions and concurrency | Browser and Room queue races, simultaneous duplicate completion, durable conflict evidence; `tests/work-event-consumer-receipt.test.ts` covers lost producer acknowledgement, payload identity conflict, downstream-effect failure/retry, simultaneous duplicate receiver delivery, and expired processing-lease recovery; `tests/work-shift-rotate-logbook-integration.test.ts` exercises production Dexie outbox replay, including simultaneous replay serialization before Maintenance and Log Book effects. | The known receiver concurrency and abandoned-claim recovery cases now have direct unit and production-coordinator regression coverage. Batch 2 remains partial pending final-head CI and the wider Groups 1–8 audit; do not infer full group closure from these tests alone. | Batch 2 — implementation evidence expanded; all six gates passed on exact checkpoint head `a2476c03bcbcc46cecc87dbab9217a623dcc6eef` in run #8687; Group 3 remains partial pending wider Groups 1–8 acceptance. |
| 4. Startup, resume and interruption | Browser recovery lifecycle; Android process restart and overlay recovery; native backup startup recovery | Complete production-path inventory for startup/resume/process interruption/reboot and verify each persisted pending operation recovers safely. Keep physical OS/OEM process-kill behavior separate from emulator/CI evidence. | Batch 2 software evidence; physical-device/OEM remains manual |
| 5. Event-scoped GPS | Browser event location provider; native GPS bridge; workflow and fuel location policy tests | Prove every location-required event obtains its own event-scoped fix and does not reuse a stale fix from another event. Cover permission denied, unavailable, timeout and retry semantics. Physical permission/OS behavior remains manual confirmation. | Batch 2 — software gap plus manual limitation |
| 6. UTC time and 04:00 operational date | packages/domain/src/work-driver-context.ts::operationalDateAt; DriverWorkflowStore.operationalDateAt; shared contracts/operational-truth-v1.json date fixtures; PWA and Room parity tests | Shared boundary fixtures now cover 1 ms before/at/after 04:00, UTC-to-IST date rollover, year rollover and equivalent offset timestamps. Still prove clock-change behaviour, app downtime/resume and exactly one logical rotation through the full production path. | Batch 2 — evidence expanded; software gap remains open |
| 7. Offline-first and network gateway | docs/NETWORK_ACCESS_CONTRACT.md; services/geocoder/src/index.ts; packages/features/timeline/application/timeline-reverse-geocoding.ts; packages/features/timeline/application/timeline-enrichment-queue.ts; android/app/src/main/java/in/samtravels/app/TimelineEnrichmentWorker.kt; proxy/PWA/Room failure-classification tests | Proxy now distinguishes provider authentication/configuration and rejected requests from transient provider/transport failures. PWA and Room persist terminal `failed` state without automatic retry for permanent failures; transient failures retain bounded exponential retry. Full app-initiated network-call inventory and broader retry/replay ordering remain open. | Batch 2 — implementation evidence expanded; PWA/Room due-batch ordering parity is implemented and passed exact-head six-gate CI on `f7b7502` in [run #49094751146](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49094751146); broader retry/replay ordering and offline/resume acceptance remain open |
| 8. PWA/native overlay parity | Shared tests/fixtures/driver-workflow-parity-v1.json commandTransitionCases; PWA tests/driver-workflow-parity.test.ts; Room DriverWorkflowParityInterruptionTest; DriverWorkflowCrossSurfaceEventParityTest; DriverWorkflowV2Test | Shared PWA/Room transition map now covers all 10 declared event types; production commit/revision parity remains evidenced for v2 shift/trip flows, interruption recovery and one live PWA-to-overlay/overlay-to-PWA sequence. Committed outcome and stale-revision parity are evidenced across all ten fixture commands; durable needs-attention retry after database reopen is now covered for the two legacy terminal aliases (`trip_end` and `ride_cancel`) following `trip_start`. Retry/interruption parity for the remaining V2 command paths and broader Group 8 acceptance remain open. | Batch 2 — parity evidence expanded; group remains open |
| 9. Feature registration and compatibility | `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json`; `tests/canonical-backup-participant-inventory.test.ts`; `NativeBackupCoverageTest.discoversFeatureTables`; `NativeBackupManifestCompatibilityTest.canonicalInterchangeManifestFailsClosedForOmittedFeatureRows` | Inventory maps all 11 persistent features to schema/migration, record validators, backup participant/snapshot version and restore validator; registry cross-check asserts exact equality. Browser schema declarations and Room migrations/snapshots are also source-checked. Implementation evidence is complete; final six-gate run validates this exact head. | Batch 3 — implementation evidence complete; all six required gates passed on exact checkpoint head `a2476c03bcbcc46cecc87dbab9217a623dcc6eef` in run #8687. This is checkpoint validation, not Phase 4B final freeze. |
| 10. Backup participant discovery and safe restore | Owner-specific browser/native participant and semantic restore tests for all 11 canonical owners, checked in `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json`; shared browser and Room production rollback tests listed in that inventory | All 11 owners have exact named semantic/round-trip evidence. Browser and Room restore replace owner data through a single shared database transaction; injected browser interrupted-write/rollback tests and Room injected replacement/production coordinator rollback tests exercise that common production transaction boundary. Owner-specific tests separately prove each adapter's serialization, restore and relationship semantics. No independent transaction is claimed for each adapter; the common transaction is the atomicity owner. Live same-device Android Dropbox restore is owner-demonstrated; standalone download and cross-device recovery remain open. | Batch 3 — implementation evidence complete; exact-head CI verified on PR #148 checkpoint `4437ab8`; full Dropbox acceptance remains open |
| 11. Diagnostics privacy and non-interference | Browser diagnostics retention/redaction/failure isolation; Android SharedPreferences failure-isolation test | Trace every diagnostics entry point end to end. Prove bounded retention, redaction of tokens/coordinates/payloads, non-blocking writes and failure isolation consistently across all producers and readers. | Batch 4 — software gap |
| 12. TS/Kotlin architecture enforcement | TS architecture checker and Kotlin PSI positive/negative fixtures; latest architecture CI passed | Re-audit that enforcement covers the actual prohibited imports/declarations and all owning adapters. Preserve negative fixtures and run architecture gate on every final candidate head. | Batch 4 — checkpoint passed; ongoing regression gate |
| 13. Migration and backup compatibility | `tests/storage-migrations.test.ts`; `LocalDatabaseMigrationTest.kt`; checked-in ownership inventory and registry cross-check | Room v1→v2 and v2→v3 both inject migration failure, verify rollback, then retry through production migrations. Browser now injects an upgrade callback failure during v4→v6, verifies IndexedDB remains at v4 with original records and vault data intact, then retries through the production Dexie schema and verifies v6. Existing v1/v2/v3/v4→v6 preservation and future-version rejection remain covered. | Batch 3 — implementation evidence complete; six-gate CI verified on PR #148 checkpoint `4437ab8` |
| 14. Full required regression | Six required jobs all passed on exact checkpoint head in run #47717865696 | Keep this group open until all Phase 4B implementation is frozen and all six gates pass on the eventual final SHA. Any later commit invalidates the final-head claim and requires a new full run. | Final freeze — release gate, not a new feature |
| 15. Native overlay ergonomics and parity | Emulator presentation, recovery and gesture tests | Verify supported overlay states and form actions in CI/emulator; separately record physical-device/OEM touch targets, safe areas, IME and OS behavior. Do not represent emulator coverage as device acceptance. | Batch 4 software evidence; physical-device/OEM remains manual |
| 16. Form schema, lifecycle and cross-runtime conformance | 19 canonical form definitions; browser persistent draft/reopen/save-submit tests; native Admin form acceptance for a subset | Produce a per-form 19-ID map covering native overlay availability, draft persistence/reopen, save/submit action, authoritative Room owner and browser/native parity. Include the loan settlement path. Shared lifecycle tests may be reused, but every form requires explicit evidence. | Batch 4 — software gap |

## Batch 3 — participant restore evidence map

**Batch 3 disposition:** implementation work for Groups 9, 10 and 13 is complete. All six required gates passed on exact checkpoint head `a2476c03bcbcc46cecc87dbab9217a623dcc6eef` in run #8687. This validates that checkpoint only; it does not close Phase 4B, Groups 2–8, Batch 4, Phase 5, or authorize a PR merge.

The following is the current test-to-owner map. Feature-level validation proves each adapter's record and relationship rules; the shared restore-coordinator tests prove prevalidation, replacement, interruption recovery and rollback. This is an evidence map, not a claim that every owner has an independent failure-injection test.

| Canonical owner | Browser semantic validation | Room/native validation | Shared restore / rollback evidence |
|---|---|---|---|
| `platform-records` | `tests/backup-snapshot.test.ts`, `tests/backup-restore-failure-recovery.test.ts` | `NativeBackupCoverageTest.featureTableBackupRoundTrip` | Browser restore failure recovery; `NativeBackupRestoreCoordinatorTest.productionRestoreReopenRecoveryAndReexportPreservePreRestoreGraph` and `injectedPostReplacementFailureUsesProductionRollbackAndPreservesBaseline` |
| `work-driver-state` | `tests/semantic-backup-lifecycle-fixture-validator-parity.test.ts`, `tests/stage5-work-outbox-encrypted-restore.test.ts` | `NativeBackupWorkRestoreReplayTest`, `SharedSemanticBackupValidatorParityTest` | Same shared browser and Room recovery paths; pending outbox replay is covered by the cross-runtime semantic fixture |
| `logbook-events` | `tests/semantic-backup-lifecycle-fixture-validator-parity.test.ts` | `NativeBackupCoverageTest.featureTableBackupRoundTrip`, `SharedSemanticBackupValidatorParityTest` | Shared browser and Room recovery paths; event/receipt replay is checked by the semantic fixture |
| `business-settings-records` | `tests/business-settings-backup.test.ts` | `NativeBusinessSettingsBackupTest` | Shared browser and Room restore/rollback paths |
| `vehicle-records` | `tests/vehicle-backup.test.ts` | `NativeVehicleBackupTest` | Shared restore paths plus dangling vehicle-reference rejection |
| `driver-records` | `tests/driver-records-backup.test.ts` | `NativeDriverRecordsBackupTest` | Shared restore paths plus assignment relationship rejection |
| `compliance-records` | `tests/compliance-backup.test.ts` | `NativeComplianceBackupTest` | Shared restore paths plus dangling vehicle and predecessor/reference rejection |
| `maintenance-records` | `tests/maintenance-backup.test.ts` | `NativeMaintenanceBackupTest`, `NativeMaintenanceBackupRoomTest` | Shared restore paths plus dangling vehicle-reference rejection |
| `finance-records` | `tests/finance-backup.test.ts` | `NativeFinancePaymentBackupTest`, `NativeBackupManifestCompatibilityTest.canonicalFinanceInterchangeRoundTripsToPreciseRoomOwners` | Shared restore paths; canonical Finance owner is normalized back into Room loan/payment/prepayment owners |
| `business-expenses-records` | `tests/business-expenses-backup.test.ts` | `NativeBusinessExpensesBackupTest`, `NativeBusinessExpensesRoomBackupTest` | Shared restore paths plus dangling vehicle/driver/trip-financial reference checks |
| `performance-records` | `tests/performance-backup.test.ts` | `NativePerformanceBackupTest` | Shared restore paths |

### Remaining Batch 3 proof

- The checked-in `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json` now records both TypeScript and Kotlin record-envelope owners, backup snapshot schema, browser/Room database versions, Room migration chain/schema snapshots, and all 11 feature → record-schema owner/validator → feature migration → backup participant/snapshot → restore-validator mappings. `tests/canonical-backup-participant-inventory.test.ts` compares it against `registerFeatures`/`registerBackupParticipants` and source owners; this cross-check passed within the six-gate run #8687 on exact head `a2476c03bcbcc46cecc87dbab9217a623dcc6eef`.
- Browser Dexie upgrade coverage explicitly exercises declared source schemas v1, v2, v3 and v4 to current v6, plus future-version fail-closed behavior. Those version declarations contain schema/index definitions but no application data-transform callbacks. There is no injected browser upgrade-abort/retry proof yet; do not silently treat ordinary upgrade/reopen coverage as failure/retry evidence.
- Room now has failure/rollback/retry proofs for both migration edges: `LocalDatabaseMigrationTest.failedMigrationRollsBackWithoutDeletingVersionOneRecords` (v1→v2 failure, then production-chain retry) and `LocalDatabaseMigrationTest.failedVersionTwoToThreeMigrationRollsBackAndRetriesWithoutDuplicatingLogBookEvents` (v2→v3 failure after table creation/copy/delete, raw-file rollback verification, then production retry with one migrated event).
- Browser checkpoint rollback and interrupted table-write recovery, plus Room production restore/reopen/re-export and injected replacement rollback, prove the shared restore transaction. They do not independently inject rollback failures into all 11 participant adapters. Keep owner-specific relationship/side-record coverage gaps visible in the map above.
- Do not close groups 9, 10 or 13 until the checked-in inventory cross-check passes on the final head, remaining per-owner restore evidence is reconciled, and the browser upgrade retry boundary is either tested or explicitly resolved as an accepted platform-atomic schema-only constraint.

## Batch sequencing and stop rules

1. **Batch 1 — Audit:** groups 1–16 are mapped above. Before changing code for a group, inspect the current production source and relevant tests at the then-current head. Record concrete paths and exact acceptance evidence; split any item that proves to contain independent owners.
2. **Batch 2 — Durability and parity:** prioritize shared production owners and common transaction/replay/lifecycle roots across groups 1–8. Do not expand into unrelated workflow or business features.
3. **Batch 3 — Migration and backup:** deliver the generated registration → schema/migration → participant → validator inventory, then close compatibility and restore/rollback evidence for groups 9, 10 and 13.
4. **Batch 4 — Diagnostics, architecture and forms:** close groups 11, 12, 15 and 16 with explicit software/manual evidence separation.
5. **Final freeze:** close group 14 only after all implementation commits are complete and the six required CI jobs pass on the exact frozen final head.

## Evidence update format

For each gap closure, update this register and the corresponding matrix row with:
- exact production owner and source path(s);
- test name(s), including negative/failure-injection/concurrency cases where applicable;
- resulting commit SHA;
- CI run URL and exact tested head SHA;
- outcome and any remaining manual acceptance limitation.

A passing test on an earlier head remains historical evidence; it must not be presented as evidence that a later untested change passed. Do not mark a group closed while any software gap in that group's acceptance statement remains unresolved.

## Explicit non-goals

Fuel historical backfill remains deferred. No new business features, expense categories, predictive calculations, fleet/multi-driver workflows, parallel persistence frameworks, wholesale rewrites, broad UI redesigns or unrelated Admin restructuring are authorized by this register. If a true blocker requires scope expansion, follow the stop and approval process in the execution guardrails before implementing it.



### Owner-by-owner restore evidence reconciliation (candidate `a634069f`)

See `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json` → `restoreRollbackEvidence.owners` for the complete 11-owner mapping. It distinguishes owner-specific semantic/round-trip tests from shared transaction rollback tests. The inventory's `evidenceHead` is the candidate source reference; this documentation commit and the final CI run must supersede it with the resulting final head. No per-owner rollback failure injection is claimed. Group 10 remains open/partial until that narrower evidence gap is explicitly accepted or independently tested for each owner.


## Exact-head Batch 2 CI checkpoint — run #47741722378

- PR: #120 (`feature/phase4b-batch2-durability-parity`), merged on 2026-12-07. This checkpoint's earlier draft status is historical.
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


## Post-merge Batch 2 final-head CI — run #47749925462

- PR #120 final head: `a5b2880700e985f0e58b94daa400f11e86136cd7`; PR #120 was merged on 2026-12-07.
- [Workflow run #47749925462](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47749925462) completed successfully on that exact head. All six required jobs passed: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore and Integrated regression gate.
- This exact-head CI pass is recorded as verification evidence, not as automatic closure of Groups 1–8. The open gaps in this register remain open until their production-path and acceptance evidence is reviewed and explicitly reconciled here.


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


## Operational-date cross-runtime boundary fixtures — implementation evidence (CI pending)

- The shared operational-truth fixture now defines explicit operationalDateCases consumed by both runtimes.
- PWA coverage: tests/operational-truth-contract.test.ts calls operationalDateAt from packages/domain/src/work-driver-context.ts.
- Room coverage: OperationalTruthContractParityTest.operationalDateMatchesShared0400AsiaKolkataFixtures calls DriverWorkflowStore.operationalDateAt.
- Cases include one millisecond before, exactly at, and one millisecond after 04:00 Asia/Kolkata; UTC/IST calendar-date rollover; year rollover; and an equivalent ISO timestamp with an explicit +05:30 offset. Android consumes the repository contract fixture through the existing Gradle contracts asset source set.
- Fixture commit: a8bbc383c8c36d3f49376a96868bf582a1a6f093; PWA test commit: eeb68d42ff831e5c12bc942c0e2006115dc2729c; Room parity test commit: 25bfd0c107ebd2d169349458505e60d41d3addd6.
- This proves deterministic date classification for the shared instants; it does not prove wall-clock-change handling or automatic shift rotation after downtime. Rotation still requires the contract's confirmed odometer evidence, and the service startup-resume path does not autonomously create that event. Keep Group 6 open pending end-to-end downtime/clock-change/rotation evidence and exact-head six-gate CI.


## Reverse-geocoding failure classification — implementation evidence (CI pending)

- The Cloudflare Geoapify proxy now maps upstream authentication/authorization failures to the sanitized `provider_configuration` category; provider outages/rate limits remain transient; rejected requests are separately categorized. Raw upstream bodies and credentials are not returned.
- The PWA adapter translates proxy categories into typed failure classes. The durable IndexedDB queue records `authentication_or_configuration` or `provider_rejected_request` as terminal `failed` rows without a retry deadline; network/transport and provider-availability failures remain `retry_wait` with the existing bounded exponential backoff.
- Android WorkManager applies the same category mapping. Terminal `failed` rows are excluded from due-work selection and do not schedule another worker; transient failures continue to use the existing persisted backoff and CONNECTED constraint.
- Regression coverage: `services/geocoder/index.test.ts` (proxy configuration classification and secret redaction); `tests/timeline-reverse-geocoding.test.ts` (PWA adapter classifications); `tests/timeline-enrichment-failure-classification.test.ts` (durable terminal state and no repeat request); `TimelineEnrichmentStoreTest.nativeProxyFailureClassificationMatchesRetryContract` and `permanentGeocodingFailureIsNotEligibleForAutomaticRetry` (Room/native policy).
- Implementation commits: `df1b5845afcab837d624cc8d03a27e1835b6856d`, `9fc5cefd473e652d39590a4a2f56a8f3665fcb9b`, `1d652876ca2ea8e98b13c3f85b7aa602b4e1ab96`, `995849f96d2b1d2ef742e7855321d83500aa18cc`, `0b1ed7d79c0caac48b995051998e934c18f16f2a`, `7289813b2713a1c8c85f375cca9c1746b266f2ed`, `690e903d0028b96d19f3114bfa0dfe97cc5ae5f4`, `51364e88159bb0dd6471f4a7e7409aa81b903415`, `33a07ae7b2935b93308bf8c43e32189ef416f51d`, and `14894160a755afaabb81e479db94a0f38d6a33c0`.
- This closes only the identified failure-classification defect, not the full Group 7 network audit. Verify no other feature bypasses its approved security boundary, and validate all changes with the six required gates on the exact final PR head.


## PWA/native supported-command parity map — implementation evidence (CI pending)

The shared `tests/fixtures/driver-workflow-parity-v1.json::commandTransitionCases` fixture now enumerates all 10 event types accepted by `DRIVER_EVENT_TYPES` and the expected state transition for each. Both `tests/driver-workflow-parity.test.ts` (`transitionTarget`) and Android `DriverWorkflowParityInterruptionTest.everySupportedCommandTransitionMatchesSharedPwaFixture` (`DriverTransitionPolicy.target`) consume the same rows.

| Command | Workflow contract | Expected state transition | Existing production commit evidence |
|---|---|---|---|
| `shift_start` | v2 | `idle` → `shift_active` | PWA/Room interruption scenario; `DriverWorkflowV2Test` |
| `shift_end` | v2 | `shift_active` → `idle` | PWA/Room interruption scenario; `DriverWorkflowV2Test` |
| `shift_rotate` | v2 | `shift_active` → `shift_active` | `work-shift-rotate-logbook-integration.test.ts`; `DriverWorkflowV2Test` rotation/defer tests |
| `trip_start` | legacy v1 | `shift_active` → `trip_active` | PWA legacy workflow tests; Android store validation exists; dedicated Android legacy commit parity remains open |
| `trip_end` | legacy v1 | `trip_active` → `shift_active` | PWA legacy workflow tests; dedicated Android legacy commit parity remains open |
| `ride_cancel` | legacy v1 | `trip_active` → `shift_active` | Transition-policy fixture only; dedicated end-to-end commit parity remains open |
| `trip_create` | v2 | `shift_active` → `going_to_pickup` | PWA/Room interruption scenario; live cross-surface event parity test |
| `start_ride` | v2 | `going_to_pickup` → `trip_active` | PWA/Room interruption scenario; live cross-surface event parity test |
| `end_ride` | v2 | `trip_active` → `shift_active` | PWA/Room interruption scenario; `DriverWorkflowV2Test` |
| `cancel_ride` | v2 | `going_to_pickup` → `shift_active` | `DriverWorkflowV2Test` cancellation and obligation tests |

- The shared interruption fixture compares state sequence, final revision, event count, outbox count and pending-to-recorded intent recovery after database reopen in both PWA and Room.
- `DriverWorkflowCrossSurfaceEventParityTest.pwaCommittedTripCreationRefreshesOverlayAndOverlayRideStartRefreshesPwa` additionally exercises an actual PWA-originated trip-create and native-overlay ride-start against the same Room projection and checks the rendered state/revision.
- The map is now explicit, but it is not full commit parity for every row. In particular legacy `trip_end`/`ride_cancel` and all per-command negative/stale/interruption outcomes still need direct production commit comparisons. Keep Group 8 open.
- Fixture commit: `1ecc9595fe83df5f9442e755f93e53b50b70f88a`; PWA test commit: `9fdd2a696e97b4d1f9d5d9bacacfba5ffb6c640d`; Room test commit: `34ba427399e762e1c94a580f0593aba1d116a35a`.


## Operational-date clock-change and recovery evidence — candidate afdcc15c (six gates passed; documentation-head rerun required)

- Shared fixture: `tests/fixtures/operational-truth-v1.json::clockChangeCases` defines the before-boundary, forward wall-clock jump across 04:00, backward correction before the boundary, and forward crossing again.
- PWA: `tests/operational-truth-contract.test.ts` — `keeps the same 04:00 boundary identity across forward and backward wall-clock corrections`. It verifies the pending indicator and operational date follow the wall clock while the deterministic boundary identity remains stable.
- Room: `OperationalTruthContractParityTest.clockCorrectionsKeepOneDeterministicBoundaryWithoutAutoRotation` consumes the same fixture and asserts the same boundary identity/date behavior.
- PWA downtime/resume: `tests/operational-boundary-resume.test.ts` — `retains the old shift across downtime, then commits one confirmed rotation after reopen`.
- Room recovery: `OperationalBoundaryRotationRecoveryTest.confirmedRotationAfterDowntimeSurvivesRoomReopenAndRecordedReplayExactlyOnce` closes/reopens the persistent database, confirms the pending rotation, and verifies replay does not duplicate revision/event/outbox/daily projection.
- Existing complementary production-path evidence: `DriverWorkflowV2Test.defersFourAmRotationDuringActiveTripAndCommitsItOnceAfterTripCloses` and `DriverWorkflowParityInterruptionTest.operationalDayBoundarySurvivesRoomReopenAndUsesFourAmIndiaCutover`.
- Semantics are deliberately explicit: no automatic shift rotation occurs at startup or merely because the clock crosses 04:00; rotation requires confirmation with odometer evidence. A backward wall-clock correction moves the pending indicator back before the boundary, but does not change the deterministic boundary identity or mutate workflow state.
- Group 6's software clock/boundary and downtime-confirmation subgap is now covered by these named tests. Physical-device/OEM clock changes and live operational behavior remain manual acceptance; this does not close unrelated groups or all of Batch 2.

## Legacy-command and invalid-transition parity evidence — candidate afdcc15c (six gates passed; documentation-head rerun required)

- Shared fixture: `tests/fixtures/driver-workflow-parity-v1.json::legacyCommandCases` and `invalidTransitionCases`.
- PWA production repository: `tests/driver-workflow-legacy-parity.test.ts` — `commits both legacy terminal aliases with the same state and revision sequence as Room`; `rejects every shared invalid transition before writing intents or events`.
- Room production store: `DriverWorkflowLegacyParityTest.legacyTripStartEndAndRideCancelCommitSameStateAndRevisionSequencesAsPwa`; `invalidLegacyAndV2TransitionsAreRejectedWithoutPersistingIntentsOrEvents`.
- PWA production implementation: `packages/storage-browser/src/driver-workflow.ts`, `DexieDriverWorkflowRepository.queueIntent`, now validates `transitionTarget` before persistence, after more specific rotation, odometer and financial validations so established error precedence is preserved. Android `DriverWorkflowStore.queue` already enforced the equivalent pre-persistence transition guard.
- This closes the specifically identified legacy terminal-alias and shared invalid-transition parity subgap. Group 8 remains partial: this is not a claim that every valid command, stale/retry/interruption path, and every same-commit outcome has a complete cross-runtime revision matrix.

## Exact-head CI evidence for candidate afdcc15c

- Candidate code head: `afdcc15c5433f077e15b8fc679e9565bc66fe810`.
- [Workflow run #48934854135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48934854135) completed successfully on that candidate; all six required gates passed: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.
- This run validates the code candidate before the tracking-document update. The documentation commit creates a new head; all six gates must be rerun on that exact documentation-inclusive head. PR #139 remains draft/open/unmerged. Physical-device/OEM and live Dropbox checks remain manual.


## Documentation-inclusive exact-head closeout — 2026-12-12

- Frozen PR #139 head: `6a623daa23c7dbb202535ba76f303d3cc39f8005` on `feature/phase4b-batch2-recovery-parity`.
- [Workflow run #48936117207](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48936117207) completed successfully on that exact head. All six required gates passed: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression gate.
- This verifies the frozen documentation-inclusive head and the specifically recorded Group 6 clock-change/downtime-confirmation and Group 8 legacy-alias/invalid-transition subgaps. It does not close all Batch 2 Groups 1–8 or Phase 4B.
- PR #139 remains open, draft and unmerged. No merge or draft-status change is authorized. Physical-device/OEM and live Dropbox/owner-run restore remain manual acceptance items.


## Documentation-inclusive exact-head CI reconciliation — 2026-12-12

- PR #139 head tested: `748a74b062907a1a6d576c0f99724ab340df7ca1` on `feature/phase4b-batch2-recovery-parity`.
- [Workflow run #48938738563](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48938738563) completed successfully on that exact SHA. All six required jobs passed: Architecture, Web, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.
- The earlier #48936117207 record remains historical evidence for its own exact SHA; it is not substituted for this newer run.
- This confirms the recorded software evidence on the tested head; it does not close all Batch 2 Groups 1–8 or Phase 4B. Physical-device/OEM and live Dropbox/owner-run restore remain manual acceptance items.
- PR #139 was rechecked as open, draft, and unmerged. No merge or draft-status change is authorized.
- This documentation reconciliation is committed after the tested head. The resulting documentation-inclusive head must receive its own six-gate run before it can be described as final-head validated.


## Group 1 — authoritative store and boundary audit (2026-12-12; reconciled production source inventory)

**Audited production source head:** PR #139, `a01b755dd413b20f472d6bf77b0efd890553fe6d`; reconciled tracking head: `a2476c03bcbcc46cecc87dbab9217a623dcc6eef`. **Audit disposition:** Group 1 audit is complete for the inspected production source tree. The WebView repository selector and bootstrap composition root have been traced; every identified business-write path maps to the runtime's authoritative repository or named transaction gateway. The Kotlin PSI boundary regression rejects direct Room DAO/SQLite access outside the explicit gateway allowlist. No competing business store or out-of-boundary DAO bypass was found. Group 1 is closed as an audit-only item; this does not close Groups 2–8 or Phase 4B.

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

### Group 1 audit checklist — reconciled and closed

The following items are completed evidence, not outstanding checks:

1. **WebView composition and repository selection:** `apps/web/src/main.tsx::bootstrap` calls `createPlatformRepository()` once and passes that shared repository instance to application services. `apps/web/src/native-store.ts::createPlatformRepository` selects `RoomRecordRepository` when `Capacitor.isNativePlatform()` is true and dynamically loads `DexieRecordRepository` only in browser-only mode. `RoomRecordRepository` maps record operations to the `RoomStore` plugin and revision-guarded Room transactions; feature-upgrade batches are atomic. Generic hard deletion is restricted to transient form working copies.
2. **Android runtime ownership:** `RoomStorePlugin`, `BackupPlugin`, and `DailyDropboxBackupWorker` open `sam-travels.db`; `DriverWorkflowPlugin` and `DriverOverlayService` use `DriverOverlayDatabaseFactory`, also targeting `sam-travels.db` in production. `LocalDatabase` owns the Room schema/migrations. Workflow, outbox, conflict, cancellation-fee, financial-continuation, daily-kilometre, timeline-enrichment, backup/restore and recovery writes are assigned to their named gateways. Read/context helpers are not competing write stores.
3. **Browser runtime ownership:** `SamTravelsDatabase` is the single Dexie database in browser-only mode. `DexieRecordRepository`, `DexieDriverWorkflowRepository`, `DexieFeatureExtensionUpgradeTransaction` and `backup-snapshot.ts` own the respective record, workflow, upgrade and snapshot/restore transactions. Local diagnostics are non-authoritative telemetry.
4. **Enforcement and evidence:** `KotlinArchitectureBoundaryTest.productionRoomDaoCallsStayInsideApprovedGateways` parses production Kotlin and rejects direct DAO/raw-SQL operations outside the explicit 15-file allowlist, with negative fixtures. `scripts/check-architecture.mjs` enforces the browser-adapter and platform-neutral boundaries. `tests/transaction-recovery-guarantees.test.ts` proves Dexie rollback/reopen, duplicate-completion idempotency and competing-surface serialization.
5. **Conclusion:** multiple Room handles are connections to one Android database, not competing authorities. Browser IndexedDB is used only in browser-only mode. No competing business store or out-of-boundary DAO bypass was found in the audited production tree. Group 1 is closed as an audit-only item; this does not close Groups 2–8.

No product code was changed by this audit. PR #139 remains open/draft/unmerged. Physical-device/OEM and owner-run live Dropbox restore remain separate manual acceptance gates.

**Historical source-head CI:** [run #48940498016](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48940498016) passed all six gates on `a01b755dd413b20f472d6bf77b0efd890553fe6d`. **Current exact-head CI:** [run #8687](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48942581600) passed all six required gates on `a2476c03bcbcc46cecc87dbab9217a623dcc6eef`. The historical run remains evidence for its own SHA; run #8687 validates the source/test checkpoint `a2476c03...` only, before this tracking-document reconciliation. The documentation commits create a new head and require their own six-gate run; do not describe the documentation-inclusive head as validated until that run completes.


## Group 2 — Room feature-event and chain-head rollback evidence

- `RoomFeatureBatchAtomicRollbackTest.complianceOverlapReviewAndChainHeadRollbackTogetherAcrossReopen` injects a SQLite abort on the chain-head insert after the append-only Compliance overlap review event write. It verifies the transaction fails, closes and reopens the Room database, then proves neither the event nor chain head exists and both source Compliance records are unchanged.
- `RoomFeatureBatchAtomicRollbackTest.historicalCorrectionAndChainHeadRollbackTogetherAndPreserveTargetAcrossReopen` injects a SQLite abort on the correction chain-head insert after the append-only correction write. After close/reopen it proves neither correction nor chain head exists and the original maintenance target and vehicle prerequisite are unchanged.
- Both tests invoke the production `commitFeatureUpgradeBatch` Room transaction primitive used by the Room feature-record repository; the injected failure is at the second persisted write, not a mocked repository result.
- **Verification:** test implementation is committed; exact-head Android instrumentation and all six CI gates are pending. Do not treat the assertions as verified until that run completes on the final SHA.
- **Disposition:** this slice targets only the two named Room feature-event/chain-head failure windows. The separate feature-record operation-receipt Room batch is documented below. Group 2 remains open until the remaining feature-owned multi-record transaction paths are inventoried and their distinct partial-commit risks are verified. No Group 2 or Batch 2 closure is claimed.

## Group 2 — Room feature-record operation receipt rollback evidence

- Production owner: `FeatureRecordService.commitOperation` uses `AtomicRecordBatchRepository.compareAndSetMany` to persist a feature record and its idempotency receipt together. The Android `RoomRecordRepository` delegates that exact batch contract to `RoomStore.commitFeatureUpgradeBatch`.
- `RoomFeatureRecordOperationReceiptAtomicityTest.featureRecordCreateAndOperationReceiptRollbackTogetherAcrossReopenAndRetry` injects failure on the receipt insert after the feature record create, then verifies both writes roll back after Room close/reopen; the same operation batch retries successfully and a repeated stale batch has no second effect.
- `RoomFeatureRecordOperationReceiptAtomicityTest.featureRecordUpdateAndOperationReceiptRollbackTogetherAcrossReopenAndRetry` injects failure after the target update but before the receipt insert, then verifies the original revision survives reopen, retries the same operation, and proves the target advances once with its matching receipt.
- Test implementation commit: `7b9dac04650e482045bd6d42ef5980ba3fc6c18a`. The documentation-inclusive candidate requires its own Android and six-gate CI result; the passing parent run is not substituted.
- **Disposition:** this proves one additional shared Room transaction path. It does not complete the full feature-owned multi-record inventory. Group 2 and Batch 2 remain open.

## Group 2 — additional Room workflow side-record rollback evidence

- Production transaction owner: `DriverWorkflowStore.complete` wraps the event, state, intent, outbox, and specialized Work side-record writes in one Room transaction. The completed-ride obligation is written by `DriverTripFinancialStore` → `DriverCancellationFeeStore.createPendingCompletedRideObligation`; the daily-distance projection is written by `WorkDailyBusinessKilometreStore.append`; continuation claim/completion is written by `DriverFinancialContinuationStore.markAttempting` / `acknowledgeForEvent`.
- `RoomWorkflowSideRecordAtomicityTest.completedRideObligationFailureRollsBackWorkflowAcrossRoomReopenAndRetry` injects failure on completed-ride obligation insertion, reopens Room, proves the trip state/intent/event/outbox and obligation remain uncommitted, then retries the same completion successfully.
- `RoomWorkflowSideRecordAtomicityTest.dailyDistanceProjectionRollsBackWhenLaterWorkflowWriteFailsAcrossReopenAndRetry` injects failure at the later outbox write after the projection append, reopens Room, proves the projection and shift transition both rolled back (including the selected-driver lock), then retries and verifies the daily total.
- `RoomWorkflowSideRecordAtomicityTest.financialContinuationClaimRollsBackWithIntentInsertAcrossRoomReopenAndRetry` injects failure at intent insertion after the continuation claim write, reopens Room, proves the continuation is still pending with no attempt identity, then retries the same command.
- `RoomWorkflowSideRecordAtomicityTest.financialContinuationCompletionRollsBackWithTripCreateAcrossRoomReopenAndRetry` injects failure at the continuation completion write after the trip-create event/state/intent/outbox writes, reopens Room, proves all workflow writes rolled back while the continuation remains attempting, then retries and verifies completed acknowledgement.
- These tests exercise the production Room workflow transaction and specialized Room gateways with SQLite failure injection; they do not constitute a complete inventory of every feature-owned multi-record transaction. Group 2 and Batch 2 remain open. PR #144 exact head `8d240a759f4f46ffc8ada269a276f0cbf881ab7c` passed Android and all six required CI gates in run `48998591441`.


## Group 2 — Room trip-financial submission rollback and retry

- Production transaction owner: `DriverCancellationFeeStore.submitCancellationFee` and `submitCompletedTripFinancials`. Each updates the authoritative obligation and form working copy, then creates the financial continuation inside one Room transaction.
- `RoomTripFinancialSubmissionAtomicityTest.completedRideFinancialSubmissionRollsBackAndRetriesAcrossRoomReopen` injects failure at continuation insertion after both preceding record updates. It proves the obligation remains pending, the draft remains in progress with its entered values, and no continuation exists after close/reopen; the same submission then succeeds and creates one pending continuation.
- `RoomTripFinancialSubmissionAtomicityTest.cancellationFeeSubmissionRollsBackAndRetriesAcrossRoomReopen` applies the same failure/reopen/retry proof to cancellation-fee obligation + draft + continuation.
- Test implementation commit: `b5bc3a0f7fd806550d82c883af91bba8c2ded413`. The documentation-inclusive head requires its own Android execution and all-six-gate CI verification.
- This adds targeted coverage for the two financial form submission transaction paths; it does not complete the broader feature-owned transaction-path inventory. Group 2 remains open.

## Group 2 — consolidated Room transaction-path inventory

This inventory was completed against the full Android production Kotlin source tree on the consolidated PR #148 review branch. The audit searched all 71 production Kotlin files for Room transaction entry points (`runInTransaction`, `withTransaction`, and `@Transaction`) and then traced the nested write owners and their instrumentation evidence. It is an inventory of transaction boundaries and write classifications, not a claim that every boundary has an independent failure-injection test.

| Production owner / boundary | Atomic scope and classification | Existing evidence and remaining disposition |
|---|---|---|
| `RoomStorePlugin.compareAndSetStoredRecord` | Single-record compare-and-set under a Room transaction; protects revision guard and replacement. | Room repository/CAS tests cover revision conflict and stale writes. This is not a multi-record transaction. |
| `RoomStorePlugin.commitFeatureUpgradeBatch` | Multi-record compare-and-set batch with revision guards, writes and namespace-scoped deletes in one transaction. Used by feature upgrade batches and feature-record operation receipts. | `RoomFeatureBatchAtomicRollbackTest` covers Compliance overlap-review + chain-head and historical-correction + chain-head rollback. `RoomFeatureRecordOperationReceiptAtomicityTest` covers feature-record create/update + operation receipt rollback and retry. |
| `DriverWorkflowStore.queue` | One pending intent in the ordinary case; when resuming a financial continuation it atomically claims the continuation and inserts its intent. Conflict evidence is a separate single-record append inside the queue transaction. | `RoomWorkflowSideRecordAtomicityTest.financialContinuationClaimRollsBackWithIntentInsertAcrossRoomReopenAndRetry` proves claim/intent rollback and retry. Existing conflict-evidence and queue tests cover conflict classification and idempotency. |
| `DriverWorkflowStore.complete` | The principal multi-record workflow transaction: event + state + intent + outbox, plus event-specific side records. Subpaths include shift-start lock, shift-end projection + lock release, shift-rotation projection + lock transfer, end-ride/cancel-ride obligations, and trip-create continuation acknowledgement. | `DriverWorkflowAtomicFailureTest` injects event/state/intent/outbox and shift-start lock failures. `DriverWorkflowSideRecordAtomicFailureTest` covers completed-ride/cancellation-fee obligation and shift-end projection failure windows. `RoomWorkflowSideRecordAtomicityTest` proves completed-ride obligation, shift-end projection, and continuation completion rollback/retry. `DriverWorkflowContinuationRotationRollbackTest` covers both shift-rotation projection and selected-driver-lock failures; this PR adds successful retry after reopen for both cases. |
| `DriverWorkflowStore.reactivate` and `markNeedsAttention` | Single-intent state transitions under a transaction; no second business record is written. | Existing workflow recovery/process-restart tests cover durable intent recovery. These are single-record updates, not multi-record atomicity gaps. |
| `DriverCancellationFeeStore` draft lifecycle | Ensure/create and update operations each write one working-copy row under a transaction. | Draft lifecycle, persistence/reopen, cross-surface stale-write and recovery tests cover their single-row behavior. |
| `DriverCancellationFeeStore.submitCancellationFee` and `submitCompletedTripFinancials` | Multi-record submission: obligation + working-copy status/value update + new continuation, all in one transaction. | `RoomTripFinancialSubmissionAtomicityTest` injects continuation-insert failure after both updates, verifies rollback across reopen, and retries both submission types. Existing cancellation-fee failure-boundary tests cover earlier write points. |
| `DriverFinancialContinuationStore` | Individual continuation status changes are single-row writes; claim and completion are nested inside the outer `queue`/`complete` transactions when they must commit with an intent or trip event. Recovery preparation/reset is independently idempotent per continuation. | Claim and completion cross-record failure windows are covered by `RoomWorkflowSideRecordAtomicityTest`; no separate multi-row transaction owner exists in this store. |
| `DriverWorkflowOutbox.markEventDelivered` | Single outbox-row acknowledgement under a transaction. | Outbox delivery/replay tests cover idempotent acknowledgement; no multi-row commit is performed. |
| `WorkDailyBusinessKilometreStore` and `OperationalConflictStore` | Each appends/updates one record; when invoked from workflow completion, it participates in the outer `DriverWorkflowStore.complete` transaction. | Projection rollback is covered for shift-end and shift-rotation. Conflict append is covered by workflow conflict-evidence tests. |
| `TimelineEnrichmentStore.enqueueDriverEventLocations` and `normalizeLegacyNetworkDisabledRows` | Reconciliation writes independent queue rows one at a time; there is deliberately no cross-event transaction because each row is independently keyed, repeatable and recoverable on the next reconciliation pass. | Enqueue/reconciliation and duplicate suppression tests cover idempotent materialization. A partial pass may leave completed rows durable; rerunning reconciles remaining rows without duplicating prior rows. |
| `BackupPlugin`, `NativeBackupRestoreCoordinator`, `NativeBackupCoverage`, and `DailyDropboxBackupWorker` | Snapshot export is a consistent read transaction. Restore uses a transaction for checkpoint+journal creation, a separate replacement+journal transaction, and transactional rollback/verification/discard operations. The worker also snapshots inside a read transaction. All 11 feature adapters share the database transaction; they do not own independent restore transactions. | Existing shared Room backup/restore failure-injection, close/reopen recovery, rollback, re-export and owner-specific semantic/round-trip tests are recorded in `PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json`. Live Dropbox account OAuth/upload/discovery/download/restore remains mandatory software acceptance and is not proven by mocked or CI-only tests. |
| Room schema migrations | Room-managed migration transactions for v1→v2 and v2→v3 schema changes. | `LocalDatabaseMigrationTest` injects migration failures, proves rollback and retry without data loss/duplicate Log Book events. |

**Inventory disposition:** all explicit Room transaction entry points and their multi-record/single-record/read-only roles have been enumerated. No additional unclassified multi-record transaction owner was found in the Android production Kotlin tree. This closes the *inventory activity*, not Group 2 acceptance. Remaining verification is exact-head Android instrumentation plus all six required CI gates; browser–Room parity and live Dropbox software acceptance remain governed by their owning groups/contracts. Group 2 stays open until its full acceptance evidence is complete.

## Group 2 — browser Dexie transaction-path inventory

The browser persistence owner was audited alongside the Room tree. All eight production files under `packages/storage-browser/src` were inspected for Dexie transaction boundaries and direct multi-row operations. Feature modules reach these boundaries through the shared repository/services; they do not create competing direct IndexedDB transaction owners.

| Production owner / boundary | Atomic scope and classification | Existing evidence and remaining disposition |
|---|---|---|
| `DexieRecordRepository.compareAndSetMany` in `packages/storage-browser/src/index.ts` | Multi-row read/write transaction: validate all expected revisions, then `bulkPut` all feature records and operation receipts together. | `tests/feature-record-dexie-atomicity.test.ts` injects failure in the second write and proves create/update + receipt rollback; the update case retries the same operation. |
| `DexieFeatureExtensionUpgradeTransaction.run` | One read/write transaction encloses feature migration record writes/deletes and installed-extension metadata publication. Deletes are restricted to the owning feature namespace. | `tests/feature-extension-upgrade-coordinator.test.ts` covers actual IndexedDB adapter commit, migration-handler failure rollback, installed-version publication failure rollback, and namespace rejection. |
| `DexieDriverWorkflowRepository.queueIntent` | One read/write transaction spans records, state and intents. Ordinary queueing adds one intent; continuation queueing updates the continuation claim and adds the intent atomically. Conflict evidence is a single append within that transaction. | `tests/driver-workflow-side-record-atomicity.test.ts` covers continuation claim rollback when intent insertion fails, alongside selected-driver lock and conflict/obligation boundaries. |
| `DexieDriverWorkflowRepository.completeIntent` | One read/write transaction spans records, state, intent, event and outbox; v2 subpaths also write selected-driver lock, daily-distance projection, completed/cancelled ride obligation, and financial-continuation acknowledgement. | `tests/driver-workflow-side-record-atomicity.test.ts` injects failure at selected-driver lock, completed-ride obligation, cancellation-fee obligation, continuation claim/completion, and daily-distance projection boundaries. These browser tests prove transaction rollback; Room close/reopen/retry evidence is separately recorded in the Room inventory. |
| `reactivateIntent`, `markNeedsAttention`, and `markEventDelivered` | Transaction-wrapped single-row intent/outbox updates (with prerequisite reads); no multi-row business write. | Existing workflow recovery, outbox replay and idempotency tests cover these single-row transitions. |
| `backup-snapshot.ts` export and restore | Snapshot export uses a consistent read transaction. Restore first persists a durable checkpoint, then replaces all live tables and updates checkpoint status in one read/write transaction; verification is a read transaction. Failure rollback/recovery restores all tables and checkpoint state in one transaction. Mark-verified/discard are single-checkpoint transactions. | `tests/backup-snapshot.test.ts` covers consistent snapshot, checkpoint-before-replacement, verification, rollback, and interrupted-restore recovery; `tests/backup-restore-failure-recovery.test.ts` injects interrupted table writes and proves rollback to the pre-restore snapshot. |
| Dexie schema upgrades | Dexie-managed version upgrade transactions; not manually opened by feature adapters. | `tests/storage-migrations.test.ts` covers supported source versions, future-version fail-closed behavior, injected upgrade abort, preserved records and successful retry. |
| `local-diagnostics.ts` | Diagnostic insertion and retention pruning are separate best-effort operations, not part of authoritative business transactions. Failures are intentionally swallowed so diagnostics cannot change business outcomes. | `tests/local-diagnostics.test.ts` covers bounded sanitized retention and successful workflow commits when diagnostic storage is unavailable. No cross-row diagnostic atomicity is claimed. |

**Browser inventory disposition:** all direct Dexie transaction owners in the browser storage package are classified as multi-row business commits, single-row updates, consistent reads, schema upgrades, or best-effort diagnostics. The browser workflow and feature-record tests are distinct evidence from Room instrumentation; neither runtime's evidence is substituted for the other.


## Group 2 — Room Timeline reconciliation recovery (consolidated from PR #145)

- `TimelineEnrichmentReconciliationRecoveryTest.eventLocationQueueRecoversPartialBatchAfterRoomReopenAndRetry` injects failure on the second independent derived queue insert, then proves the first record remains durable and replay after Room reopen inserts only the missing record.
- `TimelineEnrichmentReconciliationRecoveryTest.legacyTimelineRowNormalizationRecoversAfterPartialBatchFailureAndReopen` injects failure during per-record legacy normalization, then proves durable partial progress and exactly-once completion after reopen/retry.
- These loops have resumable per-record semantics, not all-or-nothing batch atomicity. This evidence does not claim otherwise and does not close Group 2.

## Group 2 — completed-ride financial submission side-record rollback (consolidated from PR #147)

- `RoomWorkflowSideRecordAtomicityTest.completedRideFinancialSubmissionSideRecordFailuresRollbackAcrossRoomReopenAndRetry` extends the existing continuation-insert failure proof with independent failures at the completed-ride obligation update and canonical form working-copy update. Both cases prove the obligation remains pending, the saved draft remains in progress, and no continuation is committed after Room reopen; retry commits all three records together.
- This is distinct from cancellation-fee submission evidence and retains PR #147's unique failure boundaries. Group 2 remains open.


## Group 2 — consolidated exact-head verification update (2026-12-13)

The consolidated PR #148 head `7f9c4cd59ebe8b2c1693be2cc1ccc5ab1b2a1e15` completed Android instrumentation and all six required CI gates successfully in [workflow run #49064831381](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49064831381). The run is tied to this exact SHA; it supersedes the earlier pending-verification statements above for the consolidated candidate only.

The verified consolidated head includes the Room feature-event/chain-head rollback cases, feature-record operation-receipt create/update rollback and retry, workflow side-record failure/reopen/retry cases, both financial submission rollback cases, shift-rotation rollback/retry, and the Timeline partial-progress/reconciliation recovery cases. The full Room and browser transaction-owner inventories remain recorded above, with independent per-record Timeline recovery explicitly distinguished from all-or-nothing atomicity.

**Current disposition:** the transaction-owner inventory and the named consolidated test evidence are recorded, and exact-head Android/six-gate verification passed. Group 2 remains open; this evidence does not authorize Group 2 or Batch 2 closure, does not replace any separately owned browser–Room parity or live Dropbox acceptance, and does not establish software readiness. PR #148 remains draft/unmerged; PRs #139 and #141 remain protected and untouched.


## Group 2 — browser rollback durability after reopen and retry (2026-12-13)

Two additional production-Dexie regressions close the identified browser-side recovery evidence gaps:

- `tests/feature-extension-upgrade-coordinator.test.ts::rolls back real IndexedDB migration writes when installed-version publication fails, then reopens and retries` injects failure specifically at the real installed-extension metadata write after the migration record has been written. It proves both rows remain absent after closing and reopening IndexedDB, then retries the same upgrade and proves the migration row and installed-version metadata commit together. This complements the existing real-adapter migration-handler failure case and the mock transaction publication-failure case; it does not substitute the mock for production-path evidence.
- `tests/backup-restore-failure-recovery.test.ts::rolls back to the pre-restore snapshot when a table write is interrupted` now closes and reopens IndexedDB after the injected restore failure, verifies the original business record and durable `rollback_complete` checkpoint remain, then retries the same snapshot and verifies the restored record plus the new `restored_unverified` checkpoint.

These tests exercise the production Dexie adapter/restore coordinator and explicitly prove post-reopen persistence and successful retry. They do not change production behavior.

**Exact-head verification:** PR #148 commit `f8746bfad4c6f2b8d53f1c1f414c80ae04bad659` passed all six required CI gates in [workflow run #49077540294](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49077540294): Architecture, Web, Android, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression gate. All six jobs completed successfully on that exact SHA. This validates the automated software checks and rendered Web journeys exercised by those jobs; it does not prove live Dropbox account OAuth/upload/discovery/download/restore. Group 2 remains open for any remaining owning acceptance and cross-group evidence; no PR merge or group closure is implied.

## Group 2 — latest consolidated exact-head verification (2026-12-13)

The current PR #148 head `ac828f14611b9271a85529979f255e28eb25d01b` completed all six required CI gates successfully in [workflow run #49080017797](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49080017797). The Android job completed Room instrumentation; the Web job completed the rendered PWA acceptance journeys. The verified head includes the browser/Dexie post-reopen rollback and retry regressions for feature-upgrade publication and interrupted backup restore, in addition to the previously recorded Room transaction failure/reopen/retry evidence.

This result supersedes the earlier exact-head checkpoint above for the current consolidated PR candidate. It verifies the named automated and rendered checks on this SHA only. Dropbox OAuth/API calls in the browser acceptance journey are intercepted; this run does not prove a real Dropbox account authorization, upload, remote history discovery, download, or restore.

**Disposition:** Group 2 remains open pending the complete owning acceptance review and explicit owner authorization. Live Dropbox account acceptance remains a separate mandatory software-readiness requirement; physical-device/OEM checks remain distinct. PR #148 remains draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.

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

Owner-performed acceptance through the installed Sam Travels Android APK using a real Dropbox account:
- OAuth connection completed; Backup settings displayed `CONNECTED`.
- Manual backup uploaded successfully. Dropbox history displayed one remote `.stbackup` artifact, and the app reported encrypted upload success with the recovery key retained in Android secure storage.
- The uploaded artifact was selected from remote history and restored on the same device using its locally retained recovery key.
- Restore created a local checkpoint and entered `restored unverified`.
- The owner inspected the restored business workspace and confirmed the records were present and correct.
- The owner verified the restore and discarded the checkpoint. A subsequent checkpoint refresh displayed `No pending recovery checkpoints`; Dropbox remained connected and the remote backup remained listed.

**Evidence boundary:** this verifies the live same-device account path through connection, encrypted upload, remote history discovery, restore, owner inspection, and checkpoint clearance. The restore path necessarily retrieves the selected remote artifact; no separate standalone download action was demonstrated. This does not prove cross-device recovery using the exported key, Android scheduled/background execution under Doze/offline/reboot conditions, or the PWA's deployed-origin OAuth and credential persistence. Physical-device/OEM scenarios remain distinct from software acceptance and must be completed at the appropriate readiness stage. Group 2 remains open pending the complete cross-runtime and owning acceptance review; no closure or merge is implied.


## Cross-group evidence reconciliation — current PR #148 checkpoint (2026-12-13)

This dated reconciliation supersedes older "CI pending", "documentation-head rerun required", and historical checkpoint wording below only where the named source/test files are present on the current PR #148 head and the relevant job passed. Earlier run records remain historical evidence for their own SHAs.

- **Current verified head:** `4437ab88020497a128bac999dcc13ca2ac89236b`; [run #49090064656](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49090064656) passed all six required jobs: Architecture, Web (including the complete web regression suite and rendered PWA journeys), Android (including Room/workflow/backup instrumentation), Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.
- **Group 2:** the Room and Dexie transaction inventories and named rollback/reopen/retry tests are present on this head. Live Android Dropbox acceptance is now demonstrated for connection, encrypted upload, remote history discovery, same-device restore, business-record inspection and checkpoint clearance. A separate standalone download action and cross-device portable-key recovery have not been demonstrated. Group 2 remains open pending its complete owning acceptance review.
- **Group 4:** `NativeBackupStartupRecoveryTest` now contains failure/retry and database-isolation cases; the Android gate passed on this head. These are CI/emulator results, not physical-device/OEM certification.
- **Group 5:** `DriverWorkflowNativeGpsBridgeAcceptanceTest` verifies six independent native captures and listener cleanup after success and partial request-setup failure; Android gate passed. This does not certify all real OS permission/provider outcomes or physical-device behaviour.
- **Group 6:** shared clock-change fixtures, PWA operational-boundary downtime/resume coverage, Room clock-correction parity and confirmed rotation after Room reopen/replay are present. Web and Android gates passed. The contract deliberately requires explicit odometer-confirmed rotation; clock crossing/startup alone does not rotate.
- **Group 7:** `contracts/network-call-inventory-v1.json` and `tests/network-call-inventory.test.ts` now inventory and enforce the direct app-runtime transport call sites. This supersedes the older statement that the call-site inventory itself was still outstanding. Broader queue retry/replay ordering and offline/resume acceptance remain open.
- **Group 8:** PWA and Room production tests now compare legacy terminal-command state/revision sequences and reject shared invalid transitions before durable writes. This closes those named subgaps only. Full per-command committed parity for stale revision, retry and interruption outcomes remains open.
- **No closure:** these reconciliations update evidence status only. Groups 2–8 remain open/partial as shown by the matrix; Batch 2 and Phase 4B remain open. PR #148 remains draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. Live Dropbox same-device evidence does not replace missing standalone-download or cross-device recovery evidence.

Historical entries below retain their original candidate SHA and contemporaneous status. Where they say "CI pending", this addendum records whether that named evidence is now included in the current PR #148 head and verified by its relevant CI gate. Do not reinterpret historical run URLs as having tested the current head.


## Group 7 — cross-runtime Timeline due-order parity (implemented; exact-head CI passed)

- The browser queue already selected due rows by `data.createdAt`, then envelope `createdAt`; Android Room selected due rows in the underlying record-list order. This allowed the same durable queue to choose a different five-row batch on the two runtimes.
- `TimelineEnrichmentQueue.drain` now adds a stable record-ID tie-break after the existing two keys. `TimelineEnrichmentStore.dueEnrichmentRows` now applies the same oldest-first keys and stable ID tie-break before applying its bounded batch limit.
- PWA regression: `tests/timeline-enrichment-order.test.ts::drains the oldest due enrichment first with stable event-id tie breaking` proves the oldest five are selected, tied timestamps resolve by ID, and the sixth remains pending.
- Room regression: `TimelineEnrichmentStoreTest.dueWorkUsesOldestCreatedAtAndStableIdTieBreakBeforeBatchLimit` proves the same ordering and five-row batch boundary.
- Implementation commit: `782ab72c4a3d0a5de9c5e511808e8bb7f72c01d1`; documentation-inclusive current head: `f7b7502dbe5e8ea099d4780b5373588fbd021cd2`. [Run #49094751146](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49094751146) passed all six required gates on the exact current head, including Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.
- This closes the identified due-batch ordering divergence only. Group 7 remains open for broader durable retry/replay ordering, offline/resume and end-to-end acceptance.


## Group 7 — exact-head due-order parity verification update (2026-12-13)

PR #148 documentation-inclusive head `f7b7502dbe5e8ea099d4780b5373588fbd021cd2` passed all six required CI gates in [workflow run #49094751146](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49094751146). This run validates the PWA and Room due-batch ordering changes and their dedicated regressions on that exact head. The six successful jobs were Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression. This closes only the identified due-batch ordering divergence; Group 7 remains open for broader retry/replay ordering and offline/resume acceptance. Group 2, Batch 2 and Phase 4B remain open.


## Group 8 — per-command committed outcome parity (implemented; code-head CI passed)

The PWA and Room production tests now compare every supported command transition exercised by the existing V2 and legacy scenarios against the shared `commandTransitionCases` fixture. For each command they assert the prior and next business state, workflow version, committed event revision, expected revision increment, and the corresponding undelivered outbox record (ID, event ID, revision, integration ID and event name).

- PWA tests: `tests/driver-workflow-v2.test.ts` and `tests/driver-workflow-legacy-parity.test.ts`.
- Room tests: `DriverWorkflowV2Test.kt` and `DriverWorkflowLegacyParityTest.kt`. The Android instrumentation setup stages and reads the same shared parity fixture.
- Code head: `bde338f995976016a49d22975ddda608a5ef6da0`.
- [Run #49103217498](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49103217498) passed all six required gates on that exact code head: Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.

This closes the identified committed happy-path outcome parity gap only. Stale-revision, retry and interruption parity across every command and broader Group 8 acceptance remain open. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains open/draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — stale-revision rejection parity (implemented; exact-head CI passed)

- Added production-path parity regressions for every one of the ten supported command transitions in the shared `driver-workflow-parity-v1.json` fixture.
- PWA coverage: `tests/driver-workflow-stale-revision-parity.test.ts` drives the real Dexie workflow repository. Android coverage: `DriverWorkflowStaleRevisionParityTest` drives the Room workflow store using the same staged fixture.
- Each case submits a command expecting revision 0 against a persisted revision-1 state. Both runtimes assert rejection as `stale_revision`, unchanged current state/revision, no pending intents, no committed events, no outbox write, and one durable operational-conflict record containing the incoming command identity/type/expected revision and current state/revision.
- Code head: `15e02b05d71e109efbc1696f1906691c76ddb219`. [Workflow run #49110341684](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49110341684) completed successfully on this exact head. All six gates passed: Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression. Android also completed the full Gradle build, focused GPS lifecycle contract test, and required Room/workflow/backup reliability instrumentation step.

This supersedes the earlier statement that stale-revision parity across the ten supported commands remained untested. It closes only the stale-revision rejection/conflict-record parity gap described above. Retry/interruption parity across all commands, broader cross-surface lifecycle acceptance, and Group 8 as a whole remain open. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains open/draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — durable stale-conflict reopen parity (implemented; exact-head CI passed)

The stale-revision rejection tests now verify persistence across database close/reopen, not merely an in-process conflict write:
- PWA/Dexie closes and reopens IndexedDB, then verifies the workflow snapshot is unchanged, no pending intents/events/outbox rows exist, and the single stale-revision conflict record is unchanged.
- Android Room uses a file-backed database and exercises all ten shared command cases; after each stale rejection it closes/reopens Room and verifies the same durable conflict and no partial writes.
- Android test: `DriverWorkflowStaleRevisionDurabilityParityTest.allTenStaleRevisionConflictsSurviveRoomCloseAndReopenWithoutPartialWrites`.
- Exact PR #148 head `58d8fff935455b2ae06166bc1fe1ad02b30efe91` passed all six gates in [run #49116104813](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49116104813): Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.

This closes only stale-conflict database-reopen durability for the ten supported command cases. Retry/interruption parity, other conflict/recovery paths, broader Group 8 acceptance, Group 2, Batch 2 and Phase 4B remain open. PR #148 remains open/draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — legacy terminal retry after durable recovery (implemented; exact-head CI passed)

- The PWA regression `tests/driver-workflow-legacy-parity.test.ts::retries both legacy terminal aliases after durable needs-attention recovery` queues each legacy command in the real Dexie workflow repository, marks it `needs_attention` with `location_unavailable`, closes/reopens IndexedDB, and retries through `DriverWorkflowService.retry`. It verifies the event-scoped GPS request uses the original transition time, the intent becomes recorded, and the committed state/revision/event/outbox match the shared parity fixture.
- The Room regression `DriverWorkflowLegacyRecoveryParityTest.bothLegacyTerminalAliasesRecoverAndRetryAfterRoomReopenWithPwaParity` runs the same two shared legacy sequences against a file-backed Room database. It persists `needs_attention`, closes/reopens Room, checks the stored reason/status, reactivates and completes the intent, then checks state, revision, committed event and undelivered outbox row.
- Shared sequences: `trip_start → trip_end` and `trip_start → ride_cancel`. Both are legacy workflow version 1. This is not evidence for V2 retry parity across the other eight command transitions.
- The first Android run exposed a test-fixture timestamp-ordering defect (`invalid_driver_intent_timestamp`); the test now captures its time base during execution and uses a fresh intent creation timestamp. Production validation was not weakened or changed.
- Corrected code head: `3c77ea045dfb3c4aee36d2ff9bff18d21ea411c5`. [Workflow run #49121555135](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49121555135) passed all six required gates on this exact head: Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.

This closes only the identified legacy terminal-alias needs-attention retry/reopen parity case. Retry/interruption parity for V2 command paths, broader cross-surface lifecycle acceptance, Group 8, Group 2, Batch 2 and Phase 4B remain open. PR #148 remains open/draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — V2 durable needs-attention retry/reopen parity (five core lifecycle commands)

- PWA/Dexie: `tests/driver-workflow-v2-retry-parity.test.ts::reopens and retries each core V2 lifecycle command without partial commits` queues a V2 intent, marks it `needs_attention` with `location_unavailable`, confirms no event/outbox partial commit, closes and reopens IndexedDB, and retries through `DriverWorkflowService.retry`.
- Android/Room: `DriverWorkflowV2RetryParityTest.coreV2CommandsPersistNeedsAttentionAcrossRoomReopenAndRetryWithPwaParity` performs the corresponding file-backed Room sequence, checks the persisted reason/status after reopen, reactivates and completes the intent, and verifies the resulting snapshot, revision, event and undelivered outbox record.
- The matching five V2 command paths are `shift_start`, `trip_create`, `start_ride`, `end_ride`, and `shift_end`. Both sides assert the final idle state at revision 5 with five committed events and five outbox rows.
- The Android test exposed a test assertion that incorrectly expected outbox fields under a nested `data` object. The persisted Room outbox envelope stores those fields directly; the test was corrected to assert the actual envelope. No production code or test safeguards were weakened.
- Code head `63c510a7d4bad2a91b9362460802f6ee8454b4d2` passed all six required CI gates in [run #49128788609](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49128788609): Architecture, Web/rendered PWA, Android/Room, Cross-platform encrypted backup restore, Production geocoder verification, and Integrated regression.

This closes only the V2 needs-attention retry/reopen parity subgap for these five commands. V2 `cancel_ride` and `shift_rotate` are not covered by this retry/reopen slice; retry/interruption parity for every command, broader Group 8 lifecycle acceptance, Group 2, Batch 2 and Phase 4B remain open. PR #148 remains open/draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — expanded V2 durable needs-attention retry/reopen parity (seven commands)

- PWA/Dexie: `tests/driver-workflow-v2-retry-parity.test.ts` now exercises the five core lifecycle commands plus `cancel_ride` and `shift_rotate`. Each scenario persists a V2 intent as `needs_attention`, closes/reopens IndexedDB, and retries through `DriverWorkflowService.retry`; assertions cover committed state/revision/event/outbox and the relevant side effect.
- Android/Room: `DriverWorkflowV2RetryParityTest` runs the corresponding file-backed Room recovery/retry scenarios and verifies the durable status/reason after reopen, committed outcome and undelivered outbox.
- Covered command types: `shift_start`, `trip_create`, `start_ride`, `end_ride`, `shift_end`, `cancel_ride`, and `shift_rotate`. The cancellation scenario verifies its cancellation-fee obligation survives retry; shift rotation verifies the daily-distance entry and selected-driver lock transfer.
- The first full run exposed a missing expected-outcome mapping in the Android test helper for `cancel_ride`. The helper now expects `shift_active`. This was a test expectation correction; production code and assertions were not weakened.
- Exact code head `dc73000b40a05ed2f66d8ddf820b9765847a74e7` passed all six required CI gates in [run #49139142822](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49139142822): Web/rendered PWA, Architecture, Android/Room instrumentation, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.

This expands V2 durable retry/reopen evidence to these seven named command types only. It does not prove every command/transition combination, every interruption point, or full Group 8 acceptance. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains open/draft/unmerged; PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.

## Expanded evidence — V2 failed-retry reason survives database reopen (2026-12-14)

- PWA/Dexie: the seven-command V2 retry parity scenarios now force the GPS capture callback to fail with `gps_permission_denied` during a retry. The test checks that the intent returns to durable `needs_attention` with that failure reason, that no event/outbox partial commit is created by the failed retry, and that the reason remains after IndexedDB close/reopen before a subsequent successful retry.
- Android/Room: `DriverWorkflowV2RetryParityTest` exercises the corresponding persisted `needs_attention` status/reason transition through the Room store, closes/reopens the file-backed database, verifies the reason remains, and then completes the retry. This is a Room persistence-transition test; it does not invoke the PWA GPS callback.
- Covered command types: `shift_start`, `trip_create`, `start_ride`, `end_ride`, `shift_end`, `cancel_ride`, and `shift_rotate`. Existing scenario assertions remain, including cancellation-fee obligation preservation and shift-rotation daily-distance projection/selected-driver lock transfer.
- Exact code head `63fedc8730aac410c6114745dacc7edf2bfa167a` passed all six required CI gates in [workflow run #49149591130](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49149591130).
- This closes only the tested failed-retry reason persistence/reopen subgap for these seven scenarios. It does not prove all retry/interruption combinations, every command transition, or full Group 8 acceptance. Group 2, Batch 2 and Phase 4B remain open; PR #148 remains open/draft/unmerged and PRs #139 and #141 remain protected, open/draft/unmerged and untouched.



## Group 8 — PWA startup resume after IndexedDB restart (2026-12-14)

- `tests/driver-workflow-v2-retry-parity.test.ts` adds a production-service recovery regression for the five core V2 lifecycle commands: `shift_start`, `trip_create`, `start_ride`, `end_ride`, and `shift_end`.
- Each command is queued as `pending_location`, then IndexedDB is closed and reopened and a new `DriverWorkflowService` instance calls `resumePendingBackground`. The test waits for the persisted intent to become `recorded` and verifies exactly one next-revision event and one matching undelivered outbox entry, with no pre-recovery event/outbox write. The five-command sequence finishes idle at revision 5 with five events and five outbox entries.
- This is PWA service-instance plus IndexedDB restart coverage. It is not Android OS process-death/reboot evidence and does not expand the Android full-device reboot test's command coverage.
- Exact code head `fea7932aa6e86761fa71cc65b132a19a1cb4fa51` passed all six required CI gates in [workflow run #49154672933](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49154672933): Architecture, Web/rendered PWA, Android/Room, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.

This closes only the named PWA startup-resume subgap for these five commands. Native overlay startup recovery across the remaining V2 command paths, Android OS-reboot command breadth, other interruption points, and broader Group 8 acceptance remain open. Group 2, Batch 2 and Phase 4B remain open; PR #148 remains open/draft/unmerged and PRs #139 and #141 remain protected, open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — native overlay startup recovery for expired shift commands (2026-12-14)

- Android instrumentation adds `overlayStartupRecoveryRetainsExpiredShiftEndIntentWithoutPartialWrites` and `overlayStartupRecoveryRetainsExpiredShiftRotateIntentWithoutPartialWrites` in `android/app/src/androidTest/java/in/samtravels/app/DriverOverlayServiceRecoveryPresentationTest.kt`.
- Both tests seed a real active shift, queue the corresponding native-overlay command with an expired GPS recovery window, restart the actual overlay service, and verify the original intent remains available as `needs_attention` with `gps_recovery_window_expired`.
- The tests assert no partial mutation to the workflow snapshot/revision, event history, outbox, daily business-kilometre projection, or selected-driver lock.
- This proves Android native overlay service-restart behavior for these two expired command paths. It is not Android OS reboot/process-death coverage and does not establish all-command native recovery parity.
- Code head `1038221b7c1743747dc2b4f9bc363a27a8a8ec0a` passed all six required gates in [workflow run #49221908399](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49221908399): Architecture, Web/rendered PWA, Android/Room instrumentation, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression. The Android gate completed the required Room/workflow/backup reliability suite and published the Android-produced populated semantic backup artifact; the cross-platform gate downloaded and restored that artifact successfully.

This closes only the named native overlay service-restart subgap for expired `shift_end` and `shift_rotate` intents. Other native command paths, OS reboot/process-death coverage, broader interruption combinations, and full Group 8 acceptance remain open. Group 2, Batch 2 and Phase 4B remain open; PR #148 remains open/draft/unmerged and protected PRs #139 and #141 remain open/draft/unmerged and untouched. No merge or closure is implied.


## Group 8 — native overlay expired ride-command startup recovery (2026-12-14)

- Android instrumentation adds `DriverOverlayServiceRideRecoveryPresentationTest.overlayStartupRecoveryRetainsExpiredStartRideIntentWithoutPartialWrites`, `overlayStartupRecoveryRetainsExpiredEndRideIntentWithoutPartialWrites`, and `overlayStartupRecoveryRetainsExpiredCancelRideIntentWithoutPartialWrites` in `android/app/src/androidTest/java/in/samtravels/app/DriverOverlayServiceRideRecoveryPresentationTest.kt`.
- Each scenario seeds the corresponding active-ride state, queues a native-overlay command with an expired GPS recovery window, restarts the actual overlay service, and verifies the original command remains `needs_attention` with `gps_recovery_window_expired`.
- Assertions verify that workflow snapshot/revision, committed event history, outbox contents, and completed-trip financial-obligation records are unchanged. The test does not separately assert every possible cancellation-fee or other side-record namespace.
- The Android CI job's remaining instrumentation suite includes these new tests; the Android gate completed successfully. The job also completed the populated Room lifecycle fixture and published the Android-produced semantic backup used by the cross-platform restore gate.
- This is native overlay service-restart coverage for the three named expired ride-command paths. It is not Android OS reboot/process-death coverage, does not cover native `shift_start`, and does not establish all-command or all-interruption recovery parity.
- Exact code head `fa68950b80d47bac1b848144e81bb7103ba6e991` passed all six required CI gates in [workflow run #49229069344](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49229069344): Architecture, Web/rendered PWA, Android/Room instrumentation, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.

This closes only the tested expired native-overlay startup-recovery subgap for `start_ride`, `end_ride`, and `cancel_ride`. Together with the separately recorded expired `shift_end` and `shift_rotate` service-restart cases, this does not prove native `shift_start`, Android OS reboot/process-death coverage for these commands, all interruption combinations, or full Group 8 acceptance. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains draft/unmerged; protected PRs #139 and #141 remain untouched. No merge or closure is implied.


## Group 8 — native overlay recovery across an actual Android OS reboot (2026-12-14)

- Android instrumentation: `DriverOverlayProcessRestartTest.preparePendingNativeOverlayCommandForOsReboot` seeds the authoritative file-backed `sam-travels.db`, an active shift, and an expired native-overlay `trip_create` intent. It records the boot counter, process ID, workflow snapshot, events, outbox and financial obligations before reboot.
- CI force-stops the app and instrumentation packages, reboots the Android 14 emulator, verifies the OS boot completes, restores the emulator-only overlay app-op required by this fixture, and invokes `DriverOverlayProcessRestartTest.nativeOverlayServiceRecoversExpiredIntentAfterOsReboot` in a new instrumentation process.
- The recovery test verifies the Room database survives, boot counter advances, process ID changes, pending intent and pre-start workflow/event/outbox data survive reboot, then foregrounds the real `MainActivity` to satisfy Android 14 location-foreground-service eligibility and starts the actual `DriverOverlayService`.
- The expired `trip_create` intent is retained as `needs_attention` with reason `gps_recovery_window_expired`. Workflow snapshot/revision, event history, outbox contents and financial-obligation records remain unchanged by the overlay service recovery. The test separately allows the host app's pre-existing outbox replay to settle before taking the service-specific outbox baseline; it does not attribute host startup acknowledgements to the overlay service.
- Android instrumentation log evidence: both reboot-preparation and post-reboot recovery invocations reported `OK (1 test)`; the subsequent existing workflow process-restart recovery also reported `OK (1 test)`. The remaining Android instrumentation suite completed 264/264 tests with zero skipped and zero failed.
- Exact code head `09d2e01207aeefaea7b34bfcf765774a42cf33ad` passed all six required gates in [workflow run #49244483649](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49244483649): Architecture, Web/PWA, Android/Room, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.
- Scope limits: the test manually starts the service after reboot; it does not prove automatic boot-receiver startup. OS-reboot coverage is for the named expired `trip_create` path only, not every native command. It is emulator/CI evidence, not physical-device/OEM acceptance. Existing service-restart tests separately cover the named expired shift and ride command cases.

This closes only the bounded native-overlay expired-`trip_create` OS-reboot recovery subgap. Native `shift_start`, other OS-reboot command paths, boot-receiver automatic startup, remaining interruption combinations and broader Group 8/Group 4 acceptance remain open. Group 2, Batch 2 and Phase 4B remain open. PR #148 remains open/draft/unmerged; protected PRs #139 and #141 remain untouched. No merge or closure is implied.
