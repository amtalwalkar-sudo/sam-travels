# Phase 4B — Consolidated Gap Register

**Historical Batch 2 candidate:** PR #120 branch `feature/phase4b-batch2-durability-parity`, stacked on Batch 3 closeout head `7f23642d40ff7cfd1a4d21f264e00e314305a2f5` from PR #119. PR #120 is now merged; see the 2026-12-09 live-state reconciliation below.  
**Batch 2 plan:** [Phase 4B Batch 2 Execution Plan](PHASE_4B_BATCH_2_EXECUTION_PLAN.md).  
**Prior Batch 3 evidence:** inventory reconciliation `6fade10be9afbbec65331aa04f225d6f07e7f99b`; browser upgrade abort/retry test `3c8b9b21089d6bbbecff13f2a1d374e5ebabd276` (assertion hardening `947f756d2b460f6cce39b6518ba971dd2946d746`).  
**Status:** Batch 3 is closed on its exact-head six-gate CI run. Batch 2 is now active; its assigned Groups 1–8 remain open pending production-path audit and evidence. Batch 4 remains untouched. Phase 4B remains open.  
**Authority:** [Conformance Matrix](PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md), [Execution Plan and Scope Guardrails](PHASE_4B_EXECUTION_AND_SCOPE_GUARDRAILS.md), and normative owner contracts.

This register consolidates the currently documented gaps. It is deliberately conservative: an item is not marked closed merely because a related test exists or the latest CI checkpoint is green. Each item must be rechecked against production source and updated with commit/test evidence as it is completed.

## Gap register

| Group | Existing owner / evidence baseline | Remaining gap to close | Batch / disposition |
|---|---|---|---|
| 1. Authoritative store and boundary | Browser persistence adapters; Android `RoomStorePlugin.kt`; `LOCAL_PERSISTENCE_CONTRACT.md`; TS architecture checker and Kotlin boundary tests | Re-audit every production write path, including WebView and overlay entry points, and map each write to its authoritative repository/transaction owner. Identify and prove no bypass or competing source of truth remains. | Batch 1 audit, then Batch 2 fixes if an in-scope bypass is found |
| 2. Atomic durability | Browser `tests/transaction-recovery-guarantees.test.ts`; new `tests/driver-workflow-side-record-atomicity.test.ts` covers selected-driver lock, completed-ride obligation, cancellation-fee obligation and daily-distance projection write failures with IndexedDB close/reopen assertions (passed in PR #120 final six-gate run #47749925462 on `a5b2880…`); Room `DriverWorkflowAtomicFailureTest.kt` covers event/state/intent/outbox and selected-driver lock rollback; cancellation-fee submission side-record rollback is covered by `DriverCancellationFeeStoreTest.cancellationFeeSubmissionSideRecordFailuresRollbackAcrossRoomReopen`. | Map the remaining feature-owned multi-record transactions; add targeted failure injection where a separately persisted side record can otherwise survive a failed parent operation. Keep existing Room and browser transaction boundaries authoritative. | Batch 2 — partial; selected browser side-record suite passed on PR #120 final head; remaining distinct feature-owned multi-record transaction classes still require inventory |
| 3. Idempotency, stale revisions and concurrency | Browser and Room queue races, simultaneous duplicate completion, durable conflict evidence; `tests/work-event-consumer-receipt.test.ts` now covers lost producer acknowledgement replay, payload identity conflict, and downstream-effect failure with safe retry; `tests/work-shift-rotate-logbook-integration.test.ts` exercises the production Dexie → Maintenance/Log Book receipt → producer acknowledgement path. | Receiver acknowledgement ordering and sequential lost-ack/failure recovery have direct evidence. The simultaneous duplicate receiver-delivery and production coordinator replay-race assertions are now present and passed on PR #120 heads `9b5ab40…` (run #47747077201) and `a5b2880…` (final run #47749925462). No remaining named Group 3 gap is open in the current evidence; audit another outbox only if a distinct production owner is identified. | Batch 2 — Group 3 software acceptance complete on exact PR #120 head; Batch 2 remains open for its other assigned groups |
| 4. Startup, resume and interruption | Browser recovery lifecycle; Android process restart and overlay recovery; native backup startup recovery | Complete production-path inventory for startup/resume/process interruption/reboot and verify each persisted pending operation recovers safely. Keep physical OS/OEM process-kill behavior separate from emulator/CI evidence. | Batch 2 software evidence; physical-device/OEM remains manual |
| 5. Event-scoped GPS | Browser event location provider; native GPS bridge; workflow and fuel location policy tests | Prove every location-required event obtains its own event-scoped fix and does not reuse a stale fix from another event. Cover permission denied, unavailable, timeout and retry semantics. Physical permission/OS behavior remains manual confirmation. | Batch 2 — software gap plus manual limitation |
| 6. UTC time and 04:00 operational date | Driver workflow contract; operational truth parity and browser/native date regressions | Explicitly test clock changes, app downtime across 04:00 Asia/Kolkata, timezone/UTC boundaries and exactly one logical shift rotation. Verify browser and Room derive the same operational date from the shared contract. | Batch 2 — software gap |
| 7. Offline-first and network gateway | Network access contract; browser network tests; Android offline-first persistence; backup worker retry tests | Audit every app-initiated network call against the shared gateway contract. Prove retry/replay ordering, offline persistence, duplicate safety and that no feature bypasses the approved gateway. | Batch 2 — software gap |
| 8. PWA/native overlay parity | Browser workflow parity; Room cross-surface event parity and interruption tests | Build a supported-command/state/revision coverage map. For each supported command, compare committed business outcome and revision across PWA and overlay, including pending/final state and interruption/retry. | Batch 2 — software gap |
| 9. Feature registration and compatibility | `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json`; `tests/canonical-backup-participant-inventory.test.ts`; `NativeBackupCoverageTest.discoversFeatureTables`; `NativeBackupManifestCompatibilityTest.canonicalInterchangeManifestFailsClosedForOmittedFeatureRows` | Inventory maps all 11 persistent features to schema/migration, record validators, backup participant/snapshot version and restore validator; registry cross-check asserts exact equality. Browser schema declarations and Room migrations/snapshots are also source-checked. Implementation evidence is complete; final six-gate run #47749925462 validates exact head `a5b2880…`. | Batch 3 — implementation complete; PR #119/#120 merged; final CI passed |
| 10. Backup participant discovery and safe restore | Owner-specific browser/native participant and semantic restore tests for all 11 canonical owners, checked in `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json`; shared browser and Room production rollback tests listed in that inventory | All 11 owners have exact named semantic/round-trip evidence. Browser and Room restore replace owner data through a single shared database transaction; injected browser interrupted-write/rollback tests and Room injected replacement/production coordinator rollback tests exercise that common production transaction boundary. Owner-specific tests separately prove each adapter's serialization, restore and relationship semantics. No independent transaction is claimed for each adapter; the common transaction is the atomicity owner. | Batch 3 — implementation evidence complete; final CI passed on PR #120 exact head `a5b2880…` (run #47749925462) |
| 11. Diagnostics privacy and non-interference | Browser diagnostics retention/redaction/failure isolation; Android SharedPreferences failure-isolation test | Trace every diagnostics entry point end to end. Prove bounded retention, redaction of tokens/coordinates/payloads, non-blocking writes and failure isolation consistently across all producers and readers. | Batch 4 — software gap |
| 12. TS/Kotlin architecture enforcement | TS architecture checker and Kotlin PSI positive/negative fixtures; latest architecture CI passed | Re-audit that enforcement covers the actual prohibited imports/declarations and all owning adapters. Preserve negative fixtures and run architecture gate on every final candidate head. | Batch 4 — checkpoint passed; ongoing regression gate |
| 13. Migration and backup compatibility | `tests/storage-migrations.test.ts`; `LocalDatabaseMigrationTest.kt`; checked-in ownership inventory and registry cross-check | Room v1→v2 and v2→v3 both inject migration failure, verify rollback, then retry through production migrations. Browser now injects an upgrade callback failure during v4→v6, verifies IndexedDB remains at v4 with original records and vault data intact, then retries through the production Dexie schema and verifies v6. Existing v1/v2/v3/v4→v6 preservation and future-version rejection remain covered. | Batch 3 — implementation evidence complete; final CI passed on PR #120 exact head `a5b2880…` (run #47749925462) |
| 14. Full required regression | Six required jobs all passed on exact checkpoint head in run #47717865696 | Keep this group open until all Phase 4B implementation is frozen and all six gates pass on the eventual final SHA. Any later commit invalidates the final-head claim and requires a new full run. | Final freeze — release gate, not a new feature |
| 15. Native overlay ergonomics and parity | Emulator presentation, recovery and gesture tests | Verify supported overlay states and form actions in CI/emulator; separately record physical-device/OEM touch targets, safe areas, IME and OS behavior. Do not represent emulator coverage as device acceptance. | Batch 4 software evidence; physical-device/OEM remains manual |
| 16. Form schema, lifecycle and cross-runtime conformance | 19 canonical form definitions; browser persistent draft/reopen/save-submit tests; native Admin form acceptance for a subset | Produce a per-form 19-ID map covering native overlay availability, draft persistence/reopen, save/submit action, authoritative Room owner and browser/native parity. Include the loan settlement path. Shared lifecycle tests may be reused, but every form requires explicit evidence. | Batch 4 — software gap |

## Batch 3 — participant restore evidence map

**Batch 3 disposition:** implementation work for Groups 9, 10 and 13 is complete on the current branch candidate. The final freeze remains pending all six CI gates on the exact documentation-and-test head. This closes Batch 3 only; it does not close Phase 4B or authorize Batch 2, Batch 4, Phase 5, or a PR merge.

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

- The checked-in `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json` now records both TypeScript and Kotlin record-envelope owners, backup snapshot schema, browser/Room database versions, Room migration chain/schema snapshots, and all 11 feature → record-schema owner/validator → feature migration → backup participant/snapshot → restore-validator mappings. `tests/canonical-backup-participant-inventory.test.ts` compares it against `registerFeatures`/`registerBackupParticipants` and source owners; final-head CI is still required.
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

- PR: #120 (`feature/phase4b-batch2-durability-parity`), still draft and unmerged.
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


## Current merged-scope supersession — Fuel historical maturation — 2026-12-09

The earlier Explicit non-goals sentence “Fuel historical backfill remains deferred” is a historical Phase 4B scope boundary and is no longer the current implementation status. The owner-authorized Fuel historical maturation slice was implemented and merged in PR #116 at 3f014e616b816356d6fc975d671e2c4c9e4714ec. Its PR head passed all six required CI jobs in run #47583590255. The exact implementation includes full-to-full interval-to-daily-kilometre projection, Full-Cost integration, correction/reversal/retry regressions, rendered readiness, browser encrypted restore recomputation and canonical Browser–Room parity. Do not continue to report Fuel historical backfill as deferred or use the old non-goal to exclude the merged functionality.

This supersession does not authorize additional Fuel scope. Fuel GPS retry parity (WPR-0074) and Fuel screen location-status feedback (WPR-0100) remain separate open requirements; physical phone/OEM acceptance remains a separate manual gate. Preserve the historical non-goal wording above as a dated scope snapshot, not as the current status.

## Current merged PR and group-status reconciliation — 2026-12-09

- PR #119 is CLOSED/MERGED at `12605d7a2b3e51debdf9e0b4d46ffc568fbc0cd2`; its exact head `7f23642d40ff7cfd1a4d21f264e00e314305a2f5` passed all six required jobs in run #47738000078.
- PR #120 is CLOSED/MERGED at `a06df8970375b0270198c6280f4ff7b0bf24d971`; its exact head `a5b2880700e985f0e58b94daa400f11e86136cd7` passed all six required jobs in run #47749925462.
- Group 2's named browser side-record failure-injection suite is validated; Group 2 remains partial because the remaining distinct feature-owned multi-record transaction classes still need inventory and targeted failure injection only where a separate partial-commit window exists.
- Group 3's simultaneous duplicate receiver-delivery and production coordinator replay-race assertions passed; the previous open-gap wording is superseded. Batch 2 remains open for Groups 1, 2 and 4–8.
- Groups 9, 10 and 13 are complete at their defined Batch 3 scope. Group 10 uses per-owner semantic/round-trip evidence for all 11 owners plus shared Browser/Room production rollback-boundary tests. A separate rollback injection for every adapter is not required because the approved transaction boundary is shared; do not invent one transaction per owner.
- Group 10 closure does not close the separate integrated all-owner populated cross-runtime graph limitation under WPR-0056/G-16. The seven-domain semantic fixture remains bounded and must not be described as an all-11-owner integrated graph.
- Batch 3 is complete. Phase 4B remains open: Groups 1, 2, 4–8 (Batch 2) and Groups 11, 15 and 16 (Batch 4) remain open; Group 14 remains the final exact-head release gate. No Phase 5 authorization is inferred.
- Earlier draft/unmerged statements for PR #119/#120 in the execution records are historical and superseded by live merge metadata. This reconciliation does not infer retroactive authorization or authorize a new merge.