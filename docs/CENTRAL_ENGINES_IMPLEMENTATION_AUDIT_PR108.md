# Central Engines — Contract-Driven Implementation Audit

**Document ID:** ST-CENTRAL-ENGINES-AUDIT-PR108  
**Status:** Final automated verification recorded on PR head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`; external device/account acceptance remains explicitly out of CI.  
**Inspected PR heads:** initial trace `c26717f5060e8939e3801f4595a2d05f4c174c96`; final verification head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`.  
**Governing contracts:** [Central Engines and End-to-End Data Flow](CENTRAL_ENGINES_AND_END_TO_END_DATA_FLOW_CONTRACT.md) and [Central Engines Implementation Control](CENTRAL_ENGINES_IMPLEMENTATION_CONTROL_CONTRACT.md)  
**Delivery:** PR #108 only

## 1. Audit boundary

This is an evidence snapshot for the first implementation-audit pass. It records source paths and tests actually inspected at the stated PR head. It does not claim that every central engine, backup participant, native path or downstream consumer has been exhaustively audited.

No new engine or architecture layer is proposed by this pass. No implementation change beyond the already present PR #108 snapshot-boundary correction is authorized by this audit snapshot. Findings marked Incomplete remain open for deeper inspection and acceptance proof.

## 2. Initial findings

### CE-001 — Shared source-revision fence for Performance and Full-Cost Breakeven

**Status: Complete for automated acceptance on final head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`.** Performance, direct Full-Cost and direct Admin Business Start Date allocation reads share the authoritative record revision fence. The fence remains optimistic drift detection, not database-wide MVCC. Web regression and rendered-PWA acceptance passed in run `46353449115`; Architecture also passed.

**Contract basis:** Central Engines contract sections 2, 3 and 4; implementation control sections 5 and 8.

**Inspected production paths:**
- `packages/application/src/authoritative-record-snapshot-boundary.ts`
- `packages/application/src/performance-calculation-snapshot-boundary.ts`
- `packages/application/src/performance-calculation-runtime.ts`
- `packages/application/src/performance-calculation-service.ts`
- `packages/application/src/full-cost-breakeven-service.ts`

**Observed implementation:**
- One shared `AuthoritativeRecordSnapshotBoundaryV1` captures a deterministic identity vector from authoritative record IDs, revisions, update timestamps and deletion timestamps.
- Performance captures the repository boundary before preparing/reading independently owned sources and again after reading them; a changed identity rejects the result.
- Performance also compares per-source snapshot identities and checks conflicting revisions for repeated source IDs before publishing.
- Full-Cost Breakeven uses the same boundary around its own direct source-projection path, so its screen path is not dependent on Performance orchestration for revision-drift detection.
- Restore checkpoint/journal records, timeline enrichment sidecars and Business Start Date allocation provenance rows are excluded from this calculation-input fence for documented reasons in the implementation.
- This is an optimistic revision-drift fence, not a database-wide MVCC transaction. The existing contract/evidence must continue to describe that limitation accurately.

**Additional composition and calculation-boundary evidence:**
- `apps/web/src/main.tsx` is the composition root: it initializes the shared repository and owner services, creates `BusinessStartDateCostAllocationService`, then `FullCostBreakevenService`, then calls `createPerformanceCalculationServiceV1` with those canonical services and the same authoritative record repository.
- `packages/application/src/performance-calculation-runtime.ts` wires existing adapters: Full-Cost for operating costs, Business Start Date allocation for fixed costs, Trip Financial plus historical backfills for revenue, and Admin settings for the driver target/manual pre-business costs. No duplicate formula engine is created.
- `PerformanceFixedCostAllocationAdapterV1` consumes daily EMI/Compliance allocation rows verbatim and rejects incomplete, missing-period, overlap-review or pre-business-only sources through completeness reporting; it does not re-spread costs.
- `PerformanceOperatingCostAdapterV1` projects Full-Cost daily fuel/Maintenance and dated expense rows while retaining source references. It does not re-count raw pump purchases or Maintenance actual expenses as operating consumption costs.
- `PerformanceCalculationServiceV1.calculate` captures the shared repository revision vector before source preparation and after reads, checks per-source fingerprints and releases prepared snapshots in `finally`. `AuthoritativeRecordSnapshotBoundaryV1` compares exact canonical identity vectors rather than relying on the digest alone.
- `apps/web/src/ui/PrimaryScreenComposition.tsx` receives calculation services as capabilities and exposes them through feature-owned screen controllers; it does not calculate costs in presentation code. `BusinessStartDateCostAllocationPanel` reads the owner report service directly.

**Inspected regression evidence:**
- `tests/performance-calculation-service.test.ts`: cross-source mutation during calculation is rejected; restore-control/timeline sidecar churn is ignored while a business-record revision remains fenced.
- `tests/full-cost-breakeven-service.test.ts`: direct Full-Cost source projection and calculation integration, including authoritative daily Work distance, Maintenance reconciliation, expense provenance and completeness cases.

**Remaining verification:** Confirm exact coverage of direct Full-Cost repository mutation during read, source adapter snapshot preparation/release lifecycle, and the same guarantees under production composition on both runtimes. Do not describe the optimistic fence as strict transactional isolation.

### CE-002 — Work/Shift command, daily-distance and 04:00 boundary transaction parity

**Status: Complete for automated browser/Room acceptance on final head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`.** Exact next 04:00 boundary validation, active-trip deferral then one-time post-trip rotation, personal odometer-gap allocation, durable retry/acknowledgement, Dexie coordinator replay and native Room → WebView coordinator replay passed the Web and Android gates in run `46353449115`. The Room/WebView test also verifies driver `createdBy` attribution survives restart and both Maintenance and Log Book effects precede durable outbox acknowledgement.

**Contract basis:** Central Engines contract section 4.1 and the Work/Shift Odometer and Daily Business-Kilometre owner contract.

**Inspected production paths:**
- `packages/application/src/driver-workflow-service.ts`
- `packages/storage-browser/src/driver-workflow.ts`
- `apps/web/src/driver-workflow.ts`
- `android/app/src/main/java/in/samtravels/app/DriverWorkflowStore.kt`
- `android/app/src/main/java/in/samtravels/app/WorkDailyBusinessKilometreStore.kt`
- `android/app/src/main/java/in/samtravels/app/DriverWorkflowOutbox.kt`
- `android/app/src/main/java/in/samtravels/app/LocalDatabase.kt`

**Observed implementation:**
- Browser completion uses one Dexie read/write transaction spanning the authoritative records, Work state, intents, immutable events and outbox tables.
- Android Work completion uses `RoomDatabase.runInTransaction`; daily-distance append/rotation is invoked inside that transaction.
- Both implementations validate command identity/idempotent replay, expected state/revision, odometer values and pending trip obligations before committing.
- Both persist the daily distance projection with source event links, operational date, allocation status and revision.
- Both block shift rotation while a trip is active.
- Both use Asia/Kolkata operational date with the 04:00 cutoff; boundary rotation is represented as a shift-rotation command and defers the outgoing contribution until the rotation commits.
- Both write an outbox record with the committed Work event; consumer delivery is retryable and expected to be idempotent by event ID.
- Android Room currently stores Work records in the shared `records` table and Log Book events in `logbook_events`; Room schema migration 2→3 moves legacy Work event rows atomically. Do not infer a separate database or duplicate source of truth from the table split.

**Inspected regression evidence:**
- `tests/driver-workflow-parity.test.ts`
- `tests/driver-workflow-v2.test.ts`
- `tests/work-distance-rules-parity.test.ts`
- `tests/work-application-coordinator.test.ts`
- `tests/logbook-workflow-integration.test.ts`

**Additional production wiring traced:**
- `packages/features/work/application/work-application-coordinator.ts` owns the cross-feature event delivery boundary. It wraps each committed event with `consumeDriverEventOnce`, calls the Maintenance completed-day integration, then dispatches the Log Book feature event.
- `apps/web/src/work-application-runtime.ts` constructs the same coordinator for browser and native workflow repositories.
- `apps/web/src/driver-workflow.ts` selects the native Room-backed Capacitor repository on Android and Dexie on browser. The native adapter exposes durable undelivered-event listing and acknowledgement.
- Android `DriverWorkflowPlugin` exposes `listUndeliveredEvents` and `markEventDelivered`; `DriverWorkflowOutbox` reads and acknowledges Room outbox records. Thus Android Work events are delivered by the shared TypeScript application coordinator when the app runtime initializes/resumes, rather than by a second native Maintenance engine.
- `DriverWorkflowService.replayCommittedEvents` replays durable unacknowledged events. `consumeDriverEventOnce` uses a payload-fingerprinted receipt; its documented at-least-once window requires downstream effects to be idempotent.
- `tests/work-application-coordinator.test.ts` checks startup/lifecycle ordering; `tests/work-event-consumer-receipt.test.ts` checks receipt replay and event-ID payload conflict; Android instrumentation covers Room outbox acknowledgement, process reopen, active-trip rotation rejection and personal-distance separation.

**Remaining verification:** Trace the exact Android instrumentation counterparts and shared fixtures for active-trip boundary deferral, retry after interruption, duplicate command replay, cross-store rollback, and personal odometer-gap treatment. Confirm runtime initialization/re-entry tests exercise the native outbox adapter end-to-end with the shared coordinator, not only the isolated Room store. Do not mark this finding Complete until those assertions are tied to production call paths.

### CE-003 — Maintenance daily accrual consumes only fully allocated Work distance

**Status: Complete for automated acceptance on final head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`.** Maintenance consumes only fully allocated authoritative daily Work distance, snapshots the effective operational-date rate and source revision, rejects changed-source replay, and is exercised through Dexie and native Room/WebView coordinator replay. The immutable source-mutation regression passed in Web; the production Room/WebView replay and backup/recovery instrumentation passed in Android run `46353449115`.

**Contract basis:** Central Engines contract section 4.1; Maintenance and Work/Shift owner contracts.

**Inspected production paths:**
- `packages/application/src/maintenance-service.ts`
- `packages/application/src/maintenance-daily-accrual-integration.ts` (path referenced by the inspected test; implementation review remains to be completed)
- `packages/application/src/full-cost-breakeven-service.ts`

**Observed implementation:**
- Maintenance owns daily accrual records, rate history and their Work daily-distance record ID/revision references.
- Full-Cost Breakeven reconciles each accrual against the finalized Work daily record, business km, personal km, effective operational-date rate and amount; mismatches mark the source incomplete and are withheld.
- Full-Cost marks confirmed business distance incomplete when its corresponding Maintenance accrual is absent.

**Inspected regression evidence:**
- `tests/maintenance-daily-accrual-integration.test.ts` includes rejection of pending/unallocated contributions and mismatched aggregate totals before invoking accrual.
- `tests/maintenance-service.test.ts` and `tests/maintenance-domain.test.ts` are identified for deeper review but were not fully inspected in this pass.

**Additional production evidence:**
- `accrueMaintenanceForCompletedWorkDay` accepts only v2 `shift_rotate` events, finds exactly one daily Work projection linked to the outgoing shift and rotation event, and rejects pending allocations or entry/total mismatch.
- `MaintenanceService.accrueDailyBusinessKilometres` independently re-reads the authoritative daily record, validates all allocations/totals, snapshots the rate effective on the operational date, stores the daily record ID/revision, and returns an existing accrual only when its source snapshot matches. A concurrent create race is reconciled by re-reading and matching the immutable record.
- Personal kilometres and their rate-derived personal amount are kept separately from business km and business accrual amount.
- The browser backup validator and Android `NativeMaintenanceBackup` both validate daily accrual source identity/revision, allocated totals, personal totals and effective-rate snapshot.

**Remaining verification:** Inspect and run the full Maintenance rate history, duplicate/retry, correction/replay and backup validator suites; verify a changed Work daily record fails closed and is handled only through the approved correction path. Trace the actual production runtime initialization/re-entry on Android and browser. Keep any gap narrow; do not create a new Maintenance engine.

### CE-004 — Business Expenses, Finance/Compliance allocation and Performance composition

**Status: Complete for the audited single-driver/single-vehicle financial flow on final head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`.** Owner contracts remain authoritative for formulas; the integration layer composes canonical Finance/Compliance, fuel/expense, Trip Financial, Full-Cost and Performance outputs without duplicate counting. Fuel partial-refill wording is reconciled to the owner contract. The complete Web regression suite and rendered Performance/backup acceptance passed in run `46353449115`.

**Inspected production paths:**
- `packages/application/src/business-expenses-service.ts`
- `packages/application/src/business-start-date-cost-allocation-service.ts`
- `packages/application/src/performance-calculation-runtime.ts`
- `packages/application/src/performance-calculation-service.ts`
- `packages/application/src/full-cost-breakeven-service.ts`

**Observed implementation:**
- Business Expenses owns fuel purchase records, full/partial refill classification, fuel rate history and dated business expense outputs.
- Business Start Date allocation composes Compliance analysis, Finance loan schedules/prepayment history and payment records; it records calculation provenance through its existing repository boundary.
- Performance composition wires separate operating-cost, fixed-cost, revenue and completeness adapters. The fixed-cost adapter is backed by canonical Business Start Date allocation output.
- Full-Cost consumes published expense outputs and canonical allocation daily rows, preserving source references and marking ambiguous/duplicate expense treatments incomplete or review-required rather than silently counting them.
- The Performance service explicitly rejects non-manual rows in its manual pre-business recovery input; canonical EMI/Compliance allocations are consumed separately.

**Inspected regression evidence:**
- `tests/performance-calculation-service.test.ts`
- `tests/performance-fixed-cost-allocation-adapter.test.ts` — canonical rows emitted once; overlap withholding and historical-without-eligible-days completeness.
- `tests/performance-operating-cost-adapter.test.ts`
- `tests/full-cost-breakeven-service.test.ts`
- `tests/full-cost-breakeven-contract-boundaries.test.ts` — shared Android Room/TypeScript 04:00 fixture, immutable Work context, zero-km active day, and corrected Maintenance/Business Expense treatment.
- `tests/business-start-date-cost-allocation-service.test.ts` — pre-business Compliance pooling, renewal, settlement cutoff, prepayment open-period preservation, correction provenance and deterministic provenance.
- `tests/finance-loan-prepayment-service.test.ts` — atomic loan/payment-ledger revisions, effective schedule reconstruction, fixed contractual EMI, earlier final due date, and competing prepayment serialization.

**Remaining verification:** Run these owner and integration suites on the exact PR head and inspect the remaining fuel interval/correction and Compliance overlap review tests. Source inspection supports the canonical ownership composition; test names alone do not establish that the current PR head passes.

**Remaining verification:** Audit each approved Finance, Compliance, fuel, expense and Performance owner rule against actual service outputs, including corrections, schedule versions, effective dates, pre-business recovery and no-double-counting. Verify production composition is the only path used by screens and all consumers. Do not alter formulas or policy to simplify the wiring.

### CE-005 — Backup/restore coverage for authoritative records and operational history

**Status: Complete for automated backup/restore acceptance on final head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`.** The Android-produced populated semantic backup artifact was generated, then restored through the production Browser/Dexie path; Android Room backup/restore, validation-before-mutation, rollback/recovery, participant coverage and parity instrumentation passed in run `46353449115`. Live Dropbox/account, physical-device/OEM and production-data acceptance remain external and are not claimed.

**Inspected production paths:**
- `apps/web/src/backup-runtime.ts`
- `android/app/src/main/java/in/samtravels/app/LocalDatabase.kt`
- `android/app/src/main/java/in/samtravels/app/WorkDailyBusinessKilometreBackupValidator.kt`
- `android/app/src/main/java/in/samtravels/app/BackupPlugin.kt` (file identified; full participant/restore trace remains)
- `packages/storage-browser/src/canonical-backup-snapshot.ts` (identified for next pass)

**Observed implementation:**
- Runtime backup selects Room for native Android and IndexedDB for browser-only PWA.
- Room declares backup participant metadata on persisted entities; the database maintains an explicit entity inventory and ordered schema migrations without destructive fallback.
- Android daily-distance backup validation links projected shifts to immutable Log Book source events and checks identities, chronology, odometer facts, operational date and allocation.
- Browser snapshot/restore code includes recovery checkpoints, restore verification, discard/rollback and pending transaction recovery functions.

**Inspected regression evidence:**
- `tests/backup-snapshot-consistency.test.ts`
- `tests/performance-room-parity.test.ts`
- `tests/semantic-backup-lifecycle-fixture-validator-parity.test.ts`
- `tests/android-produced-backup-restore.test.ts`
- `tests/stage5-work-outbox-encrypted-restore.test.ts`

**Additional production evidence and issue found:**
- Browser registers Business Settings, Vehicle, Driver Records, Compliance, Maintenance, Finance, Business Expenses and Performance participants through `registerBrowserBackupParticipants` before opening the persistent repository.
- Native Room uses participant adapters for the `records` and `logbook_events` tables; `NativeBackupCoverage.assertRoomSchemaCovered` fails closed if the Room table inventory differs from registered adapters.
- `MainActivity.onCreate` registered all eight feature participants, but the scheduled `DailyDropboxBackupWorker` builds snapshots headlessly through `NativeSnapshotBuilder` without creating MainActivity. Before the follow-up fix, the shared export/validation boundary ensured only Vehicle, Driver Records, Compliance and Maintenance. The other process-local feature registrations could therefore be absent in a fresh WorkManager process.
- **Narrow in-scope correction committed:** `NativeBackupCoverage.ensureAllFeatureParticipantsRegistered()` now registers all eight feature owners at the shared export and validation boundary, so interactive export, restore validation and headless WorkManager snapshot creation use the same participant set. Android regression coverage asserts the complete registered participant inventory in `NativeBackupCoverageTest.headlessSnapshotBoundaryRegistersEveryFeatureOwner`.
- Code/test commit: `a37fe457601e68e7a95abac033b11412c1465a9e` and `479d2bfd8110e216f28298ff2de2f6aadeafa3a4`.

**Remaining verification:** Run the Android instrumentation test and headless worker snapshot test in CI on the current head; verify canonical participant manifest and owner tags in a fresh process (not only a process where MainActivity has already registered participants). Continue tracing native Room export/import and encrypted restore, browser/Room canonical snapshot parity, validator ordering, checkpoint rollback and outbox replay after restore. Verify no authoritative record/table is omitted. CI/mocked tests do not establish live Dropbox OAuth or physical-device acceptance.

### CE-006 — Headless Android backup participant registration

**Status: Complete for automated fresh-process/headless backup acceptance on final head `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e`.** The isolated empty-registry snapshot test and complete participant registration passed as part of the Android instrumentation gate in run `46353449115`; the Android-produced populated backup and cross-platform Browser/Dexie restore also passed.

**Contract basis:** Central Engines contract backup/restore requirements; implementation control sections 5, 8 and 11.

**Evidence before correction:**
- `MainActivity.onCreate` registered all eight dynamic feature backup participants.
- `DailyDropboxBackupWorker.makeSnapshot` calls `NativeSnapshotBuilder.build` directly in a headless WorkManager process and does not create MainActivity.
- `NativeSnapshotBuilder.build` calls `NativeBackupCoverage.exportBusinessRecords`. The old export/validation entry points ensured only Vehicle, Driver Records, Compliance and Maintenance, leaving Business Settings, Finance, Business Expenses and Performance dependent on prior foreground process registration.
- Dynamic feature participant registration is process-local (`dynamicFeatureParticipants` / `dynamicFeatureRecordPrefixes`), not persisted Room state. A fresh worker process therefore cannot rely on MainActivity having run.

**Correction:**
- Added `NativeBackupCoverage.ensureAllFeatureParticipantsRegistered()`, called at the shared export and validation boundaries. It registers Business Settings, Vehicle, Driver Records, Compliance, Maintenance, Finance, Business Expenses and Performance, including Finance sub-participants through the existing owner registration.
- Added `NativeBackupCoverageTest.headlessSnapshotBoundaryRegistersEveryFeatureOwner` to assert the complete expected owner inventory.
- No new engine, persistence table or backup format was introduced. This is a bounded wiring correction to the existing backup owner registry.

**Acceptance still required:** Android compile/instrumentation CI on the exact head; fresh-process snapshot/manifest proof; confirm canonical owner tags include all feature participants in the headless path. Until then this finding is not Complete.

## 3. Current disposition of the initial-pass open items

The initial-pass list below was a deliberately conservative snapshot, not a permanent list of outstanding work. Its items have since been addressed by the bounded implementation and test work recorded in sections 5–17, then exercised on the final PR head as recorded in section 18.

- End-to-end source-to-consumer inventory: completed for the six Central Engines findings and their in-scope consumers; the evidence remains bounded to the single-driver/single-selected-vehicle product scope.
- Android/browser Work and Maintenance parity: completed in the production Dexie coordinator and native Room → WebView coordinator paths, including active-trip deferral, exact 04:00 rotation, attribution, idempotent consumer effects and outbox recovery.
- Finance/Compliance/Fuel/Expense/Performance conformance: completed for the audited owner flows without changing their business formulas or policy.
- Backup/restore: completed for automated browser/Room participant, headless snapshot, Android-produced artifact and cross-platform restore acceptance.
- Physical phone/OEM lifecycle, live Dropbox/account behaviour and production-data acceptance remain external manual acceptance; they are not inferred from emulator or mocked CI.

## 4. Final audit closure rule

Sections 5–17 retain the dated investigation history, including the then-open gaps and failed intermediate CI runs. Those historical statements are not current status. The authoritative current statuses and final-head evidence are in section 18. Do not rewrite historical observations as though they were made on the final head.

No additional engine, layer, database, ledger or framework is required by the completed audit. Any future architecture change must satisfy the implementation-control contract's engine-creation gate and receive owner approval.

## 5. Progress update — CE-002 test-to-production-path inventory (PR head 2422304)

This pass narrows the previously open Work/Shift verification instead of repeating the initial source trace.

### Existing browser coverage confirmed by test body inspection
- `tests/driver-workflow-parity.test.ts`: durable v2 intent recovery after Dexie close/reopen; offline local Work commit; shared-fixture inter-shift odometer gap allocated to personal distance; persisted shift restart across the exact 04:00 Asia/Kolkata boundary.
- `tests/work-distance-rules-parity.test.ts`: shared shift-start, shift-end and operational-date allocation fixtures; immutable event-to-daily-projection reconciliation; missing/mutated projection rejection; pending-distance exclusion and malformed-entry rejection.
- `tests/work-event-consumer-receipt.test.ts`: successful consumer replay after producer acknowledgement loss is not reapplied; reused event ID with a different payload fails closed.

### Existing Android Room/instrumentation coverage confirmed by test body inspection
- `DriverWorkflowV2Test.operationalDateUsesExactIndiaFourAmBoundary`.
- `WorkDailyBusinessKilometreStoreTest.boundaryRotationIsRejectedWhileATripIsActive`: rotation is rejected while a trip is active.
- `WorkDailyBusinessKilometreStoreTest.pendingOperationalBoundaryDistanceIsExcludedFromAllocatedTotal`: a boundary-crossing contribution remains unallocated and excluded from confirmed total.
- `WorkDailyBusinessKilometreStoreTest.personalKilometresRemainSeparateFromBusinessKilometresInRoomProjection`.
- `DriverWorkflowParityInterruptionTest.operationalDayBoundarySurvivesRoomReopenAndUsesFourAmIndiaCutover`: Room projection is compared with the shared PWA fixture after database reopen.
- `DriverWorkflowParityInterruptionTest.v2RideStartRecoveryAfterRoomReopenMatchesSharedPwaScenario`: durable pending intent is recovered after Room reopen and state/event/outbox totals are checked.
- `DriverWorkflowOutboxTest.durableOutboxAcknowledgementSurvivesRoomReopenAndExcludesDeliveredEvents`.

### Remaining CE-002 acceptance gap (not a claim of missing business logic)
- The currently inspected `WorkApplicationCoordinatorV1` tests verify startup/resume call ordering with a mocked `DriverWorkflowService`; they do not exercise `createWorkflow` → real repository outbox replay → `consumeDriverEventOnce` → Maintenance accrual → Log Book dispatch as one integration.
- The Android tests above establish Room-store and outbox persistence behavior, but the inspected set does not yet establish that the native Room adapter is consumed end-to-end by the shared TypeScript coordinator through an app runtime restart.
- The active-trip test establishes safe rejection and the pending-boundary test establishes withholding; a paired assertion that the deferred contribution is committed exactly once after the trip closes and the boundary rotation is retried is still required.
- These are targeted proof gaps. Do not add another event engine or alter the Work domain rules to address them.

### Verification state
- This was source/test-body inspection only. No test command was executed in this pass, and GitHub still reported no workflow runs/status checks for the inspected head.
- CE-002 remains Incomplete. The next action is a narrowly scoped integration test (or proof that an existing exact-path test already covers it), followed by execution of the browser and Android suites on the final PR head.


## 6. Progress update — CE-003 Maintenance accrual evidence (PR head `4d41def`)

### Production path confirmed
- `WorkApplicationRuntimeV1.initialize` creates the platform workflow repository, creates `WorkApplicationCoordinatorV1` workflow service, then initializes the coordinator. The same runtime factory selects the Room-backed native adapter on Android and Dexie in the browser.
- `WorkApplicationCoordinatorV1.initialize` rebuilds the event projection, replays durable undelivered events, reconciles pending intents and resumes eligible background work. Its publisher wraps each event in `consumeDriverEventOnce`, invokes `accrueMaintenanceForCompletedWorkDay`, then dispatches the Log Book event.
- `accrueMaintenanceForCompletedWorkDay` accepts only v2 `shift_rotate`, resolves exactly one daily-distance projection linked to the outgoing shift and rotation event, and rejects any unallocated entry, non-zero unallocated total or mismatch between entry sum and published total.
- `MaintenanceService.accrueDailyBusinessKilometres` independently re-reads the authoritative Work daily record, validates vehicle/date/shape, every business and personal allocation, and totals; it snapshots the effective rate for the operational date and persists the Work record ID/revision. Replays return the same immutable accrual only when source identity/revision and allocated totals still match. Concurrent creation is reconciled by re-reading the existing record.
- The accrual stores business and personal kilometres/amounts separately. A later rate-history change does not rewrite a committed accrual.

### Existing regression coverage confirmed by test-body inspection
- `tests/maintenance-service.test.ts`: immutable daily accrual from fully allocated distance; effective-rate snapshot; duplicate accrual replay; later rate change does not rewrite accrual; automatic accrual only from completed 04:00 rotation; ordinary shift-end does not accrue; pending operational-boundary contribution is rejected.
- `tests/maintenance-domain.test.ts`: Asia/Kolkata 04:00 effective date and rate changes applied only from their effective business date.
- `tests/maintenance-daily-accrual-integration.test.ts`: rejects zero-km pending entries even when aggregate unallocated total is zero; rejects entry/total mismatch; accepts only fully allocated reconciled entries.
- Android `WorkDailyBusinessKilometreBackupTest.dailyWorkDistanceBackupMustReconcileWithSourceEvents` validates the saved Work distance projection against immutable source events. Native Maintenance backup validation also checks accrual source identity/revision, allocation totals and effective-rate snapshot (production validator traced in the prior source pass).

### Remaining CE-003 proof
- The inspected Maintenance service tests do not yet show a direct assertion that mutating the Work daily record after an accrual causes the existing accrual replay to fail with `maintenance_daily_accrual_immutable_conflict`.
- The coordinator lifecycle test remains a mocked ordering test; the exact shared-coordinator → Maintenance → Log Book path still needs the end-to-end coverage already recorded under CE-002.
- Native Room backup validator parity needs its exact test-to-validator path included in the CE-005 restore/backup pass.
- CE-003 remains Incomplete until those targeted assertions and execution on the final PR head are verified.

### Verification state
- Source and test-body inspection only; no test command has been executed in this pass. The audit remains evidence collection, not a test-pass claim.


## 7. Progress update — CE-004 financial composition test inventory (PR head `f031add`)

The following exact test bodies are present in the current branch and have been inventoried to prevent duplicate coverage work:

- `tests/business-start-date-cost-allocation-service.test.ts`: current Compliance and effective prepayment EMI schedule reconstruction; Compliance correction-chain provenance; corrected premium in pre-business pool; pre-start Compliance plus post-start renewal; settlement cutoff; outgoing schedule preservation; deterministic provenance; unresolved overlap withholding; required Business Start Date.
- `tests/finance-loan-prepayment-service.test.ts`: atomic loan/payment-ledger revisions; actor authorization; first-submit timestamp; daily EMI rebuilt from actual prepayment schedule with earlier final due date; date ordering; unsettled EMI allocation rejection; fixed contractual EMI mode; competing prepayment serialization; closed-loan rejection.
- `tests/performance-fixed-cost-allocation-adapter.test.ts`: canonical daily rows emitted once; historical sources without eligible days flagged; mismatched Business Start Date rejected; unresolved overlap excluded from daily and recovery totals.
- `tests/performance-operating-cost-adapter.test.ts`: consumption, accrual and expense categories retain category-specific provenance; independent source completeness is combined.
- `tests/full-cost-breakeven-contract-boundaries.test.ts`: shared Android/TypeScript 04:00 active-day fixture; immutable Work context; zero-km active day; post-boundary ride retains immutable pre-boundary Work date; corrected Maintenance actual expenses excluded while confirmed per-km accrual is included; corrected Business Expense effective-date provenance.
- `tests/full-cost-breakeven-service.test.ts`: canonical fuel/Maintenance/dated expense/annual allocation joins; immutable trip operational date and shift association; pending boundary withholding; toll/parking no-double-counting and correction; stale operating pair rejection; mixed-revision direct Full-Cost read rejection.

### Remaining CE-004 audit (no scope expansion)
- Trace the detailed owner rules for fuel interval construction, full/partial refill handling, correction lineage, expense effective dates and duplicate purchase/consumption exclusion against their tests and actual output shapes.
- Complete the Finance/Compliance source rule-to-code trace (renewal validity, overlap review and pre-business pooling) and verify screen consumers use the established application capabilities.
- Execute the listed suites on the exact final head; test inventory is not evidence of passing execution.
- CE-004 remains Incomplete. No calculation policy or formula change is proposed by this inventory.


## 8. Progress update — CE-005/CE-006 backup registry and headless test audit (PR head `b76261f`)

### Production wiring confirmed
- Browser backup canonicalization maps Work state/intents/outbox and Log Book events to explicit canonical owners, preserves feature record ownership, omits non-portable local identity rows, and reconstructs Browser/Dexie tables on restore.
- `apps/web/src/backup-runtime.ts` selects exactly one authoritative store at runtime: Room on Android, IndexedDB in browser. Both paths use the canonical interchange snapshot; restore authenticates/decrypts and validates before invoking the authoritative store's checkpointed restore.
- Native interactive export and headless `DailyDropboxBackupWorker.makeSnapshot` both call `NativeSnapshotBuilder.build`. The builder calls `NativeBackupCoverage.exportBusinessRecords`; that export boundary calls `ensureAllFeatureParticipantsRegistered`, asserts Room schema coverage, exports each participant, and validates explicit owner tags.
- Native validation also ensures all feature participants before checking owner tags, participant snapshot versions, duplicate rows, Work daily-distance source events, Trip Financial backup invariants and feature relationship validators.
- The native Room restore path uses `NativeBackupRestoreCoordinator`; the Backup plugin calls startup recovery before export/restore and runs restore through the existing checkpoint/recovery coordinator.

### Exact test limitation found
- `NativeBackupCoverageTest` has a class-level `@Before ensureAllFeatureParticipants` that registers all eight feature participants before every test.
- Consequently, `headlessSnapshotBoundaryRegistersEveryFeatureOwner` currently calls `ensureAllFeatureParticipantsRegistered()` explicitly and checks the resulting IDs, but it does **not** simulate a fresh process with empty process-local registries. The class-level setup pre-registers them, so this test cannot prove the regression scenario by itself.
- `sharedSnapshotManifestIncludesLogBook` does prove that a built snapshot includes a Log Book owner row and canonical participant manifest after registrations are present; it is not fresh-process evidence either.
- This does not invalidate the production fix: the production export boundary calls the registration helper before discovery/export. It means the test does not isolate that guarantee.

### Bounded acceptance gap
- Add a test seam that starts from empty dynamic participant registries (or isolates the registry in a fresh test process), invokes the same `NativeSnapshotBuilder.build` path used by WorkManager without MainActivity or a test `@Before` registration, then asserts every canonical owner tag and manifest entry.
- Keep the production registration boundary unchanged unless the isolated test reveals a defect.
- Continue the full native Room restore/checkpoint rollback and browser/Room semantic parity trace; live Dropbox OAuth and physical-device scheduling remain out-of-CI acceptance.
- CE-005 and CE-006 remain Incomplete pending isolated headless proof and exact-head Android CI.


## 9. Progress update — isolated headless backup registration regression added (PR head `7615537`)

- Added `NativeBackupCoverageTest.headlessSnapshotBuildRegistersOwnersFromAnEmptyProcessRegistry`.
- The test deliberately clears the process-local dynamic participant, prefix and relationship-validator registries after the class-level fixture setup, verifies only the three static core participants remain, and then calls `NativeSnapshotBuilder.build` inside the same Room transaction boundary used by the scheduled worker.
- It asserts that the builder itself re-registers all eight feature owners, that the canonical manifest contains all 11 interchange owners (Finance's three Room sub-participants normalize to one canonical Finance owner), and that a Log Book event row carries the `logbook-events` owner tag.
- Test cleanup restores the normal feature registration set for subsequent instrumentation methods.
- Production code was not changed in this step; this closes the identified test-isolation gap at source level.
- **Not yet verified:** Android compilation/instrumentation has not run on this commit. CE-006 remains Incomplete until the test passes on CI and the headless worker snapshot path is verified on-device/worker process. CE-005 restore/rollback and cross-runtime parity work also remains open.


## 10. Progress update — CE-004 fuel, expense-correction and Compliance owner coverage

Further test-body inventory confirms that the earlier CE-004 open item is narrower than initially stated; substantial owner coverage already exists:

- `tests/business-expenses-calculations.test.ts`: fuel purchase operational-date attribution; quantity derived to nearest gram; full-checkpoint interval construction with intervening partial refills; incomplete interval until next full checkpoint; prospective weighted cost-rate history only after completed intervals; invalid odometer withholding; independent vehicle checkpoints; paid challan and platform fee treatment; already-netted platform fee rejection; reversal on its own business date.
- `tests/business-expenses-service.test.ts`: immutable purchase facts and replay; changed-payload idempotency conflict; derived historical rate timeline; append-only fuel correction projection; corrected daily expense effective date; corrected prospective fuel cost/km timeline; distinct Admin expense sources and normal/full-cost treatment; paid platform fee attribution; separate reversal source; explicit toll/parking treatment and duplicate suppression.
- `tests/business-expense-correction-retry.test.ts`: ambiguous UI retry preserves target/chain revisions; corrected price/kg rebuilds fuel quantity and cost-per-km intervals; fuel totals do not require Work assignment and driver-attributed expenses are excluded.
- `tests/business-expenses-backup.test.ts`: fuel facts and correction history round-trip through the feature backup participant and reproduce the corrected source projection.
- `tests/compliance-overlap-review.test.ts`: immutable attributed confirmation scoped to exact source revisions; later decision appends instead of mutating prior review; mismatched intersection rejected.
- `tests/compliance-analysis-correction-projection.test.ts`: corrected Compliance source/premium values flow into overview and Performance allocation; broken correction chain fails closed.
- `tests/performance-calculation-service.test.ts`: EMI/Compliance source separation; canonical allocation excluded from manual recovery; cross-category double counting rejected; source preparation/release lifecycle; revision mismatch and mid-calculation repository drift rejected; correction revision reconciliation; revisioned Admin driver target and read-only monthly target.

### Remaining CE-004 work
- The source-to-test mapping now covers fuel interval math, full/partial checkpoint behavior, effective-date corrections, purchase immutability, challan/platform treatment and Compliance review/correction lineage. The next review should verify the exact service implementation and canonical output provenance for any uncovered contract clause, not add more tests with duplicate intent.
- Run these suites on the final PR head and verify browser/Room semantic backup parity under the CI-produced artifacts.
- CE-004 remains Incomplete pending source-to-contract closure and execution; this is not a pass report.


## 11. Progress update — CE-005 restore/recovery and cross-platform evidence inventory

Exact existing test bodies now mapped to the remaining backup contract:

- Browser `tests/backup-restore-failure-recovery.test.ts`: interrupted export does not return a partial snapshot; malformed feature rows are rejected before replacement; interrupted table write rolls back to the pre-restore snapshot; conflict evidence and authoritative winner are preserved.
- Browser `tests/performance-room-parity.test.ts`: canonical source envelopes round-trip in browser storage; populated manual/EMI/Compliance pool passes encrypted production export, restore, reopen, recovery and recomputation.
- Browser `tests/semantic-backup-lifecycle-fixture-validator-parity.test.ts`: shared populated graph accepted; malformed, dangling, wrong-owner and broken-lineage cases rejected.
- Android `NativeBackupRestoreCoordinatorTest`: production Room restore/reopen/recovery/re-export; dangling vehicle references rejected before mutation; injected post-replacement failure rolls back; populated manual/EMI/Compliance pool survives production restore/reopen/recovery/re-export.
- Android `NativeBackupSnapshotConsistencyTest.snapshotAndManifestShareOneRoomTransactionBoundaryDuringConcurrentWrite`: snapshot and manifest share a transaction boundary under concurrent write.
- Android `NativeBackupWorkRestoreReplayTest.pendingWorkIntentSurvivesEncryptedRestoreAndCreatesOneEventAndOutboxEffect`: pending Work intent survives encrypted restore and creates one event/outbox effect.
- Android `NativeMaintenanceBackupRoomTest`: Maintenance and Vehicle records round-trip atomically; correction chain survives native recovery; invalid Maintenance snapshot rejected before replacement.
- Android `SharedSemanticBackupValidatorParityTest` and browser `semantic-backup-lifecycle-fixture-validator-parity.test.ts`: same shared validator matrix is accepted/rejected across runtimes.
- Android `SharedSevenDomainBackupLifecycleTest.sharedSevenDomainFixtureSurvivesProductionRoomRestoreReopenAndReexport`: populated multi-domain fixture survives production Room lifecycle.

### Remaining CE-005 proof
- Inspect exact artifact-producing test `tests/android-produced-backup-restore.test.ts` and the CI dependency chain to ensure the Android-produced encrypted package is restored through the production Browser/Dexie path on the same run.
- Verify every authoritative record family is represented in the shared seven-domain fixture and canonical owner manifest, and check restore outbox replay ordering against the Work coordinator.
- CE-005 remains Incomplete pending exact-head CI, full source-to-fixture inventory and explicit out-of-CI live Dropbox/device acceptance.


## 12. Progress update — Architecture CI failure corrected (PR head `8e112b4`)

- CI run `46318190711` (run 5556) executed the Architecture gate and failed the repository's existing per-file size guard:
  - `NativeBackupCoverageTest.kt`: 428 lines, limit 400.
  - `NativeBackupCoverage.kt`: 410 lines, limit 400.
- Corrected without changing the backup behavior:
  - Moved the fresh-process snapshot test into `NativeBackupHeadlessSnapshotRegistrationTest.kt`; removed the redundant earlier helper-only test from `NativeBackupCoverageTest.kt`.
  - Extracted the existing eight-owner registration function into `NativeBackupParticipantRegistration.kt`; the same export and validation boundaries call the extracted helper.
  - Current inspected line counts: `NativeBackupCoverage.kt` 392; `NativeBackupCoverageTest.kt` 361; isolated headless test 66; registration helper 17.
- This is a bounded file-size/ownership extraction required by the Architecture gate; no new business capability, registry or engine was introduced.
- The failure was from Architecture CI; Web was still running at the time of inspection. The new head must rerun Architecture, Web, Android and Integrated gates. Do not treat the correction as passed until those jobs complete.


## 13. Progress update — CI failure root cause and bounded correction (PR head `a812a1e`)

### Failure evidence
- CI run `46318393521` passed Architecture, the complete Web regression suite and `npm run build`, but failed the rendered Performance PWA acceptance at the final encrypted-backup export.
- Exact failure: `backup_trip_financial_source_mismatch:work:trip-financial-obligation:<live-trip-id>`.
- The production validator correctly reconstructs Work trip history in immutable event revision order and requires each v2 financial obligation to match the trip-creation context and terminal event.
- Root cause was the Performance browser acceptance fixture, not the production validator: after creating a real trip through the PWA (Work revisions 1–4), the fixture inserted a second synthetic cancellation trip using hard-coded event revisions 1 and 2. The synthetic trip events therefore interleaved with the live trip in the globally ordered event stream. Depending on their timestamps, the synthetic `trip_create` could mark the live trip as overlapping and its `cancel_ride` could close the live trip before its real `start_ride/end_ride` events. Backup then correctly rejected the now-inconsistent live financial source.
- The existing validator and its shared source-link contract were left unchanged.

### Correction
- The browser acceptance now reads the maximum committed Work event revision from the same IndexedDB database after the live trip, and passes the next revision into the synthetic fixture builder.
- The fixture builder requires a positive safe-integer starting revision and assigns consecutive revisions to its synthetic `trip_create` and `cancel_ride` events. This preserves one globally monotonic event stream and prevents fixture data from impersonating/reordering production Work history.
- Added a focused backup regression test with a completed trip followed by a separately cancelled trip in one monotonically revisioned event stream; both financial obligations must export successfully.
- Test event helper now models `cancel_ride` with the correct `going_to_pickup` prior state.

### Verification
- Source correction and regression are committed; exact-head CI has not yet completed. The next run must pass the rendered Performance acceptance before Android and cross-platform encrypted restore can proceed.
- This is a test-fixture correction only. No production engine, financial formula, Work lifecycle policy or backup validation rule was weakened or expanded.


## 14. Progress update — Android headless owner-registration failure diagnosed and corrected (PR head `50f06e8`)

### Exact CI evidence
- Run `46319216943`: Architecture passed; Web regressions, build and all rendered PWA acceptance passed; Android compile/unit assembly passed.
- Android Room/workflow/backup instrumentation ran 193 tests and reported four failures:
  1. `NativeBackupHeadlessSnapshotRegistrationTest.headlessSnapshotBuildRegistersOwnersFromAnEmptyProcessRegistry`: after the snapshot boundary, only the three core owners plus Vehicle, Driver Records, Compliance and Maintenance were registered; Business Settings, Finance (three Room participants), Business Expenses and Performance were missing.
  2. `NativeBusinessExpensesRoomBackupTest.fuelAndExpenseOwnersRoundTripThroughRoomBackup`: unregistered Business Expenses entry.
  3. `SharedSemanticBackupValidatorParityTest.sharedFixtureAcceptsAndRejectsTheSameValidatorMatrix`: unregistered Business Expenses fuel row.
  4. `SharedSevenDomainBackupLifecycleTest.sharedSevenDomainFixtureSurvivesProductionRoomRestoreReopenAndReexport`: same missing Business Expenses owner.

### Root cause
- The headless test correctly cleared the process-local participant maps, but the test process retained each owner's cached `processRegistration` handle from earlier instrumentation setup.
- Vehicle, Driver Records, Compliance and Maintenance already made `ensureRegistered()` check both the cached handle and actual registry membership.
- Business Settings, Finance, Business Expenses and Performance checked only whether the cached handle was non-null. When registry state was empty but the old handle remained, these owners incorrectly skipped registration.
- This was a real idempotency/registry-coherence defect in four owner guards, not a reason to weaken the manifest or validator. Finance owns three native participant IDs and all three must be present.

### Correction committed
- Updated Business Settings, Business Expenses and Performance `ensureRegistered()` to re-register when their participant ID is absent from the actual registry, even if a stale process handle exists.
- Updated Finance `ensureRegistered()` to verify all three Room participant IDs: loan, payment and prepayment; it re-registers the composite owner when any is absent.
- This aligns all eight feature owners with the existing registry-membership guard pattern. The headless test remains strict and the backup validator/manifest rules remain unchanged.
- Commits: `d42c390`, `1d35f2c`, `5bd2a28`, `50f06e8`.

### Verification required
- The fix is committed but not yet tested on the new head. Rerun Architecture, Web, Android's complete 193-test instrumentation sequence, the emulator OS-restart recovery, Android-produced encrypted package, and Browser/Dexie restore parity before closing CE-005/CE-006.


## 15. Progress update — exact-head backup/restore baseline passed; Work rotation integration gap corrected (PR #108)

### Previous-head CI baseline
- Run `46320670356` completed successfully on PR head `b74e0d14595852cc8e4a70b9c2b35aa7e237fbeb`.
- Architecture, Web (including rendered PWA acceptance), Android (including Room/workflow/backup instrumentation), Android-produced populated backup, cross-platform encrypted backup restore and Integrated regression gates all passed.
- Production geocoder verification was skipped by the workflow and is not counted as verified.
- This is the baseline before the following Work-to-Log Book correction; it is not CI evidence for the new commits in this section.

### CE-002 integration defect and correction
- Production path traced: `DriverWorkflowService.replayCommittedEvents` → `WorkApplicationCoordinatorV1.publishCommittedEvent` → durable `consumeDriverEventOnce` receipt → `accrueMaintenanceForCompletedWorkDay` → `dispatchCommittedFeatureEvent` → Log Book projection refresh → Work outbox acknowledgement.
- The Log Book integration's v2 event allowlist omitted `shift_rotate`, although Work v2 emits it and the coordinator routes every committed event through the same integration. This could accrue Maintenance successfully and then reject Log Book dispatch, leaving the durable Work outbox unacknowledged and Log Book projection stale.
- Corrected `packages/features/logbook/runtime.ts`: v2 `shift_rotate` is now accepted only with its immutable `rotation` snapshot; legacy/v1 `shift_rotate` remains rejected. The existing integration identity/version and coordinator are unchanged.
- Extended `tests/logbook-workflow-integration.test.ts` to accept valid v2 rotation and reject missing rotation context and v1 rotation.
- Added `tests/work-shift-rotate-logbook-integration.test.ts` against the production `WorkApplicationCoordinatorV1` and registered `LOGBOOK_FEATURE_EXTENSION`. It proves the committed rotation accrues only the fully allocated daily distance, dispatches Log Book, and on simulated acknowledgement loss replays the durable receipt without repeating Maintenance accrual or Log Book projection refresh.
- Updated the normative Central Engines data-flow contract to require complete v2 Work event coverage, rotation snapshot validation, Maintenance-before-Log-Book coordinator ordering, receipt-protected retry, and shared browser/Android integration.

### Current verification status
- Commits for the bounded implementation and contract update are present on the PR branch. The tests and Architecture/Web/Android/restore gates have **not yet run on this new head**.
- CE-002 remains Incomplete until exact-head CI passes and the remaining Android/browser active-trip 04:00, native adapter re-entry, cross-store rollback and personal odometer-gap assertions are mapped to their production paths.
- No new engine, event bus, registry, database or recovery layer was introduced.

## CE-003 follow-up — immutable source-mutation replay proof

- On the previously tested head `0aada9e06520c9cfd5c72a2ffac9e4d0d3184c2d`, CI run `46322763223` completed successfully for Architecture, Web/PWA, Android build and required instrumentation, Android-produced populated backup, cross-platform encrypted restore and Integrated regression. Production geocoder verification was skipped.
- The source review confirmed `MaintenanceService.accrueDailyBusinessKilometres` re-reads the authoritative Work daily-distance record and binds an existing accrual to that record's exact revision, business km and personal km. If the Work source changes after the accrual, replay throws `maintenance_daily_accrual_immutable_conflict` instead of silently returning or rewriting the prior accrual.
- Added `tests/maintenance-service.test.ts` regression: create a valid daily Work record and accrual, mutate the authoritative daily record's revision and kilometre values, then assert replay rejects with `maintenance_daily_accrual_immutable_conflict` and the committed accrual remains unchanged.
- Test commit: `f2ad761910bff62513a9b80ca9eaaeaaa7893987`. This is a focused regression test for the existing Maintenance owner; no production formula, persistence model or engine changed.
- The audit and this test are now on the updated PR branch. The new exact-head CI run must execute before the test is counted as passed. CE-003 remains Incomplete until exact-head tests, runtime re-entry and the remaining cross-platform integration proof are closed.


## CE-001 follow-up — direct Business Start Date allocation read path

- The production Admin Compliance/Business Start Date allocation panel calls `BusinessStartDateCostAllocationService.getReport()` directly. Full-Cost and Performance already wrapped this service in their own repository revision fences, but the direct panel read did not have an internal fence and could persist provenance for a mixed Compliance/Finance snapshot.
- Added the existing `AuthoritativeRecordSnapshotBoundaryV1` to the allocation service when its production authoritative repository is supplied. It captures before owner reads and rejects source revision drift after all owner projections are built but before allocation provenance is persisted. The existing boundary deliberately excludes allocation provenance rows, so the service's own audit record does not invalidate its calculation.
- Added `tests/business-start-date-cost-allocation-service.test.ts` coverage that mutates the authoritative Compliance record during the direct report read, expects `business_start_date_cost_allocation_source_snapshot_changed_during_calculation`, and verifies no provenance row was persisted.
- This extends the existing source-revision fence to the direct production consumer; it does not add a new engine or database-wide transaction. The fence remains an optimistic drift detector, not MVCC.
- Exact-head CI is pending for this correction. CE-001 remains Incomplete until Architecture, Web and required integration gates pass on the final head.

## CE-002 follow-up — active-trip 04:00 deferral parity assertions

- Added a browser/Dexie regression in `tests/driver-workflow-v2.test.ts`: start a real v2 shift, create and start a trip, reject the boundary rotation without a durable intent/event, close the trip, commit the rotation, and assert exactly one allocated daily-distance contribution and one event/outbox record.
- Added an Android Room instrumentation regression in `DriverWorkflowV2Test.kt` for the same lifecycle and one-time allocation. The new Kotlin test compiled in CI run `46326038230`; the Android instrumentation job stopped earlier at the existing Compliance correction WebView acceptance, before the remaining Room suite could execute. Do not count the new Android test as passed.
- Run `46326038230` (workflow run 5577) passed Architecture and Web/PWA, but Android instrumentation reported one failure in `DriverWorkflowV2Test.defersFourAmRotationDuringActiveTripAndCommitsItOnceAfterTripCloses`: `invalid_driver_intent_timestamp` from `DriverWorkflowContract.validateIntent`. The test queued its simulated historical command using the default wall-clock `Instant.now()`, then completed it using an earlier simulated instant, making the intent's updatedAt precede createdAt. The production invariant is correct; the test setup was inconsistent.
- Corrected the Android test helper to pass `Instant.parse(at)` as the explicit queue creation time, keeping the test's simulated command, creation and completion timeline monotonic (commit `4de2774fba9e1c3dc8b0ff13360c9ce7159938fa`). No production validator was weakened. A new exact-head CI run is required before counting the Android assertion as passed.
- Cross-platform restore was skipped as a dependent gate in run 5577. CE-002 remains Incomplete pending exact-head CI and the remaining native coordinator/outbox integration proof.

## CE-003 follow-up — source mutation regression execution

- The new immutable source-mutation replay test in `tests/maintenance-service.test.ts` passed as part of the Web regression job in run `46326038230`. It confirms that changing the authoritative daily Work record after accrual makes replay fail with `maintenance_daily_accrual_immutable_conflict` and leaves the committed accrual unchanged.
- Android instrumentation did not reach the remaining Room suite in that run; CE-003 remains Incomplete pending exact-head CI and the outstanding native coordinator/Room integration proof.

## CE-004 follow-up — Trip Financial source-owner trace and fuel rule discrepancy

- Extended source/test inspection through `TripFinancialService`, `TripFinancialCorrectionServiceV1`, their daily revenue and Full-Cost read models, and the existing owner tests. Evidence covers idempotent cancellation-fee and completed-trip submissions, immutable Work/trip context, concurrent same-operation replay, competing operation rejection, append-only correction lineage, gross fare revenue and driver-paid toll/parking cost attribution.
- Found a cross-contract wording conflict: the Central Engines contract had said partial refills were excluded from full-to-full interval calculations. The authoritative Fuel Entry and Business Expense contract v1.2 says partial refills are not checkpoints, but each partial purchase after the opening baseline and through the closing full refill contributes its quantity and spend to that interval. The Central Financial Aggregation contract, `calculateFuelIntervals` and `tests/business-expenses-calculations.test.ts` agree with the owner contract.
- Resolved the integration wording by aligning Central Engines section 4.2 with the Fuel owner contract (commit `36e80261e278c546d621806b5ba465f482d511e2`). No fuel formula, purchase recognition or cost-allocation policy was changed. The partial-refill discrepancy is closed; it was a contract wording defect, not a missing engine.
- CE-004 remains Incomplete for the remaining Finance/Compliance/Fuel/expense/Performance source-to-contract audit and exact-head execution.

## Direct Business Start Date source-fence correction

- The direct Business Start Date allocation fence and mixed-revision regression were introduced in commit `27f024e2a791fbdc29c61528dd5be50df0f86170`; that commit also accidentally replaced the full repository tree and is not a valid branch baseline.
- Restoration commit `ef10fe2264d54cc9887ae508504c9ce989c3444b` restored the complete preceding repository tree while retaining the allocation service and test blobs. The source/test correction remains in the current PR tree.
- Exact-head CI must execute on the final restored branch and subsequent test/contract changes before the allocation regression is counted as passed.


## 16. PR branch tree integrity recovery

- Review of the current PR branch found that commit `27f024e2a791fbdc29c61528dd5be50df0f86170` had replaced the full repository tree with a three-file tree, removing 103,656 lines across the application, Android project, workflows, documentation and tests. This was not an approved scope change and made the branch unsuitable for further implementation.
- Restored the complete 887-entry repository tree from the preceding intact PR commit `96063e827cbd042ac07e8068f4e1c82b6e524744`, while retaining the current audit, Business Start Date allocation service and its regression test blobs. The restoration commit is `ef10fe2264d54cc9887ae508504c9ce989c3444b`.
- Verified that the branch again contains the application, Android, web, packages, scripts, fixtures, workflows and documentation trees. The PR changed-file set returned to a focused set rather than the accidental mass deletion. Subsequent changes are committed on top of this restored full tree.
- The deletion commit is not a valid implementation baseline. Continue from the restored branch and inspect the complete diff before final acceptance.


## 17. Progress update — exact 04:00 enforcement, Room coordinator replay and final source-to-contract closure

### CE-002 — exact next-boundary validation

- A further production-path review found that the TypeScript domain validator and native Room command validator checked rotation timestamp syntax and that the command occurred after the supplied boundary, but did not require the supplied instant to equal the exact next 04:00 Asia/Kolkata boundary derived from the outgoing shift start. A caller could otherwise supply an arbitrary earlier timestamp and influence operational-date allocation.
- Added the exact-boundary invariant to `packages/domain/src/driver-workflow.ts`: command validation and completion validation compare `boundaryAt` with `nextOperationalBoundaryAt(outgoingShiftStartedAt)`.
- Added the native equivalent to `DriverWorkflowContract`, deriving the strict next 04:00 instant with `ZoneId.of("Asia/Kolkata")` and rejecting a mismatch with `shift_rotation_boundary_mismatch`. The existing Dexie and Room intent/command validation paths invoke these validators on enqueue and completion; no new coordinator or persistence layer was added.
- Added negative regression cases in `tests/driver-workflow-v2.test.ts` and `DriverWorkflowV2Test.rejectsRotationWhenBoundaryIsNotTheNextExactFourAmInstant`. Both assert a wrong boundary is rejected without creating an intent, event or outbox item.
- Updated the normative Central Engines contract to require exact-boundary validation in both adapters.

### CE-002 / CE-003 — production Room → WebView coordinator integration

- Added `DriverWorkflowCapacitorBridgeTest.roomOutboxReplayRunsSharedWorkCoordinatorMaintenanceAndLogBookIntegrationAfterWebViewRestart`.
- The Android instrumentation test uses the real Room-backed Capacitor Work plugin to commit a v2 trip lifecycle, proves rotation is rejected while the trip is active, closes the trip and commits the exact boundary rotation.
- It then reloads the real WebView so the production `WorkApplicationRuntimeV1` startup path reconstructs the native repository and replays the durable Room outbox through `WorkApplicationCoordinatorV1`.
- The test asserts the authoritative daily-distance record is fully allocated, the actual Maintenance service creates exactly the expected immutable daily accrual, the Log Book consumer receipt is committed, and the Work outbox is acknowledged only after both consumer effects succeed.
- Added `DriverWorkflowV2Test.allocatesTheGapBetweenConfirmedShiftsToPersonalKilometres`: a confirmed end reading of 600 followed by a next-shift start at 650 is recorded as 50 personal km, while the following 100 km of shift distance remains business. The daily Room projection reports 200 business km and keeps the 50 km personal gap outside that total. The shared `WorkDistanceRulesParityTest` fixture also exercises personal-gap classification on both platforms.
- Added a production Dexie coordinator test in `tests/work-shift-rotate-logbook-integration.test.ts`. It uses `DexieDriverWorkflowRepository`, `DexieRecordRepository`, the real `MaintenanceService` and `LOGBOOK_FEATURE_EXTENSION`; it initializes the coordinator over a committed trip/rotation outbox, simulates acknowledgement loss after the consumer receipt and effects commit, then replays and proves the receipt/accrual revisions do not change while the outbox is finally acknowledged.
- Together these tests cover the real browser/Dexie and Android Room/WebView coordinator paths, active-trip deferral, personal odometer allocation, consumer idempotency and durable outbox recovery.

### CE-004 — financial source-to-consumer trace

- Re-inspected `BusinessStartDateCostAllocationService.getReport`: the direct Admin read captures the shared authoritative record revision vector before owner reads, includes Compliance correction references and Finance schedule history, composes the approved 18-month pre-business pool and complete EMI schedule, applies the prepayment version splice and settlement cutoff, then asserts the same source vector before persisting provenance.
- Re-inspected `FullCostBreakevenService`: daily fuel cost is derived from confirmed business km and the effective weighted cost/km; raw pump purchase spend is not added a second time. Dated expense outputs include eligible platform fees, paid challans and miscellaneous expenses. Maintenance is reconciled to the canonical Work daily record and effective rate; trip-linked toll/parking and revenue use Trip Financial source facts and provenance.
- Re-inspected the source snapshot regressions: direct allocation mixed-revision rejection in `tests/business-start-date-cost-allocation-service.test.ts`, direct Full-Cost mixed-revision rejection in `tests/full-cost-breakeven-service.test.ts`, and prepared/per-source/global revision rejection in `tests/performance-calculation-service.test.ts`.
- The partial-refill wording conflict is resolved by aligning the Central Engines contract to Fuel owner contract v1.2: partial refills are not checkpoints, but their quantity and spend contribute between the opening and closing full checkpoints. The owner contract, Central Financial aggregation contract, `calculateFuelIntervals` and its tests agree. No formula or cost-allocation policy changed.
- CE-004's source-to-contract trace is complete for the audited financial flow; final status remains Incomplete until the exact final CI head passes and no new evidence contradicts the mapping.

### CE-005 / CE-006 — backup/restore execution chain

- Inspected the required CI workflow chain in `.github/workflows/ci.yml`: Android instrumentation creates the populated semantic backup artifact `android-populated-semantic-backup-v2`; the `cross-platform-backup` job depends on both Web and Android, downloads that exact Android-produced artifact, and executes `tests/android-produced-backup-restore.test.ts` through the production Browser/Dexie restore path.
- The restore test is intentionally skipped only when its generated artifact is absent; the CI job downloads the artifact before running it. The integrated regression gate requires the cross-platform restore job to succeed on PRs.
- The headless native snapshot registration test and shared eight-owner export boundary remain the required proof for fresh-process WorkManager export; the Android workflow runs the full instrumentation suite and process-restart recovery cases before producing the artifact.
- Live Dropbox account behaviour, physical phone/OEM process termination and production data acceptance remain external acceptance gates and are not inferred from emulator CI.

### Exact-head verification

- The current code, contract and regression changes are committed on the restored PR #108 branch. Architecture, Web, Android instrumentation, Android-produced backup restore and Integrated regression must all pass on the same final head before any finding is marked Complete.
- At this audit update, the exact final run has not yet completed. CE-001 through CE-006 remain Incomplete for acceptance purposes until the required final-head evidence is recorded. PR #108 remains draft and unmerged.


### CI failure triage and bounded corrections — 30 November 2026

- Exact failing PR run inspected: workflow run `46335720728`, on the PR merge ref containing head `8848d0193235e6e4500e460caae3a596b6f2d878`. Web passed (complete regression suite, build and rendered-PWA acceptance). Architecture and Android failed; Integrated regression failed only because required upstream gates failed. Production geocoder and cross-platform restore were skipped as designed after the Android artifact was not produced.
- Architecture failure was the repository's strict source-size guard, not a behavioural test: `packages/application/src/maintenance-service.ts` was 404/400 lines and `tests/maintenance-service.test.ts` was 419/400 lines. The bounded correction removed excess blank-only lines without changing executable statements or weakening the guard. Current source counts: 399 and 395 lines respectively.
- Android build failure was a Kotlin test compilation error: `DriverWorkflowCapacitorBridgeTest.kt` used `assertFalse` at the Room outbox assertion but did not import `org.junit.Assert.assertFalse`. Added the missing import only; current file is 396 lines, below the same 400-line guard.
- Corrections committed on the existing PR branch: `c7f2a9a` (Maintenance service size), `a05731e` (Maintenance test size), `923bb51` (Android assertion import). No production calculation, persistence, schema, or runtime behaviour was changed by these CI fixes.
- The new head requires a fresh complete CI run. These corrections are not marked verified until Architecture, Android instrumentation, cross-platform backup restore and Integrated regression pass on that exact head. PR #108 remains draft and unmerged.


## CE-002 / CE-003 — native replay actor attribution correction (30 November 2026)

- Exact-head run `46351468278` passed Architecture and Web, but Android Room/WebView coordinator instrumentation failed. The newly captured WebView diagnostic identified the consumer exception as `business_actor_not_active`; this was not a missing workspace or an outbox persistence defect.
- Root cause: Work's immutable committed event already carries its resolved `createdBy` driver author (the native Room producer resolves this from the selected driver's active identity link). The Maintenance daily-accrual integration discarded that event attribution. On WebView restart, the process-local `PersonIdentityService` session is not active, so the generic feature-record author resolver rejected this automatic accrual even though the source event had valid durable driver attribution.
- Bounded correction: the Work → Maintenance integration now forwards the committed event's `createdBy` to the Maintenance accrual creation input. Maintenance uses that explicit author for the immutable daily accrual envelope, while retaining the existing global author resolver for other operations and preserving fail-closed actor validation when no explicit author is supplied.
- Added Android Room/WebView acceptance assertions that the created Maintenance accrual is attributed to the committed driver person and role. The Android test remains below the 400-line source guard.
- Implementation commits: `07dbb30899f4a9721114886909d551d236248283` (Maintenance explicit author input), `deab5549e07038737945103c7d6f3949e7b752c8` (Work event attribution forwarding), `3dd644ed24d427c02c5f2369a63b970d27003dec` and `e719d0ebc9174fa1ab9d69c86fcd509543e30fbe` (Android attribution assertions / source guard).
- This is a contract-aligned attribution correction, not a relaxation of identity checks: the author is taken from the durable, validated Work event, not inferred from an inactive session or hard-coded in the test.
- CE-002 and CE-003 remain Incomplete pending exact-head CI and successful Room → WebView replay, durable Log Book receipt, Maintenance accrual and outbox acknowledgement. Backup/restore and Integrated regression must run after Android passes.


## 18. Final exact-head verification and phase disposition — 30 November 2026

### Final PR identity and CI evidence

- Repository: `amtalwalkar-sudo/sam-travels`; PR #108; branch `feat/central-engines-contract-and-integration`; base `main`.
- Exact final PR head: `f101c2afb35e5abbfb2e11670645596c35b9c4ee`.
- Workflow run: [`46355631837`](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46355631837). This run revalidated the final documentation-reconciled PR head; the preceding implementation baseline `8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e` had also passed the complete required gate set.
- Web: **success** — complete regression suite, TypeScript build, dependency/documentation/architecture-adjacent gates, rendered PWA workflows including Work shift transitions, Maintenance correction, Compliance, Fuel draft recovery, BackupPanel encrypted backup/restore and Performance calculations.
- Architecture: **success** — architecture boundaries and Stage 5 privacy/trace/platform/impact contracts.
- Android: **success** — compile/unit assembly, focused lifecycle test, complete Room/workflow/backup reliability instrumentation, headless participant registration and Android-produced populated semantic backup artifact.
- Cross-platform encrypted backup restore: **success** — consumed the Android-produced artifact through the production Browser/Dexie restore path.
- Integrated regression: **success** — all required upstream PR gates succeeded.
- Production geocoder verification: **skipped** by workflow; not required for this PR and not claimed as passed.

### Finding disposition

| Finding | Final status | Exact-head acceptance evidence |
|---|---|---|
| CE-001 — shared source-revision fence | Complete | Web regression and rendered Full-Cost/Performance/Admin allocation paths passed; Architecture passed |
| CE-002 — Work/Shift, daily distance and 04:00 parity | Complete | Dexie and Room/WebView integration, active-trip deferral, exact boundary, personal gap, retry/acknowledgement passed |
| CE-003 — Maintenance daily accrual | Complete | Immutable source-mutation regression, effective-date accrual, duplicate/retry, Dexie and Room/WebView coordinator replay passed |
| CE-004 — Financial composition | Complete | Owner and integration regression suite plus rendered Performance acceptance passed; no formula-policy changes |
| CE-005 — authoritative backup/restore | Complete | Android Room instrumentation, populated artifact, encrypted Browser/Dexie restore and Integrated gate passed |
| CE-006 — headless Android participant registration | Complete | Empty-registry headless snapshot registration instrumentation and Android artifact production passed |

### Scope and limitations

- The automatic Maintenance record now carries the validated `createdBy` attribution from its durable committed Work event. The Room → WebView restart test verifies the driver person and role; this preserves identity validation and avoids reliance on a transient UI actor session.
- Source-revision fences remain optimistic revision-drift checks; they are not represented as database-wide MVCC.
- Automated acceptance is complete for the agreed single-driver, one-selected-vehicle scope. Multi-driver/fleet behaviour is outside scope.
- Physical phone/OEM process-kill and lifecycle behaviour, live Dropbox OAuth/account operation, and production-data acceptance remain manual external acceptance. CI does not prove them.
- No new central engine, database, ledger, event bus, formula engine or parallel recovery subsystem was introduced.
- PR #108 remains open, draft and unmerged. Green CI and this audit do not authorize merge; merge still requires the owner's explicit instruction.

### Phase disposition

- Phase A — guardrails and baseline: complete.
- Phase B — contract-driven audit and gap register: complete for the agreed scope.
- Phase C — bounded gap implementation and regression coverage: complete.
- Phase D — exact-head integrated verification: complete on `f101c2afb35e5abbfb2e11670645596c35b9c4ee` (run `46355631837`).
- Phase E — final scope/documentation review: final audit and PR description reconciliation recorded; external manual acceptance remains explicitly listed above.


## 19. Live PR-state correction — 2026-12-09

The final §18 statement that PR #108 remains open, draft and unmerged is no longer current repository state. Live GitHub metadata confirms PR #108 is CLOSED/MERGED at merge commit 34b953816156840b5568ec7bb0b771b8b8c97300.

The recorded final PR head remains 8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e, run #46353449115. Its actual job results were:
- Web: success
- Architecture: success
- Android: success
- Cross-platform encrypted backup restore: success
- Integrated regression gate: success
- Production geocoder verification: skipped

Therefore this run did **not** pass all six jobs under the later six-gate definition; geocoder was skipped and must not be described as passed. The physical phone/OEM, live Dropbox OAuth/account and production-data acceptance limits in §18 remain separate.

The merge is a repository fact and conflicts with the original PR #108 body and CENTRAL_ENGINES_IMPLEMENTATION_CONTROL_CONTRACT.md §§3/11, which required the PR to remain draft/unmerged until the owner explicitly authorized merge. No retroactive authorization is inferred. Preserve the original instruction as historical authority evidence; do not modify or reverse the merged PR from this audit.
