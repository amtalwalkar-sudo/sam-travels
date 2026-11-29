# Central Engines — Contract-Driven Implementation Audit

**Document ID:** ST-CENTRAL-ENGINES-AUDIT-PR108  
**Status:** In progress — initial production-path inspection recorded; not a completion report  
**Inspected PR head:** `9cd440a25bea86f32d00c79ed828965c0817882c`  
**Governing contracts:** [Central Engines and End-to-End Data Flow](CENTRAL_ENGINES_AND_END_TO_END_DATA_FLOW_CONTRACT.md) and [Central Engines Implementation Control](CENTRAL_ENGINES_IMPLEMENTATION_CONTROL_CONTRACT.md)  
**Delivery:** PR #108 only

## 1. Audit boundary

This is an evidence snapshot for the first implementation-audit pass. It records source paths and tests actually inspected at the stated PR head. It does not claim that every central engine, backup participant, native path or downstream consumer has been exhaustively audited.

No new engine or architecture layer is proposed by this pass. No implementation change beyond the already present PR #108 snapshot-boundary correction is authorized by this audit snapshot. Findings marked Incomplete remain open for deeper inspection and acceptance proof.

## 2. Initial findings

### CE-001 — Shared source-revision fence for Performance and Full-Cost Breakeven

**Status: Complete for the inspected optimistic record-revision fence; broader snapshot/isolation acceptance remains open.**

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

**Inspected regression evidence:**
- `tests/performance-calculation-service.test.ts`: cross-source mutation during calculation is rejected; restore-control/timeline sidecar churn is ignored while a business-record revision remains fenced.
- `tests/full-cost-breakeven-service.test.ts`: direct Full-Cost source projection and calculation integration, including authoritative daily Work distance, Maintenance reconciliation, expense provenance and completeness cases.

**Remaining verification:** Confirm exact coverage of direct Full-Cost repository mutation during read, source adapter snapshot preparation/release lifecycle, and the same guarantees under production composition on both runtimes. Do not describe the optimistic fence as strict transactional isolation.

### CE-002 — Work/Shift command, daily-distance and 04:00 boundary transaction parity

**Status: Incomplete — matching production mechanisms inspected; full Android/browser parity and active-trip acceptance matrix still requires test-to-code trace.**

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

**Remaining verification:** Trace the exact Android instrumentation counterparts and shared fixtures for active-trip boundary deferral, retry after interruption, duplicate command replay, cross-store rollback, and personal odometer-gap treatment. Confirm the Work-to-Maintenance event consumer is wired in each runtime and does not accrue an unallocated day. Do not mark this finding Complete until those assertions are tied to production call paths.

### CE-003 — Maintenance daily accrual consumes only fully allocated Work distance

**Status: Incomplete — owner and integration validation inspected; full runtime wiring and Room parity not yet established.**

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

**Remaining verification:** Inspect the full Maintenance accrual command's idempotency key and transaction boundary, effective-rate snapshot, correction/replay handling, browser and Android event consumers, backup validation and end-to-end test coverage. Keep any gap narrow; do not create a new Maintenance engine.

### CE-004 — Business Expenses, Finance/Compliance allocation and Performance composition

**Status: Incomplete — public owner services and composition inspected; full rule-by-rule and correction lineage audit remains.**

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
- `tests/performance-fixed-cost-allocation-adapter.test.ts`
- `tests/performance-operating-cost-adapter.test.ts`
- `tests/full-cost-breakeven-service.test.ts`

**Remaining verification:** Audit each approved Finance, Compliance, fuel, expense and Performance owner rule against actual service outputs, including corrections, schedule versions, effective dates, pre-business recovery and no-double-counting. Verify production composition is the only path used by screens and all consumers. Do not alter formulas or policy to simplify the wiring.

### CE-005 — Backup/restore coverage for authoritative records and operational history

**Status: Incomplete — native and browser foundations/validators inspected; full participant registry and restore lifecycle not yet traced.**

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

**Remaining verification:** Trace all backup participants and registration/coverage checks, native Room export/import and encrypted restore, browser/Room canonical snapshot parity, validator ordering, checkpoint rollback and outbox replay after restore. Verify that no authoritative record/table is omitted. CI/mocked tests do not establish live Dropbox OAuth or physical-device acceptance.

## 3. Explicitly not yet closed

The following are not claimed complete by this first pass:

1. Full end-to-end inventory of every engine and every production consumer.
2. Exact Android instrumentation coverage for Work/Shift 04:00 boundary, active-trip deferral and retry/recovery.
3. Maintenance event-consumer wiring and idempotent accrual proof on both runtimes.
4. Full Finance/Compliance/Fuel/business-expense policy-to-code conformance.
5. Full backup participant registry, Room export/restore, browser restore and cross-runtime semantic proof.
6. Production screen entry points and composition-root verification for all relevant calculations.
7. Full integrated CI status on the exact current PR head after the guardrail/audit commits.
8. Physical phone/OEM, live Dropbox/account and production-data acceptance where required by owner contracts.

## 4. Next bounded audit actions

1. Finish trace of Android Work/Shift instrumentation tests and the matching browser parity fixture.
2. Trace Work event → Maintenance accrual coordinator in browser and Android, including retry and idempotency.
3. Trace the complete backup participant registration and restore pipeline, then map every authoritative record family.
4. Inspect source-owner correction/effective-date tests for Fuel, Expenses, Finance, Compliance and Maintenance.
5. Inspect production composition and screen consumers to confirm they use only approved application capabilities.
6. Update each finding with exact source/test evidence and close only when the implementation control contract's evidence requirements are met.

No additional engine, layer, database, ledger or framework is recommended by this initial pass. Any proposed architecture change must satisfy the new implementation-control contract's engine-creation gate and receive owner approval.
