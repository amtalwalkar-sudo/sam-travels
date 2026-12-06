# Phase 4B — Shared Foundation Conformance Matrix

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
| 1 | Authoritative store and boundary | `LOCAL_PERSISTENCE_CONTRACT.md`; browser persistence adapters; `RoomStorePlugin.kt`; `scripts/check-architecture.mjs`; `KotlinArchitectureBoundaryTest.kt` | **Re-audit required** — prove every production write path, including Android WebView and overlay, against the exact current source |
| 2 | Atomic durability at every commit window | `tests/transaction-recovery-guarantees.test.ts`; `DriverWorkflowAtomicFailureTest.kt`; `RoomFeatureRecordOperationReceiptRecoveryTest.kt` | **Partial** — map each interruption point to the production Room and IndexedDB transaction boundary |
| 3 | Idempotency, stale revisions and concurrency | `tests/transaction-recovery-guarantees.test.ts`; `DriverWorkflowOutboxTest.kt`; `DriverWorkflowStaleWriteInterleavingTest.kt`; `DriverWorkflowConflictEvidenceTest.kt` | **Partial** — verify duplicate delivery and cross-surface races at the durable receiver boundary |
| 4 | Startup, resume, process interruption and reboot recovery | `tests/recovery-lifecycle.test.ts`; `DriverWorkflowProcessRestartTest.kt`; `DriverOverlayServiceRecoveryPresentationTest.kt`; `NativeBackupStartupRecoveryTest.kt` | **Partial** — CI/emulator evidence is distinct from physical OS/OEM acceptance |
| 5 | Event-scoped GPS and permission/OS outcomes | `tests/browser-event-location-provider.test.ts`; `DriverWorkflowNativeGpsBridgeAcceptanceTest.kt`; `DriverWorkflowV2Test.kt`; `FuelLocationCapturePolicyTest.kt` | **Partial** — verify each required event uses a distinct fix and preserve physical-device permission/availability limitations |
| 6 | UTC time integrity and 04:00 Asia/Kolkata operational date | `DRIVER_WORKFLOW_CONTRACT.md`; `OperationalTruthContractParityTest.kt`; `DriverWorkflowV2Test.kt`; browser operational-date regressions | **Partial** — explicitly map clock changes, app downtime across 04:00 and single logical-shift rotation |
| 7 | Offline-first work and shared network gateway | `NETWORK_ACCESS_CONTRACT.md`; `tests/network.test.ts`; `OfflineFirstWorkPersistenceTest.kt`; backup worker policy/retry tests | **Partial** — audit every app-initiated network call and retry/replay ordering |
| 8 | PWA/native overlay business and revision parity | `tests/driver-workflow-parity.test.ts`; `DriverWorkflowCrossSurfaceEventParityTest.kt`; `DriverWorkflowParityInterruptionTest.kt`; shared Room parity fixtures | **Partial** — verify all supported commands and pending/final states against the same committed revision |
| 9 | Feature registration, versions, dependencies and migrations | `tests/feature-contracts.test.ts`; `tests/feature-activation.test.ts`; `tests/feature-discovery.test.ts`; `tests/feature-extension.test.ts`; `tests/feature-compatibility.test.ts` | **Partial** — reconcile every persistent feature manifest with its migration, backup participant and restore validator |
| 10 | Complete backup participant discovery and safe restore | `tests/semantic-backup-lifecycle-fixture.test.ts`; `tests/semantic-backup-lifecycle-fixture-validator-parity.test.ts`; `tests/backup-restore-failure-recovery.test.ts`; Android native backup/restore instrumentation | **Partial** — prove no persistent feature is omitted on either runtime and preserve rollback/source data on failure |
| 11 | Bounded, private, non-blocking diagnostics | `tests/local-diagnostics.test.ts`; `LocalDiagnosticsTest.kt`; `packages/core/src/diagnostics.ts` | **Partial** — trace each durable failure/recovery boundary to redaction, retention and non-interference evidence |
| 12 | TypeScript and Kotlin architecture enforcement | `scripts/check-architecture.mjs`; `tests/architecture-import-parser.test.ts`; `tests/architecture-import-policy.test.ts`; `KotlinArchitectureBoundaryTest.kt` | **In progress** — this branch adds Kotlin PSI negative/positive fixtures for platform imports, Room/Capacitor declarations and bypass detection |
| 13 | Migration and backup compatibility | `LocalDatabaseMigrationTest.kt`; `tests/feature-extension-upgrade-coordinator.test.ts`; `tests/backup-crypto.test.ts`; V1/V2 backup fixtures and interoperability tests | **Partial** — enumerate every supported prior schema/contract fixture and verify stable identities and timestamps |
| 14 | Full regression with required gates | `.github/workflows/ci.yml`: Architecture, Web/PWA, Android Room/workflow, production geocoder, cross-platform encrypted restore and integrated regression | **Baseline green** — Phase 4 PR #118 exact head passed run [#47685812342](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47685812342); Phase 4B changes require a new exact-head run |
| 15 | Native overlay form ergonomics and parity | `DriverOverlayServicePresentationTest.kt`; `DriverOverlayServiceRecoveryPresentationTest.kt`; `DriverTripFinancialPanelPresentationTest.kt`; `DriverOverlayBoundsGestures.kt` | **Partial** — emulator coverage does not certify physical-device/OEM touch, safe-area or IME behavior |
| 16 | Form schema, lifecycle and cross-runtime conformance | `tests/form-definition-conformance.test.ts`; `tests/form-definition-inventory.test.ts`; `tests/shared-form-runtime.test.ts`; `tests/shared-form-runtime-recovery.test.ts`; Stage 5 CI gate | **Partial** — map every registered form's action, validation, recovery, retry, migration and PWA/native parity |

## Phase 4B implementation slice started

The first code slice strengthens the Kotlin architecture guard using compiler PSI rather than text-only matching:

- Positive/negative fixtures distinguish platform-neutral Kotlin imports from Android/Room/Capacitor/Dropbox/Java-I/O dependencies.
- Room declarations are constrained to `LocalDatabase.kt`; Capacitor bridge methods are constrained to `*Plugin.kt` adapters.
- The tests use Kotlin PSI tree annotation collection and import directives so comments and string literals cannot spoof those checks. The declaration fixture explicitly proves that Room and Capacitor annotations are rejected outside their owning adapters.
- The existing TypeScript architecture checker and all existing architecture assertions remain intact.

The new fixtures are not considered passed until the required Android unit/instrumentation CI job succeeds on the resulting branch head.

## Scope controls

- Reuse existing Room, IndexedDB, command, outbox, GPS, network, lifecycle, backup, diagnostics and form owners. No parallel framework.
- No mass file moves, wholesale bootstrap rewrite, UI redesign, new expense categories, predictive calculations, fleet/multi-driver workflows or unrelated Admin restructuring.
- Do not weaken existing tests, lower package limits, or add broad suppressions to make a gate green.
- Physical-device/OEM acceptance, live Dropbox account/OAuth, and owner-run real restore remain separate gates. CI must not be represented as those manual passes.
- PRs #116, #117 and #118 remain draft and unmerged. Phase 4B work is isolated on this branch.

## Exit gate

Phase 4B is complete only when all 16 automated acceptance groups have an explicit production-path mapping and passing positive/negative or failure-injection tests where applicable; the runtime gap matrix has no unresolved software blocker or has a narrowly documented, explicitly approved exception; TypeScript and Kotlin architecture checks are required CI gates; full required CI is green on the exact final head; and external/device limitations are accurately recorded.

After Phase 4B evidence is complete, proceed to Phase 5. The first Phase 5 module slice will be Log Book, following the module order in `DEVELOPMENT_PLAN.md`; each module remains independently scoped and acceptance-gated. Phase 6's automated engineering work is already implemented; live Dropbox and physical-device acceptance remain owner-run and are not made complete by Phase 4B CI.
