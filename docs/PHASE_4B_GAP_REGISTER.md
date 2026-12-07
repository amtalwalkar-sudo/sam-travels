# Phase 4B — Consolidated Gap Register

**Audit baseline:** PR #119 exact head `14e42f8d17c56206e184f3c43e7d789983741dbd`  
**Latest fully validated implementation checkpoint:** [run #47721441126](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47721441126) — all six required jobs passed on exact head `d997db8d8e233c8e0024a1283de64a2ecc08a5f5`. A follow-on inventory-to-feature-migration cross-check is now committed as `ff9c90e363a5d33d2bdfee36cd780b08eef2df85`; its CI validation is pending.  
**Status:** Batch 1 audit baseline recorded; Phase 4B remains open.  
**Authority:** [Conformance Matrix](PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md), [Execution Plan and Scope Guardrails](PHASE_4B_EXECUTION_AND_SCOPE_GUARDRAILS.md), and normative owner contracts.

This register consolidates the currently documented gaps. It is deliberately conservative: an item is not marked closed merely because a related test exists or the latest CI checkpoint is green. Each item must be rechecked against production source and updated with commit/test evidence as it is completed.

## Gap register

| Group | Existing owner / evidence baseline | Remaining gap to close | Batch / disposition |
|---|---|---|---|
| 1. Authoritative store and boundary | Browser persistence adapters; Android `RoomStorePlugin.kt`; `LOCAL_PERSISTENCE_CONTRACT.md`; TS architecture checker and Kotlin boundary tests | Re-audit every production write path, including WebView and overlay entry points, and map each write to its authoritative repository/transaction owner. Identify and prove no bypass or competing source of truth remains. | Batch 1 audit, then Batch 2 fixes if an in-scope bypass is found |
| 2. Atomic durability | Browser `driver-workflow.ts` failure-injection/reopen tests; Room workflow failure/reopen tests; cancellation-fee side-record rollback test | Inventory every feature-specific multi-record transaction and inject failure at each independently persisted side-record write where partial commit is possible. Verify after close/reopen that no partial business state survives. | Batch 2 — software gap |
| 3. Idempotency, stale revisions and concurrency | Browser and Room queue races, simultaneous duplicate completion, durable conflict evidence | Add/verify receiver-side outbox replay acknowledgement and prove duplicate delivery/retry cannot duplicate downstream effects or incorrectly acknowledge an uncommitted effect. Map other feature outboxes only where they share this contract. | Batch 2 — software gap |
| 4. Startup, resume and interruption | Browser recovery lifecycle; Android process restart and overlay recovery; native backup startup recovery | Complete production-path inventory for startup/resume/process interruption/reboot and verify each persisted pending operation recovers safely. Keep physical OS/OEM process-kill behavior separate from emulator/CI evidence. | Batch 2 software evidence; physical-device/OEM remains manual |
| 5. Event-scoped GPS | Browser event location provider; native GPS bridge; workflow and fuel location policy tests | Prove every location-required event obtains its own event-scoped fix and does not reuse a stale fix from another event. Cover permission denied, unavailable, timeout and retry semantics. Physical permission/OS behavior remains manual confirmation. | Batch 2 — software gap plus manual limitation |
| 6. UTC time and 04:00 operational date | Driver workflow contract; operational truth parity and browser/native date regressions | Explicitly test clock changes, app downtime across 04:00 Asia/Kolkata, timezone/UTC boundaries and exactly one logical shift rotation. Verify browser and Room derive the same operational date from the shared contract. | Batch 2 — software gap |
| 7. Offline-first and network gateway | Network access contract; browser network tests; Android offline-first persistence; backup worker retry tests | Audit every app-initiated network call against the shared gateway contract. Prove retry/replay ordering, offline persistence, duplicate safety and that no feature bypasses the approved gateway. | Batch 2 — software gap |
| 8. PWA/native overlay parity | Browser workflow parity; Room cross-surface event parity and interruption tests | Build a supported-command/state/revision coverage map. For each supported command, compare committed business outcome and revision across PWA and overlay, including pending/final state and interruption/retry. | Batch 2 — software gap |
| 9. Feature registration and compatibility | Form definition inventory; feature discovery/activation/compatibility tests; native participant discovery; browser migration tests | Generate one deterministic cross-reference linking feature registration, schema/version, migration owner, persisted record schema, backup participant and restore validator. Fail closed for missing, duplicate or orphan mappings. | Batch 3 — software gap |
| 10. Backup participant discovery and safe restore | Browser Dexie table fail-closed inventory; native Room participant/table discovery; Kotlin and browser exact 11-owner manifest assertions; finance canonicalization; native restore coordinator process-reopen rollback test; browser authenticated restore/checkpoint recovery tests | Owner inventory is asserted independently on both runtimes. Browser and Room semantic fixture validator parity and production restore rollback tests exist, but coverage still needs an explicit per-participant map showing which side-record validators and rollback scenarios exercise each owner. The new migration/registration cross-check awaits CI validation. | Batch 3 — partial implementation; software gap remains |
| 11. Diagnostics privacy and non-interference | Browser diagnostics retention/redaction/failure isolation; Android SharedPreferences failure-isolation test | Trace every diagnostics entry point end to end. Prove bounded retention, redaction of tokens/coordinates/payloads, non-blocking writes and failure isolation consistently across all producers and readers. | Batch 4 — software gap |
| 12. TS/Kotlin architecture enforcement | TS architecture checker and Kotlin PSI positive/negative fixtures; latest architecture CI passed | Re-audit that enforcement covers the actual prohibited imports/declarations and all owning adapters. Preserve negative fixtures and run architecture gate on every final candidate head. | Batch 4 — checkpoint passed; ongoing regression gate |
| 13. Migration and backup compatibility | Browser declared v1/v2/v3/v4 to v6 migrations (`tests/storage-migrations.test.ts`); Room v1/v2 to v3 migration/rollback tests; backup crypto/interoperability tests; new feature-contract schema/migration/participant inventory assertion (`tests/canonical-backup-participant-inventory.test.ts`, CI pending) | Complete interrupted-upgrade/retry proof for every declared browser source schema and remaining applicable Room paths; link persisted record schema and concrete migration implementations into the inventory. | Batch 3 — partial inventory implementation; software gap |
| 14. Full required regression | Six required jobs all passed on exact checkpoint head in run #47717865696 | Keep this group open until all Phase 4B implementation is frozen and all six gates pass on the eventual final SHA. Any later commit invalidates the final-head claim and requires a new full run. | Final freeze — release gate, not a new feature |
| 15. Native overlay ergonomics and parity | Emulator presentation, recovery and gesture tests | Verify supported overlay states and form actions in CI/emulator; separately record physical-device/OEM touch targets, safe areas, IME and OS behavior. Do not represent emulator coverage as device acceptance. | Batch 4 software evidence; physical-device/OEM remains manual |
| 16. Form schema, lifecycle and cross-runtime conformance | 19 canonical form definitions; browser persistent draft/reopen/save-submit tests; native Admin form acceptance for a subset | Produce a per-form 19-ID map covering native overlay availability, draft persistence/reopen, save/submit action, authoritative Room owner and browser/native parity. Include the loan settlement path. Shared lifecycle tests may be reused, but every form requires explicit evidence. | Batch 4 — software gap |

## Batch 3 — participant restore evidence map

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

- The owner/feature/validator contract is checked on both runtimes; the browser test now also derives the expected owner manifest from the complete feature catalogue and records each feature schema version and migration chain.
- Browser Dexie upgrade coverage explicitly exercises source schemas v1, v2, v3 and v4 to current v6, plus future-version fail-closed behavior. Room migration coverage and rollback must still be checked against every declared source version and retry boundary.
- The current shared restore tests prove rollback for interrupted replacement, but they do not independently inject failure into each owner adapter. The owner map above shows which validators are exercised; a missing owner-specific semantic/relationship assertion remains open if the adapter's test does not prove it.
- Persisted record-envelope schema and concrete migration implementation ownership are not yet included in the generated feature inventory. Do not close groups 9, 10 or 13 until those links and all applicable migration retry/rollback cases are proven.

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

