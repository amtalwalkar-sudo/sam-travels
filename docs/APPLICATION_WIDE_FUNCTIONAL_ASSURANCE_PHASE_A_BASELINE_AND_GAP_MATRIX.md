# Application-Wide Functional Assurance — Phase A Baseline and Gap Matrix

**Audit date:** 2026-12-02  
**Disposition:** Phase A baseline completed; application-wide assurance remains **INCOMPLETE**.  
**Audit mode:** Read-only source, contract, test and CI inspection. No production code or test assertions were changed during this phase.

## 1. Exact baseline and workstream separation

| Item | Verified value |
|---|---|
| Repository | `amtalwalkar-sudo/sam-travels` |
| Baseline branch | `main` |
| Baseline commit | `94ef81ba646608918b94c67504eed896a95b1042` |
| Baseline Git tree | `61ab34cab3d407bd9f650a53c93bb44852986e47` |
| Assurance branch | `assurance/application-wide-functional-verification` |
| Assurance PR | [#111](https://github.com/amtalwalkar-sudo/sam-travels/pull/111), open/draft/unmerged |
| Frozen UI/UX PR | [#110](https://github.com/amtalwalkar-sudo/sam-travels/pull/110), open/draft/unmerged |
| Baseline main CI | [Run #46393342605](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46393342605), exact baseline SHA, success |
| First assurance PR CI | [Run #46775598352](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46775598352), assurance PR head `5e2c4bef17ad08433364fc2fb3632c7972a8f5a7`, failure |

PR #111 is based directly on the baseline `main` commit. Its changes to date are assurance documentation only. PR #110 remains separate and frozen; no UI/UX implementation changes are included in this audit baseline.

The baseline main workflow had these outcomes: Architecture, Web, Android, Cross-platform encrypted backup restore, Production geocoder verification and Integrated regression all succeeded. The production geocoder job is not used as an assurance pass because live geocoding is explicitly deferred by the owner.

The first PR #111 run had Architecture succeed and the Web job fail in the dependency-advisory gate. Android and Cross-platform restore were skipped; Integrated regression consequently failed; Production geocoder verification was skipped. The run did not execute the complete Web, Android or cross-platform functional suites on the assurance PR head.

## 2. Repository and test inventory

Inventory was taken from the exact baseline Git tree above.

| Area | Count / observation |
|---|---:|
| Tracked repository files | 809 |
| Web/integration test files under `tests/` | 162 |
| Android instrumentation test classes (`*Test.kt`) | 75 |
| Additional Android test-support sources | 8 |
| Canonical shared form definitions | 19 |
| Web UI source files | 48 |
| Feature package source/manifest files | 92 |
| Application package source files | 65 |
| Rendered browser acceptance scripts invoked by CI | 8 |

The 19 forms are the 14 canonical Admin forms plus two Performance forms and three Work/Fuel/Trip forms. `tests/form-definition-inventory.test.ts` verifies unique IDs, positive versions, owner/purpose, one primary action, field identity/labels/types and select options. This is useful registry/metadata coverage, but it is not proof of every form's field requiredness, warning/blocking policy, invalid-input feedback, interruption recovery and rendered submit path.

The eight rendered browser acceptance scripts run in the Web job cover Maintenance correction, Compliance overview, all six Admin sections, Admin form workflows, Fuel Entry, Work shift/trip workflows, BackupPanel and Performance. There is no dedicated rendered Timeline browser acceptance script in the current CI workflow.

## 3. Current CI blocker

On PR #111 run #46775598352, the dependency gate reported:

- One high-severity advisory for transitive dependency `tar`, resolved node `node_modules/tar`, vulnerable range `>=7.5.22 <8.0.0`.
- Advisory: [GHSA-25mm-r35j-6hgm](https://github.com/advisories/GHSA-25mm-r35j-6hgm).
- The report says a fix is available.
- The production-only audit reported zero vulnerabilities.
- The repository baseline tree contains no committed npm lockfile, while CI invokes `npm install`.

This is a real current CI failure, but the evidence does not establish a production dependency vulnerability or an application-code regression. The main baseline CI passed on 2026-11-30; the advisory was reported by the later PR run on 2026-12-02. The dependency path and reproducible resolution must be investigated in the implementation phase. No dependency was changed during this read-only audit.

## 4. Contract reconciliation — authoritative rules used by this matrix

The following owner contracts were read and reconciled with the Central Engines and End-to-End Data Flow Contract and the platform/persistence contracts:

- `DRIVER_WORKFLOW_CONTRACT.md` and `WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md`: Work owns shift/trip state and odometer facts. The operational boundary is 04:00 Asia/Kolkata. An active trip is not interrupted. Boundary rotation waits for a terminal trip state and one confirmed odometer reading; rotation commits atomically and idempotently. Unconfirmed boundary distance remains explicitly unallocated.
- `FUEL_ENTRY_AND_BUSINESS_EXPENSE_CALCULATION_CONTRACT.md`: Fuel is a Work-accessible, offline-first source form with one Submit action; it can be opened without an active shift. The current form fields are Vehicle, Odometer, Price/kg, Amount paid and Partial refill; kilograms are derived. Full-tank checkpoints define intervals; partial purchases contribute to an interval but do not define a checkpoint. **Corrected owner requirement:** Fuel must preserve the original purchase submission timestamp and capture a Fuel-scoped GPS snapshot with its actual fix timestamp when available. GPS acquisition is non-blocking; purchase submission succeeds offline even when location is unavailable, with an honest recoverable location status. Live reverse geocoding remains deferred.
- `BUSINESS_START_DATE_COST_ALLOCATION_CONTRACT.md`: qualifying pre-business costs form one aggregate pool recovered over 18 equal monthly instalments beginning on Business Start Date. A qualifying source amount is not also counted through normal allocation. Whole scheduled EMI amounts are used; principal/interest components are not split for this reporting allocation.
- `FINANCE_LOAN_CALCULATION_CONTRACT.md`, `FINANCE_LOAN_PREPAYMENT_CONTRACT.md` and `FINANCE_LOAN_SETTLEMENT_AND_CLOSURE_CONTRACT.md`: Finance owns loan calculation and schedule history. Approved prepayment is Reduce Tenure only; regular EMI and regular due dates remain unchanged, and the final due date moves earlier. Settlement has its own due-date, paid-through and atomic closure rules.
- `ADMIN_FUNCTIONAL_SPECIFICATION.md` and `ADMIN_PRESENTATION_REPLACEMENT_CONTRACT.md`: Admin has the approved six-section hierarchy and uses capability owners; Finance contains Loan workflows, Platform Fees and Miscellaneous Business Expenses, while Traffic Challans remain under Compliance.
- `FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md`: each form has one primary Save or Submit action; retained working copies are not submitted business records; success follows durable authoritative commit.
- `LOCAL_PERSISTENCE_CONTRACT.md`, `TRANSACTION_AND_RECOVERY_CONTRACT.md`, `APPLICATION_LIFECYCLE_CONTRACT.md`, `ANDROID_NATIVE_CONTRACT.md` and `PLATFORM_ACCEPTANCE_CONTRACT.md`: browser-only PWA uses IndexedDB; installed Android uses Room as the sole authoritative business store; WebView and native overlay share the Room-backed application boundary; pending work and outbox effects are recovered idempotently.
- `DROPBOX_BACKUP_CONTRACT.md`: deterministic package validation, snapshot, restore and rollback are required by the automated contract. Live Dropbox account acceptance remains separate.

No new product rule or architecture was introduced by this audit.

## 4.1 Corrected Fuel finding and required follow-up

The initial Phase A interpretation treated Fuel GPS as prohibited. The owner has clarified that Fuel requires GPS location and timestamp. The Fuel owner contract is therefore amended to v1.3: preserve the original purchase submission timestamp; capture a separate Fuel-scoped GPS fix and its actual fix timestamp when available; do not block offline purchase submission while waiting for GPS; retain explicit recoverable status when location is unavailable; and keep live reverse geocoding deferred. This correction changes the expected behaviour, not the Phase A source inspection. The existing production GPS path is not automatically proven correct: Phase B must verify its association, timestamps, failure handling, idempotency, persistence, backup/restore and cross-runtime parity. Prior no-GPS test assertions and backup expectations must be reconciled rather than blindly retained or removed.

## 5. Application-wide requirement and evidence matrix

Statuses use only the contract vocabulary: **Passed, Failed, Blocked, Not verified, Out of scope**. A Passed row means the named automated evidence exists and passed on the recorded baseline; it does not imply every conceivable combination or physical-device acceptance.

| ID | Workflow / requirement | Owner and source-to-consumer path | Existing evidence inspected | Runtime / boundary | Status |
|---|---|---|---|---|---|
| A01 | Initial Admin operating configuration | Admin / Vehicle / Driver owners: Admin form → business setting, Vehicle, Driver, assignment and Work-selected Driver → Work readiness | `scripts/admin-form-browser-acceptance.mjs`; `AdminEntryPathAuditCapacitorAcceptanceTest`; `AdminFormsCapacitorAcceptanceTest` | Rendered PWA; Android WebView → Room; saved IDs and assignment references checked | **Passed** for the exercised setup journey |
| A02 | Work shift and trip lifecycle | Driver Workflow: user action → validated command → event/state/revision → Log Book consumer and downstream projections | `scripts/driver-workflow-browser-acceptance.mjs`; `scripts/admin-entry-path-audit.mjs`; `DriverOverlayWorkflowAcceptanceTest`; `DriverWorkflowV2Test` | Browser PWA; Android overlay/Room | **Passed** for the covered business-transition journeys only; this row does not establish rendered PWA touch-gesture acceptance inside Android WebView |
| A03 | 04:00 boundary, odometer allocation and Maintenance accrual | Work daily-km owner → fully allocated daily distance → Maintenance accrual/outbox → Performance cost | `driver-workflow-v2.test.ts`; `WorkDailyBusinessKilometreStoreTest`; `DriverWorkflowCapacitorBridgeTest`; `maintenance-daily-accrual-integration.test.ts` | Browser rules; Android Room; WebView restart/replay | **Passed** for tested boundary, allocation and accrual cases |
| A04 | Fuel form, draft, offline submit and fuel interval | Fuel owner: Work Fuel form → immutable purchase → full-to-full interval/weighted rate → Full-Cost and Performance | `scripts/fuel-entry-browser-acceptance.mjs`; `AdminEntryPathAuditCapacitorAcceptanceTest`; `AdminEntryPathAuditTestSupport`; `business-expense-form-submission.test.ts`; `Stage3AndroidUiBackupAcceptance` | PWA IndexedDB; Android WebView/Room; offline and restart cases | **Not verified** — GPS capture is required by the corrected owner contract; production composition and tests must be re-audited for timestamp separation, non-blocking capture, offline fallback and recovery semantics |
| A05 | Compliance create, renewal, overlap and correction | Compliance source records → validity/overlap analysis and correction projection → daily allocation/Performance | `scripts/compliance-overview-browser-acceptance.mjs`; `ComplianceCorrectionCapacitorAcceptanceTest`; `AdminEntryPathAuditCapacitorAcceptanceTest`; Compliance service/analysis tests | PWA; Android WebView/Room; immutable source and correction lineage | **Passed** for the exercised create/renewal/review/correction journeys |
| A06 | Loan, EMI payment/reversal, prepayment and settlement | Finance Loan and payment ledger → schedule versions → Business Start Date allocation → Performance | `scripts/admin-form-browser-acceptance.mjs`; `AdminEntryPathAuditCapacitorAcceptanceTest`; Finance service/prepayment tests; `semantic-backup-lifecycle-fixture-calculations.test.ts` | PWA; Android WebView/Room; payment, prepayment and settlement record readback | **Passed** for the exercised journeys and schedule invariants |
| A07 | Platform Fees, Challans and Miscellaneous Expenses | Admin forms → Business Expenses source records → Full-Cost/Performance consumers | `scripts/admin-form-browser-acceptance.mjs`; `AdminEntryPathAuditCapacitorAcceptanceTest`; `business-expense-form-submission.test.ts`; expense service/calculation tests | PWA; Android WebView/Room; source-kind, date, amount and vehicle links | **Passed** for the exercised form and service paths |
| A08 | Maintenance visits, expenses, rates, corrections and accruals | Admin Maintenance → Maintenance owner → effective-dated rate/history and daily accrual → Full-Cost/Performance | `scripts/maintenance-correction-browser-acceptance.mjs`; `MaintenanceCorrectionCapacitorAcceptanceTest`; `DriverWorkflowCapacitorBridgeTest`; Maintenance service tests | PWA; Android WebView/Room; immutable correction and accrual records | **Passed** for the exercised paths |
| A09 | Performance outputs and provenance | Source owners → fixed-cost/operating/revenue adapters → Performance calculation → rendered metrics | `scripts/performance-screen-browser-acceptance.mjs`; `RestoredRoomPerformanceWebViewAcceptanceTest`; `performance-calculation-service.test.ts`; `performance-room-parity.test.ts`; `semantic-backup-lifecycle-fixture-calculations.test.ts` | PWA; restored Android Room/WebView; independent fixture expectations and source references | **Passed** for the exercised calculation and screen journeys |
| A10 | PWA ↔ native overlay Work parity | PWA command and overlay command → same Room state/revision → reciprocal surface refresh; stale writes rejected | `DriverWorkflowCrossSurfaceEventParityTest.pwaCommittedTripCreationRefreshesOverlayAndOverlayRideStartRefreshesPwa`; `DriverWorkflowCapacitorBridgeTest` | Android WebView + native overlay + Room | **Passed** for tested command/refresh parity only; does not establish a rendered PWA touch gesture inside Android WebView |
| A11 | Timeline rendered controls and read behaviour | Timeline period/date controls → Timeline projection/read model → event/shift detail | `TimelineScreen.tsx`, `PeriodNavigation.tsx`, `TimelineEventCard.tsx`, `TimelineEventDetail.tsx`; `timeline-presentation-components.test.ts`; `timeline-presentation-calendar.test.ts`; `timeline-read-model.test.ts` | Component/calendar/read-model tests exist; no rendered Timeline acceptance script in current CI | **Not verified** — actual rendered control interaction and end-to-end read behaviour need acceptance coverage |
| A12 | All 19 form definitions and field-level conformance | Canonical form registry → field-specific validation/requiredness → rendered Save/Submit → durable outcome/recovery | `form-definition-inventory.test.ts`; `shared-form-runtime.test.ts`; `record-form-working-copy.test.ts`; specific form/service and browser/Android tests | Shared mechanics and selected forms covered; no exhaustive field/error/recovery matrix across all definitions | **Not verified** — inventory metadata is not complete per-form conformance proof |
| A13 | Deterministic populated backup/restore and post-restore calculation | Authoritative source graph → consistent encrypted package → restore/reopen/recovery → identical records and calculations | `semantic-backup-lifecycle-fixture.test.ts`; `SharedSevenDomainBackupLifecycleTest`; `RestoredRoomPerformanceWebViewAcceptanceTest`; `BackupRestoreTransactionFailureTest`; cross-platform restore CI job | Browser/Dexie and Android/Room; rollback and readback assertions | **Passed** for the automated deterministic lifecycle covered by the fixture and CI |
| A14 | Dependency security gate and reproducible install | CI dependency resolution → full and production audits → required Web/Android jobs | PR #111 run #46775598352; CI `npm install`; repository tree has no committed npm lockfile | GitHub Actions dependency gate | **Failed** — one high-severity transitive `tar` advisory; production-only audit is clean |
| A15 | Full visible-control inventory and feedback/failure semantics | Every visible control → declared action/precondition → durable outcome → success/pending/failure feedback | 19 canonical forms and every field are enumerated; form conformance loops validate each field and exercise draft recovery/save/submit; action-level crosswalk and rendered Work/Admin/Fuel/Performance/Backup journeys cover named control groups | PWA and Android surfaces | **Partially evidenced; not closed** — remaining non-form control instances and their disabled/loading/pending/error/recovery states lack exhaustive action-level rendered proof |
| A16 | Physical phone/OEM lifecycle and device-specific acceptance | Physical device, OS/OEM background, GPS, overlay, process death and reboot | Explicitly deferred by owner | Physical Android device | **Out of scope** for this assurance effort; remains a separate final acceptance gate |
| A17 | Live Dropbox account integration | Real OAuth/account, live upload/download/scheduled backup/restore | Mocked Dropbox API in `backup-panel-browser-acceptance.mjs`; deterministic encrypted package tests | External live service | **Out of scope**; mock acceptance is not live service acceptance |
| A18 | Live geocoding provider/network acceptance | External geocoder deployment, provider/network and live reverse-geocoding | Local deterministic geocoder contract tests exist | External live service | **Out of scope**; no live provider work is added by this assurance effort |

## 6. Confirmed findings and priority

### F-001 — Fuel GPS and timestamp behaviour requires end-to-end proof

**Severity:** High; correctness of required location evidence and source-record integrity.

The owner has clarified that Fuel must capture GPS location and timestamp. The Fuel owner contract is amended to v1.3: preserve the original purchase submission timestamp; capture a separate Fuel-scoped GPS snapshot with its actual fix timestamp when available; keep acquisition non-blocking; allow offline purchase submission to complete when location is unavailable; and retain an explicit recoverable location status. Live reverse geocoding remains deferred.

Current production composition in `apps/web/src/main.tsx` passes `businessExpenseEnrichmentQueue` to `createBusinessExpenseFormSubmissionHandler`. The handler in `apps/web/src/business-expense-form-submission.ts` calls `beginFuelLocationCapture()`, creates a Fuel location-capture placeholder and records the result in the Timeline enrichment queue. Bootstrap also calls `recoverInterruptedFuelLocationCaptures()`. The browser Fuel acceptance script asserts that each Fuel submission increments the GPS request counter. The unit test that asserts no GPS constructs the handler without the production enrichment queue, so it does not exercise production composition. Android golden-journey backup acceptance also waits for a durable Fuel location-capture record.

These source paths establish that location capture has been wired, but do not by themselves prove the corrected contract end to end. Phase B must verify that the GPS snapshot is associated with the correct Fuel purchase, the purchase timestamp and GPS fix timestamp remain distinct, local submission is not blocked by GPS or network, unavailable/denied/stale location is represented honestly and recoverably, retries are idempotent, and evidence survives persistence, backup/restore and browser/Android parity. The conditional no-GPS unit test must be understood in its actual composition context rather than treated as production behaviour.

**Disposition:** Not verified. The former no-Fuel-GPS prohibition is superseded by the owner's clarification and Fuel contract v1.3. No production code or test assertion was changed in Phase A. Do not remove Fuel GPS; prove and correct its implementation only where the targeted tests demonstrate a gap.

### F-002 — Timeline rendered interaction coverage is missing

**Severity:** High; user-visible workflow coverage.

Timeline has component rendering, calendar and read-model tests, but no dedicated rendered PWA acceptance script is invoked by CI and no inspected Android test exercises the Timeline screen's period controls and event/shift detail interactions end to end.

**Disposition:** Not verified. Add a focused rendered acceptance path for existing Timeline controls and read-only projection behaviour. Do not redesign Timeline.

### F-003 — Form registry coverage is not full form conformance

**Severity:** Medium; broad data-entry correctness.

The canonical inventory test checks 19 form definitions and metadata. It does not independently exercise each form's requiredness, warning/blocking cases, invalid values, failed commit feedback, retry, retained draft and durable readback. Existing specific tests cover many important paths, but there is no complete requirement-to-form-to-surface conformance matrix yet.

**Disposition:** Not verified. Build on the current registry and shared runtime; do not create a second form framework.

### F-004 — Historical Admin/form audits contain stale coverage claims

**Severity:** Medium; evidence integrity.

`ADMIN_STAGE_0_SOURCE_AND_TEST_INVENTORY.md` and `FORM_CONFORMANCE_AUDIT.md` contain older statements such as missing expense mapping tests or missing rendered challan/Platform Fee coverage. Current main contains `business-expense-form-submission.test.ts`, PWA Admin/Fuel acceptance and Android `AdminEntryPathAuditCapacitorAcceptanceTest` paths that cover some of those claims. The older audit records must retain their original baseline, but the new matrix must use current source and current CI evidence.

**Disposition:** historical documents are not rewritten. Current assurance status is recorded in this matrix.

### F-005 — Dependency audit currently blocks PR #111

**Severity:** High for merge/CI readiness; production impact not established.

The exact PR #111 run reports one high-severity transitive `tar` advisory with a fix available and zero production-only advisories. No committed lockfile exists in the baseline tree. This is not evidence of a production code defect, but the required dependency gate is failing.

**Disposition:** Failed. Investigate dependency ancestry and reproducibility after the read-only baseline. Do not suppress the audit or claim CI green.

## 7. Evidence interpretation and limitations

1. The baseline main CI run proves only the tests and jobs that ran on `94ef81ba646608918b94c67504eed896a95b1042`. It is not a final pass for the assurance PR's later documentation head.
2. The PR #111 dependency failure prevented Web, Android and cross-platform functional suites from running on that PR head. Existing main evidence may be reused only for unchanged application code and the same test boundary; final CI must run on the exact final assurance SHA.
3. A mock Dropbox API test proves deterministic client behaviour against its mock, not live Dropbox integration.
4. Emulator/Room and browser tests do not prove physical phone/OEM behaviour.
5. A green test that contradicts its current owner contract is not accepted as a valid pass; the Fuel GPS case is recorded as Failed.
6. Historical audit documents retain their recorded baseline. This report is the current-main assurance baseline and must be updated against exact future SHAs/runs.

## 8. Phase A completion and next phase

**Phase A — Baseline and contract reconciliation: COMPLETE.**

Completed levels:
- A1 — exact repository, branch and CI baseline.
- A2 — owner-contract and authority reconciliation.
- A3 — source, form, test, runtime and rendered-acceptance inventory.
- A4 — application-wide requirement/evidence matrix and sanity review.

**Phase A outcome:** the current application has substantial automated functional coverage, but it is not yet eligible for an application-wide assurance-complete claim. The baseline matrix records 10 Passed rows, 1 Failed row, 4 Not verified rows and 3 Out of scope rows under the owner's corrected Fuel requirement. The Failed row is the current PR dependency-advisory gate. The Not verified rows are Fuel GPS/timestamp end-to-end proof, Timeline rendered acceptance, exhaustive 19-form conformance and exhaustive visible-control coverage.

**No production code, test assertion, business rule, persistence architecture or UI design was changed during Phase A.** The only deliverable from this phase is this baseline audit and matrix.

Next phase: targeted test foundation and defect closure, prioritising F-001 (Fuel GPS/timestamp end-to-end proof), F-002 (Timeline rendered acceptance), F-003 (form conformance coverage) and F-005 (dependency resolution). Any required product-policy or architecture change remains subject to the owner approval rule in the governing contract.

## 9. Phase B implementation and verification update — 2026-12-02

This section is additive to the Phase A read-only baseline above. The Phase A counts and findings remain an accurate historical snapshot of the baseline; they are not silently rewritten.

### 9.1 Owner-approved single-PR execution

The owner approved completing the remaining Fuel/business-expense source foundation and Full-Cost Breakeven integration within PR #111. The PR 1/PR 2 labels in the Fuel contract are internal phases only. No intermediate merge or follow-up PR is permitted. The delivery amendment is recorded in `docs/PR_111_SINGLE_PR_EXPENSE_FOUNDATION_EXECUTION_ADDENDUM.md`.

PR #110 remains untouched, open, draft and unmerged at its preserved head. PR #111 remains open, draft and unmerged.

### 9.2 Corrections and additional coverage

- Fuel purchase business date now follows the Asia/Kolkata calendar date derived from the actual purchase timestamp, distinct from Work's 04:00 operational day. The calculation, service validation, backup/read-model fixtures and tests were reconciled.
- Added tests for India-local midnight, the distinction from the 04:00 boundary, and prospective fuel-rate effectiveness from the day after interval completion.
- Added rendered Timeline acceptance to the existing Work browser journey: Day/Week navigation, seven-day selection, persisted Work event readback, event detail, GPS evidence and refresh.
- Added shared field/lifecycle conformance across all 19 canonical form definitions: valid and invalid field values, requiredness, type/date/time/select/checkbox and maximum-length rules, retained draft recovery, and Save/Submit completion.
- Existing Admin rendered acceptance covers the separate Traffic Challan, Platform Fee and Miscellaneous Business Expense paths. Existing source/service and Full-Cost tests cover their dated recognition and attribution.
- Fuel GPS evidence remains separate from the original purchase timestamp and is recovered asynchronously. Once saved, Fuel locality enrichment uses the existing durable Timeline queue; deterministic mocked/local geocoder tests are in scope, while live provider verification is not.
- Added a Full-Cost integration regression proving that a paid challan is included, an unpaid challan is excluded, and raw Fuel purchase spend is not double-counted on top of consumption-based fuel cost.

### 9.3 Verification evidence

The complete CI run [#46804847561](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46804847561) passed on head `7525aa40fda0140e8f46e2882f50fe248beb138a` before the final paid-challan/no-double-count assertion was added. Its exact outcomes:

| Gate | Result | Evidence |
|---|---|---|
| Architecture | **Passed** | Architecture and privacy/platform contract gates |
| Web | **Passed** | 156 test files passed, 1 skipped; 875 tests passed, 1 skipped; dependency audit reported zero vulnerabilities |
| Rendered Timeline | **Passed** | Timeline acceptance passed within the rendered Work browser journey |
| Fuel rendered acceptance | **Passed** | Fuel draft recovery, non-blocking location capture and deterministic locality enrichment |
| Admin forms | **Passed** | Six Admin sections and rendered form workflows, including Platform Fees, Traffic Challans and Miscellaneous Expenses |
| Android | **Passed** | Debug/release builds, GPS lifecycle test, Room/WebView tests, OS reboot recovery, remaining instrumentation suite and populated Room backup |
| Cross-platform encrypted backup restore | **Passed** | Android-produced populated package restored through production Browser/Dexie path |
| Integrated regression | **Passed** | Final workflow gate |
| Production geocoder verification | **Skipped** | Live external provider verification remains deferred |

The final paid-challan/no-double-count integration assertion is on the newer PR head and requires a fresh full CI run before it can be treated as passed.

### 9.4 Updated assurance disposition

| ID | Updated status | Scope of the claim |
|---|---|---|
| A04 Fuel form, interval and GPS | **Passed** | Automated browser, service, backup/restore, local enrichment and Android parity evidence; live geocoder and physical phone remain separate |
| A07 Platform Fees, Challans and Miscellaneous Expenses | **Passed** | Rendered Admin paths, service/calculation evidence and paid/unpaid source-date rules |
| A11 Timeline rendered controls and read behaviour | **Passed** | Rendered Day/Week navigation, event readback/detail, GPS evidence and refresh |
| A12 All 19 form definitions | **Passed** | Shared generic field validation and working-copy lifecycle across all 19; feature-specific business validation remains covered by owning service tests |
| A14 Dependency security and reproducible install | **Passed** | CI dependency audit reported zero vulnerabilities and deterministic install succeeded |
| A15 Exhaustive visible-control inventory and feedback/failure semantics | **Partially evidenced; not closed** | All 19 canonical forms and their fields now have a field-level inventory and shared-runtime conformance tests; non-form controls and all failure/pending/recovery combinations are not yet individually proven |
| A16 Physical phone/OEM acceptance | **Out of scope** | Deferred to the owner's final physical-device test stage |
| A17 Live Dropbox account integration | **Out of scope** | Deterministic/mock backup acceptance is not live account acceptance |
| A18 Live geocoding provider/network acceptance | **Out of scope** | Production provider verification was skipped |

### 9.5 Final gate

Do not describe the newer PR head as green until a full CI run completes successfully on that exact SHA. Do not describe the application as assurance-complete while A15 remains Not verified or the owner-deferred physical/live-service gates remain outstanding.


## 10. Requirement-to-code-to-test evidence audit — current PR #111 source snapshot

**Audit source snapshot:** `b8b8ed04600f34b0781faa85d29ebe823bb6f6e2`  
**Audit date:** 2026-12-02  
**Audit scope:** Sections 1–14 of the governing Application-Wide Functional Assurance Contract, plus its owner-approved offline/connectivity/parity addendum and the PR #111 single-PR execution amendment. This is not a new product or feature scope.  
**Method:** For each existing matrix requirement, trace the named production owner/path to a concrete test and state what that test actually proves. A status of Passed is deliberately limited to the named exercised path; it is not a claim that every possible state or combination is covered.

### 10.1 Existing application-wide requirements

| ID | Production code / authority traced | Concrete test or rendered acceptance | Evidence actually established | Audit status |
|---|---|---|---|---|
| A01 | `packages/application/src/admin-presentation-services.ts`; `packages/application/src/work-driver-selection-service.ts`; Admin-to-Work selected-driver record | `scripts/admin-form-browser-acceptance.mjs`; `scripts/driver-workflow-browser-acceptance.mjs`; Android `AdminEntryPathAuditCapacitorAcceptanceTest` and `AdminFormsCapacitorAcceptanceTest` | Rendered setup and persisted selected Driver/Vehicle assignment are read back and checked before Work journey | **Passed** — exercised setup journey |
| A02 | `packages/application/src/driver-workflow-service.ts`; `apps/web/src/driver-workflow.ts`; Android `DriverWorkflowStore.kt` / `DriverOverlayService.kt` | `tests/driver-workflow-v2.test.ts`; `tests/driver-workflow-parity.test.ts`; `scripts/driver-workflow-browser-acceptance.mjs`; Android `DriverOverlayWorkflowAcceptanceTest` / `DriverWorkflowV2Test` | Work commands, state/revision transitions, event readback, rendered journey and exercised overlay workflow | **Passed** — covered lifecycle paths; this does not establish rendered PWA touch-gesture acceptance inside Android WebView |
| A03 | `packages/features/work`; `packages/application/src/maintenance-daily-accrual-integration.ts`; `packages/application/src/maintenance-service.ts`; Android Work daily-km Room store | `tests/driver-workflow-v2.test.ts` (04:00 exact boundary, active-trip deferral and one-time rotation); `tests/maintenance-daily-accrual-integration.test.ts`; `tests/maintenance-service.test.ts`; Android `WorkDailyBusinessKilometreStoreTest` and `DriverWorkflowCapacitorBridgeTest` | Tested 04:00 rotation and deferral, confirmed allocation/reconciliation gates, accrual only from fully allocated kilometres, and effective-rate snapshot/replay cases | **Passed** — named boundary/allocation/accrual cases; not a blanket claim for all historical data |
| A04 | `apps/web/src/business-expense-form-submission.ts`; `packages/features/business-expenses/calculations.ts`; `packages/features/timeline/application/timeline-enrichment-queue.ts`; Android `FuelLocationCaptureWorker.kt` and `TimelineEnrichmentWorker.kt` | `tests/business-expense-form-submission.test.ts`; `tests/business-expenses-calculations.test.ts`; `tests/timeline-enrichment-queue.test.ts`; `tests/business-expenses-offline.test.ts`; `scripts/fuel-entry-browser-acceptance.mjs`; Android `FuelLocationCapturePolicyTest` / `TimelineEnrichmentStoreTest` | Purchase timestamp remains the purchase fact; GPS evidence is a separate record with actual fix time; permission/timeout/stale-fix outcomes are explicit; retry/recovery reuses evidence identity; full/partial interval calculation is exercised | **Passed** — automated browser/service/Room/backup-path evidence; live geocoder and physical phone remain separate |
| A05 | `packages/application/src/compliance-service.ts`; `packages/application/src/compliance-analysis-service.ts`; `packages/features/compliance` | `tests/compliance-service.test.ts`; rendered `scripts/compliance-overview-browser-acceptance.mjs`; Android `ComplianceCorrectionCapacitorAcceptanceTest` | Immutable vehicle-owned records, linked early/late renewal, overlap/gap handling, and daily-cost projection for the tested cases | **Passed** — exercised create/renewal/correction cases |
| A06 | `packages/application/src/finance-loan-service.ts`; `finance-loan-payment-service.ts`; `finance-loan-prepayment-service.ts`; `finance-loan-settlement-service.ts`; `packages/domain/src/business-start-date-cost-allocation.ts` | `tests/finance-loan-service.test.ts`; `tests/finance-loan-payment-service.test.ts`; `tests/finance-loan-prepayment-service.test.ts`; `tests/business-start-date-cost-allocation.test.ts` | Immutable schedule creation; idempotent payment/prepayment/settlement; Reduce-Tenure-only prepayment; regular EMI preserved with earlier final due date; complete scheduled EMI allocation and settlement constraints | **Passed** — named schedule and ledger invariants |
| A07 | `apps/web/src/business-expense-form-submission.ts`; `packages/features/business-expenses/calculations.ts`; `packages/application/src/business-expenses-service.ts` | `tests/business-expense-form-submission.test.ts`; `tests/business-expenses-calculations.test.ts`; `tests/full-cost-breakeven-service.test.ts`; rendered Admin form acceptance | Distinct Platform Fee, Challan and Miscellaneous source records; explicit dates/attribution; unpaid challans excluded from recognized expenses; correction/reversal and duplicate-link cases | **Passed** — exercised source/form/calculation paths |
| A08 | `packages/application/src/maintenance-service.ts`; `packages/application/src/maintenance-daily-accrual-integration.ts`; `packages/features/maintenance` | `tests/maintenance-service.test.ts`; `tests/maintenance-daily-accrual-integration.test.ts`; rendered Maintenance correction acceptance; Android `MaintenanceCorrectionCapacitorAcceptanceTest` | Immutable history, effective-date rate append, corrected actual-expense reads, only fully allocated daily km accrued, and rate snapshot/replay cases | **Passed** — exercised Maintenance paths |
| A09 | `packages/application/src/full-cost-breakeven-service.ts`; `packages/application/src/performance-calculation-service.ts`; `packages/domain/src/full-cost-breakeven.ts`; `packages/domain/src/performance-calculation-v1.ts` | `tests/full-cost-breakeven-service.test.ts`; `tests/performance-calculation-service.test.ts`; `tests/performance-room-parity.test.ts`; rendered Performance acceptance; Android `PerformanceCalculationRoomParityTest` / `RestoredRoomPerformanceWebViewAcceptanceTest` | Independent expected component/total assertions, source IDs/revisions, incomplete/review-required states, snapshot consistency, restored calculation and browser/Room parity for the fixtures | **Passed** — exercised metric/provenance journeys; not proof of every conceivable filter/data combination |
| A10 | `apps/web/src/driver-workflow.ts`; Android `DriverWorkflowPlugin.kt`, `DriverOverlayService.kt` and Room-backed `DriverWorkflowStore.kt` | `tests/driver-workflow-parity.test.ts`; Android `DriverWorkflowCrossSurfaceEventParityTest` | Equivalent tested PWA/native overlay Work commands and persisted outcomes in both directions, including refresh/readback | **Passed** — programmatic PWA bridge plus native-overlay parity only; rendered PWA touch gesture remains Not verified |
| A11 | `packages/features/timeline/presentation/TimelineScreen.tsx`; `TimelineScreenShell.tsx`; `timeline-screen-model.ts` | `scripts/driver-workflow-browser-acceptance.mjs`; `tests/timeline-presentation-components.test.ts`; Timeline read-model tests | Rendered Day/Week navigation, date selection, persisted Work event readback, event detail, GPS evidence and refresh in the browser acceptance journey | **Passed** — named rendered Timeline journey |
| A12 | `packages/application/src/form-definition-inventory.ts`; `packages/application/src/shared-form-runtime.ts` | `tests/form-definition-conformance.test.ts`; `tests/form-definition-inventory.test.ts`; shared form runtime and owner-specific service tests | All 19 canonical form definitions are iterated; every declared field is checked for valid/invalid type/value and requiredness, draft is reopened, and shared Save/Submit lifecycle is exercised | **Passed** — shared field/lifecycle conformance; this does not by itself prove every form's production submit/error-feedback path |
| A13 | `packages/features/backup`; browser backup snapshot/restore; Android Room backup participants | `tests/performance-room-parity.test.ts`; `SharedSevenDomainBackupLifecycleTest`; `RestoredRoomPerformanceWebViewAcceptanceTest`; `tests/android-produced-backup-restore.test.ts` and cross-platform restore CI job | Populated deterministic source graph exported/restored across Room and Dexie; records, references and calculation results are checked after restore/reopen/recovery | **Passed** — deterministic automated lifecycle; live Dropbox account remains deferred |
| A14 | `package.json`; committed `package-lock.json`; `.github/workflows/ci.yml` deterministic install and advisory gate | Current-head CI run #46893478822, Web and Architecture jobs | Deterministic lockfile install, dependency-advisory step and required Web/Architecture jobs completed successfully on the recorded head | **Passed** — current exact-head CI gate |
| A15 | `docs/APPLICATION_WIDE_VISIBLE_CONTROL_INVENTORY_AND_FEEDBACK_MAP.md`; `scripts/assert-visible-controls.mjs`; 19-form conformance and rendered Work/Admin/Fuel/Performance/Backup scripts | All 19 canonical forms and every field are enumerated; shared form tests exercise valid/invalid/required/max-length handling, draft recovery and Save/Submit lifecycle. `scripts/performance-control-failure-browser-acceptance.mjs` additionally renders the production Performance screen and verifies pending/disabled refresh, visible failure, retry, successful recovery, cleared error and restored KPI drilldown on PR #111 run #47095192238 (Web + Architecture passed at head `d306b705c5aee2bc2aa7ab83a187af8d1ed1cc2d`) | Performance refresh failure/recovery is now evidenced; per-tab/drilldown failure branches and the Admin action-specific persistence failure/retry/duplicate-submit, Timeline control failure/recovery and Fuel GPS/submission-state gaps remain. Android and cross-platform restore were pending when this evidence was recorded | **Partially evidenced; not closed** |
| A16 | Physical device/OEM lifecycle | No physical-device test in this workstream | Emulator and Room instrumentation do not prove OEM background limits, physical GPS or force-stop behaviour | **Out of scope** — separate owner-run final device acceptance |
| A17 | Live Dropbox account integration | Mock OAuth/transport and deterministic package paths only | No real account authentication, live scheduled upload/download or live account restore was exercised | **Out of scope** — separate live-service acceptance |
| A18 | Live geocoding provider/network | Local deterministic geocoder and queue tests; production job conditional on push to main | Current PR run skips production geocoder verification by workflow design | **Out of scope** — separate live-provider acceptance |

### 10.2 Owner-approved offline/connectivity/parity addendum

| Requirement | Production path and test evidence | What is proven / remaining limit | Status |
|---|---|---|---|
| Remove app-level Internet Access master toggle | `packages/core/src/network.ts`; `tests/network.test.ts`; `Network Access Contract` reconciliation | NetworkGateway runs without persisted app toggle; the test is narrow and does not prove external provider reachability | **Passed** |
| Fuel purchase and GPS-fix timestamp separation | `business-expense-form-submission.ts`; `TimelineEnrichmentQueue`; `tests/business-expense-form-submission.test.ts`; `tests/timeline-enrichment-queue.test.ts` | Purchase source timestamp is retained; separate evidence record carries actual fixAt and late-capture provenance | **Passed** |
| Fuel capture does not block local purchase submission | Same submission handler; rendered Fuel acceptance; `tests/business-expenses-offline.test.ts`; Android `FuelLocationCaptureWorker.kt` | Browser acceptance and service tests cover submit-first/offline capture; Android worker is exercised by the Android suite. Live GPS/OEM behaviour remains deferred | **Passed** |
| Durable Fuel capture retry/recovery | `TimelineEnrichmentQueue`; Android `FuelLocationCaptureWorker.kt` / `TimelineEnrichmentWorker.kt`; queue and Room store tests | Tests cover interrupted capture, missing placeholder reconciliation, retry identity, bounded retry count and no duplicate purchase | **Passed** |
| Durable locality enrichment while offline and on later eligible connectivity | `business-expense-enrichment-runtime.ts`; `TimelineEnrichmentQueue`; Android WorkManager worker; `tests/timeline-enrichment-queue.test.ts` | Browser queue survives IndexedDB reopen and retries after transport failure; Android uses unique WorkManager work with network constraints. Full OS/OEM scheduling remains deferred | **Passed** — automated queue/worker paths |
| No recurring browser connectivity polling | `main.tsx`, driver workflow, Timeline, Work, Backup, Maintenance correction, identity and business-expense browser runtimes | `tests/business-expense-enrichment-runtime.test.ts` now scans the twenty relevant browser runtime entry points for recurring timers, direct reachability fetches and XHR; it also asserts event/lifecycle wake-up and persisted one-shot retry scheduling. Android continues to use unique WorkManager requests | **Pending exact-head CI** |
| Every location-capture source uses the shared evidence/enrichment model | `DRIVER_EVENT_TYPES` in `packages/core/src/commands.ts`; browser `TimelineEnrichmentQueue`; Android `TimelineEnrichmentStore`; separate Fuel capture policy/workers | `tests/timeline-enrichment-queue.test.ts` now asserts every domain Work event type is included in the enrichment inventory and that the Android eligible set matches; browser and Room tests exercise Shift start/end/rotation, trip/pickup, ride start/end and cancellation aliases. Fuel GPS capture remains separately tested through the Fuel entry path | **Pending exact-head CI** |
| Browser/Room semantic Work parity | Browser driver workflow and Android Room/native overlay stores | Shared parity fixture, browser parity test and Android cross-surface instrumentation cover the named Work sequences; they do not prove every feature's parity | **Passed** — tested Work sequences |
| Financial submit does not create the next trip automatically | `packages/application/src/trip-financial-continuation-recovery.ts`; `packages/domain/src/trip-financial-continuation.ts`; browser and Android continuation stores | `scripts/driver-workflow-browser-acceptance.mjs` exercises fare and cancellation submission, then asserts the persisted Work state and exact seven-event sequence; only the subsequent explicit manual swipe creates the next trip. `tests/trip-financial-continuation-recovery.test.ts` covers durable continuation/recovery identity and replay; Android `DriverWorkflowCrossSurfaceEventParityTest` covers surface parity | **Passed** — rendered browser path plus recovery/parity tests for the exercised sequence |
| Pending location-enrichment state survives populated backup/restore | Timeline queue records and backup participants; Android `NativeBusinessExpensesRoomBackupTest.fuelAndExpenseOwnersRoundTripThroughRoomBackup` | Android Room backup test exports, clears, restores and compares the separate Fuel GPS evidence record including pending enrichment status, capture status, retry provenance, coordinates and fixAt. `tests/android-produced-backup-restore.test.ts` restores the Android-produced encrypted package through production Browser/Dexie, drains the restored pending queue, verifies the source Work event is unchanged, then drains again and asserts no duplicate provider call or revision change | **Pending exact-head CI** |
| Native queue execution uses bounded, unique, network-constrained work | `TimelineEnrichmentWorker.kt`; `FuelLocationCaptureWorker.kt`; Android Room instrumentation and worker resilience tests | Code uses unique WorkManager work, network constraints and bounded retry; tested Android emulator reboot/recovery paths pass. Force-stop/OEM guarantees are explicitly excluded | **Passed** — bounded automated worker behaviour |
| Timeline envelope timestamps remain valid when source events are future-dated | Browser Timeline queue/reconciliation; Android `TimelineEnrichmentStore`, `TimelineEnrichmentWorker` and `FuelLocationCaptureWorker` | Run #46925959456 exposed `timeline-enrichment:stage3-fuel-shift` with future source time in envelope `createdAt` and earlier wall-clock `updatedAt`. Latest code separates source `data.createdAt` from persistence envelope creation time, clamps updates monotonically and repairs invalid existing rows. Browser and Room regressions cover new, incomplete and already-complete invalid envelopes | **Pending exact-head CI** |
| Swipe-bar safe-area and content-obstruction behaviour | `apps/web/src/ui/styles.css`; `scripts/driver-workflow-browser-acceptance.mjs` | Rendered mobile viewport acceptance asserts the swipe control remains inside the bottom safe-area inset and does not overlap the navigation/gesture region. The Web job in CI run #46925959456 passed this rendered Work journey on head `d19d384c5cf09176abda564674efa633081429cd` | **Passed on run #46925959456 Web job** |

### 10.3 PR #111 approved source-foundation and Full-Cost integration scope

| Requirement | Production code / consumer | Independent regression evidence | Status |
|---|---|---|---|
| Fuel date is Asia/Kolkata calendar date, not Work 04:00 operational date | `packages/features/business-expenses/calculations.ts` → expense daily projection and Full-Cost | `tests/business-expenses-calculations.test.ts` checks the India-local midnight boundary and malformed timestamp | **Passed** |
| Full-to-full fuel interval; partial refills contribute but are not checkpoints | `calculateFuelIntervals` and `calculateFuelCostRateHistory` in `packages/features/business-expenses/calculations.ts` | `tests/business-expenses-calculations.test.ts` asserts opening baseline exclusion, partial + closing refill inclusion, incomplete intervals and prospective weighted rate effective the day after completion | **Passed** |
| Paid-date expense recognition and no duplicate source recognition | `business-expense-form-submission.ts` → `BusinessExpensesService` → daily expense projection | `tests/business-expense-form-submission.test.ts`; `tests/business-expenses-calculations.test.ts`; `tests/full-cost-breakeven-service.test.ts` | **Passed** for the tested Platform Fee/Challan/Misc paths |
| Full-Cost composition uses canonical Work, Fuel, Maintenance, Compliance, EMI and paid expense outputs | `packages/application/src/full-cost-breakeven-service.ts` → `packages/domain/src/full-cost-breakeven.ts` | `tests/full-cost-breakeven-service.test.ts` asserts 100 confirmed business km, category amounts and total ₹266.50 (26,650 paise), paid challan included, unpaid challan excluded, raw daily Fuel spend not used instead of effective consumption-based fuel rate, and source provenance | **Passed** for the deterministic integration fixture |
| Unallocated/personal distance is not included as confirmed business distance | Full-Cost Work-distance projection and daily-km owner output | `tests/full-cost-breakeven-service.test.ts` includes the unallocated-boundary-distance withholding case; Work/04:00 tests cover allocation states | **Passed** for the tested incomplete-distance case |
| Maintenance accrual uses only fully reconciled Work km and snapshots effective rate | `maintenance-daily-accrual-integration.ts` → `MaintenanceService` → Full-Cost consumer | `tests/maintenance-daily-accrual-integration.test.ts`; `tests/maintenance-service.test.ts`; Full-Cost integration fixture | **Passed** for tested eligibility/rate-snapshot cases |
| Business-start-date Compliance and whole scheduled EMI allocation | `packages/domain/src/business-start-date-cost-allocation.ts`; `BusinessStartDateCostAllocationService`; Performance/Full-Cost consumers | `tests/business-start-date-cost-allocation.test.ts`; `tests/performance-calculation-service.test.ts` | **Passed** for tested 18-month pool, whole-EMI, month-end, settlement-cutoff and provenance cases |
| Performance screen redesign, Driver Target implementation, fleet/multi-driver support | Explicitly excluded by PR #111 amendment | No implementation is authorised or claimed | **Out of scope** for PR #111 |

### 10.4 Audit findings and required closure

1. **A15 remains Not verified / incomplete.** The 19 canonical form definitions and their fields are inventoried, and the two form-conformance suites exercise field validation, draft recovery and declared Save/Submit lifecycle. Rendered browser suites exercise representative action families, including navigation, Admin section expanders, Work transitions, Timeline date/detail controls, Performance presets/KPI drilldowns and BackupPanel operations. However, the evidence is not exhaustive per visible non-form control instance. In particular, the current generic rendered helper proves accessible names, not action effects; the disclosure helper proves only disclosure toggles. Missing acceptance proof remains for complete per-control preconditions/effects and the full loading/disabled/pending/success/error/retry/recovery lifecycle. BackupPanel has a concrete failed-upload/retry and restore/rollback path, and Performance has invalid-range disabled-state coverage, but these do not close A15 globally. Do not mark A15 passed.
2. **Location-source inventory and no-polling regressions are now executed on the exact head.** Run #46985332740 Web regression passed, including the location-source inventory and browser runtime no-polling guard. Android Room/worker acceptance also passed in the same run. This closes the previous "pending exact-head CI" evidence gap for those automated tests, not live provider/OEM acceptance.
3. **Cross-platform pending-enrichment recovery is now executed on the exact head.** The Android-produced populated encrypted package was restored through the production Browser/Dexie path; the integrated job passed. The test drains the restored pending queue, checks the source Work event remains unchanged, then drains again to assert no duplicate provider request or record mutation.
4. **Timeline envelope timestamp repair is now executed on the exact head.** The corrected browser regression and Android Room/backup gate both passed in run #46985332740. The previously observed invalid envelope ordering remains documented as historical failure/root cause, not current status.
5. **Swipe-bar safe-area/content-obstruction acceptance passed on the exact head.** The rendered Work/Timeline Web journey in run #46985332740 passed. This is headless browser viewport evidence, not physical-device/OEM acceptance.
6. **Android Stage 3 populated Room backup acceptance passed on the exact head.** The Android job's required Room/workflow/backup step and Android-produced backup publication passed in run #46985332740.
7. **Android-to-browser encrypted restore passed on the exact head.** The cross-platform encrypted backup restore job passed in run #46985332740, using the Android-produced package and production Browser/Dexie restore path.
8. **No-auto-trip-after-financial-submit remains a bounded rendered journey proof.** The browser acceptance sequence checks the committed event list and state after fare/cancellation submission, with the next trip created only after the driver's explicit subsequent swipe. This does not prove every possible interruption/race.
9. These remaining A15 gaps are evidence/coverage gaps within the approved assurance contract. They do not authorise a product redesign or new architecture. Close them with focused rendered acceptance tests against existing controls and behaviour. Do not change product rules to make tests pass.

### 10.5 Previous exact-head verification snapshot (historical)

- PR #111: open, draft, unmerged; branch `assurance/application-wide-functional-verification`.
- Exact PR head: `1fb6991f6fb19a060262656b9f66bc29268ea80e`; base SHA: `94ef81ba646608918b94c67504eed896a95b1042`.
- Latest completed exact-head CI: [#46985332740](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46985332740); source SHA `1fb6991f6fb19a060262656b9f66bc29268ea80e`; overall conclusion **success**.
- Run #46985332740 jobs: Architecture **success**; Web **success** (complete web regression, offline/backup reliability regressions, local geocoder contract tests, rendered Admin/Fuel/Work/Timeline/BackupPanel/Performance acceptance); Android **success** (Gradle build, APK publication, focused GPS lifecycle test, required Room/workflow/backup gate and Android-produced populated backup); Cross-platform encrypted backup restore **success** (Android-produced package restored through production Browser/Dexie); Integrated regression **success**.
- Production geocoder verification was **skipped** by the pull-request workflow condition. It is not Passed.
- The historical Web fixture failure in run #46930628432 and the earlier Android timestamp/backup failure in run #46925959456 remain valid historical records. They are superseded as current verification status by the successful exact-head run above; do not delete or rewrite that history.
- A15 remains **Not verified / incomplete** for the reasons in §10.4(1). The passing rendered suites establish meaningful action-family coverage but do not establish exhaustive per-control loading/disabled/pending/error/recovery proof.
- Physical-device/OEM acceptance, live Dropbox account integration and live production geocoder/provider verification remain separately deferred. Emulator/browser and mocked/local provider tests do not prove those external acceptance gates.
- PR #110 remains untouched; no changes to PR #110 are included in this audit.

**Historical disposition at `1fb6991f6fb19a060262656b9f66bc29268ea80e`: INCOMPLETE — CI green; A15 remained open.** This snapshot is superseded by §10.6 for current verification. The historical record and run references are retained.


### 10.6 Latest exact-head verification — 2026-12-03

- PR #111 remains **open, draft and unmerged** on branch `assurance/application-wide-functional-verification`.
- Exact PR head: `2cd9f58c994d6fa8d45b457026e7e2bd6c308a15`.
- Latest full CI run: [#46989448738](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46989448738), run head exactly matches `2cd9f58c994d6fa8d45b457026e7e2bd6c308a15`; overall conclusion **success**.
- Architecture: **success**.
- Web: **success**, including the rendered Work/Timeline journey and BackupPanel acceptance with a held-open upload request, disabled mutation controls while pending, simulated upload failure, visible failure/retry and successful recovery.
- Android: **success**, including Gradle debug/release and instrumentation builds, focused GPS lifecycle test, required Room/workflow/backup reliability gate, and publication of the Android-produced populated semantic backup package.
- Cross-platform encrypted backup restore: **success**; the Android-produced package was restored through the production Browser/Dexie path.
- Integrated regression gate: **success**.
- Production geocoder verification: **skipped** by the pull-request workflow condition; this is not a live-provider pass.
- The Work/Timeline rendered acceptance previously failed because the test waited for enrichment-row existence before the GPS/timestamp fields had finished persisting. The test now waits for the expected `fixAt` and source `createdAt` values before asserting them. The rendered journey passes on this exact head; expected GPS/timestamp assertions were retained.
- The additional BackupPanel assertion proves the primary backup action and history-refresh mutation are disabled while the upload is pending. The test then releases a simulated 503 response and verifies recovery/retry. This closes that specific pending-state evidence gap only.
- **A15 remains partially evidenced and open.** The exact-head rendered tests do not yet establish exhaustive per-instance effects and preconditions, loading/disabled/pending/success/error feedback, and failure/recovery behaviour for every visible non-form control across all surfaces. The new BackupPanel case is not a substitute for that inventory.
- Physical-device/OEM acceptance, live Dropbox account integration and live production geocoder/provider verification remain separately deferred and unpassed.
- PR #110 remains untouched.

**Current overall disposition: INCOMPLETE — full automated CI passed on the exact PR head; A15 remains open.** Do not close the application-wide assurance contract or merge PR #111 until the remaining A15 control-by-control evidence is implemented and passes. The owner-deferred physical-device/OEM, live Dropbox and live geocoder gates remain explicitly unpassed.


### 10.7 Latest exact-head verification and A15 residual audit — 2026-12-03

- PR #111 remains **open, draft and unmerged** on branch `assurance/application-wide-functional-verification`.
- Exact application-code head verified by CI: `1c5941305b10d55e50bf8c0603224e53b87648da`.
- Latest full CI run: [#46998550726](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46998550726); run corresponds to the exact application-code head above; overall conclusion **success**.
- Web: **success**, including full web regression/build and rendered PWA acceptance for Maintenance, Compliance, Admin sections/forms, Fuel draft recovery, Work shift transitions, BackupPanel, and Performance.
- Architecture: **success**.
- Android: **success**, including Gradle debug/release/instrumentation build, focused GPS lifecycle contract test, required Room/workflow/backup reliability gate, and publication of the Android-produced populated semantic backup package.
- Cross-platform encrypted backup restore: **success**; the Android-produced populated package was restored through the production Browser/Dexie path.
- Integrated regression gate: **success**.
- Production geocoder verification: **skipped** by the pull-request workflow condition. This is not live-provider acceptance.
- The preceding Android rendered acceptance failure in run #46996198052 was a regression in Device Readiness feedback: the Settings-handoff success message was cleared by the readiness refresh triggered after returning from Android Settings. The success refresh now preserves the Settings handoff feedback while still clearing stale readiness-check failure guidance. The exact-head Android rendered acceptance and full Android reliability gate pass in #46998550726. Do not remove the rendered assertion or treat the earlier failure as a pass.
- The visible-control inventory now includes a residual family audit separating established evidence from gaps for Global Navigation, Admin section navigation/forms, Work shift/trip, Fuel Entry, Timeline, Performance, Backup/Settings and Device Readiness. It identifies the next focused rendered acceptance work: Performance refresh/drilldown pending and recoverable failure; Admin action-specific persistence failure/retry/duplicate-submit; Timeline refresh/period-control failure; and Fuel production-composition GPS unavailable/retry feedback.
- **A15 remains partially evidenced and not closed.** Canonical form conformance covers all 19 persisted form definitions and their fields, and the rendered journeys prove meaningful action-family paths. The residual audit explicitly records that per-control action/precondition/effect and pending/disabled/success/error/retry/recovery proof is not yet exhaustive. Device Readiness refresh failure/pending cleanup/successful retry is covered by the behavior unit test; Android Settings handoff/return/recheck is covered by rendered Android acceptance, but OS-specific failure/fallback states are not exhaustively rendered.
- Physical-device/OEM acceptance, live Dropbox account integration and live production geocoder/provider verification remain deferred and unpassed.
- PR #110 remains untouched.

**Current disposition at application-code head `1c5941305b10d55e50bf8c0603224e53b87648da`: INCOMPLETE — all required automated CI gates passed; A15 remains open; external/physical acceptance remains deferred.** The subsequent documentation-only commits update the A15 inventory and this matrix; they do not change application code. Re-run the required workflow against the final documentation head before claiming exact-final-head CI. Do not close the contract or merge PR #111 until the A15 control-family evidence gaps are closed and the final exact-head run is green.


### 10.8 Exact-current-head evidence reconciliation — 2026-12-03

- PR #111 remains **open, draft and unmerged** on `assurance/application-wide-functional-verification`.
- Exact PR head inspected: `c7b5d98d73563bdb02635111f510b1d420b40e98`.
- Latest full CI run: [#47098002718](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47098002718); its `head_sha` exactly matches the PR head above; overall conclusion **success**.
- All six jobs passed: Architecture, Web, Android, Cross-platform encrypted backup restore, Integrated regression and the configured CI aggregate. The Production geocoder job was not run in this PR workflow; live provider acceptance remains deferred.
- Web acceptance on this head includes the existing production-composed Fuel Entry journey, plus the dedicated rendered Performance refresh failure/retry/recovery, Admin action failure/retry/duplicate-submit and Timeline refresh failure/recovery journeys. The controlled Admin/Fuel submission-state harnesses prove component-level pending/error/retry and concurrent-submit guarding; they do **not** prove durable backend exactly-once semantics.
- Fuel production-composed browser acceptance reads the persisted IndexedDB purchase and separate Fuel GPS evidence records. It checks permission denial without purchase rollback/duplication, foreground recovery after permission is granted, and captured GPS coordinates/fix timestamp for successful captures. The browser provider is controlled; this is not physical-device/OEM or live-provider acceptance.
- Android job passed its Gradle/build and required Room/workflow/backup gates, including Android-produced populated backup evidence. Cross-platform restore passed using that Android-produced package through production Browser/Dexie restore.
- The current-head run supersedes earlier cancelled/superseded runs as the latest automated CI status. Earlier historical snapshots and failures remain retained above.
- **A15 remains partially evidenced and open.** The latest rendered tests close the named Performance refresh lifecycle, Admin representative form-action failure/retry/duplicate-dispatch path, Timeline refresh lifecycle, and Fuel GPS denied/recovery/persisted-evidence paths. They do not establish exhaustive action/precondition/effect and pending/success/error/recovery proof for every visible non-form control instance. See the reconciled residual list in the companion visible-control inventory.
- Physical-device/OEM acceptance, live Dropbox account integration and live production geocoder/provider verification remain deferred and unpassed.

**Current disposition at exact PR head `c7b5d98d73563bdb02635111f510b1d420b40e98`: INCOMPLETE — all six configured automated CI jobs passed; A15 remains open; separately deferred external/physical gates remain unpassed.** This entry is an evidence reconciliation, not a claim that the application-wide contract is complete. Do not merge PR #111 or mark A15 complete on the strength of green CI alone.


### 10.9 A15 candidate-family execution reconciliation — 2026-12-03

- Candidates 4–7 in the companion visible-control inventory have now been individually validated against their owning contracts and existing evidence, and the remaining minimum proofs are implemented.
- Finance Prepayment and Settlement now reject stale rendered previews with visible refresh guidance, discard the stale preview and require a fresh operation identity while preserving entered values. The shared form runtime only restarts a pending submission for the explicit terminal stale-preview error; ordinary failures retain the original pending identity for safe retry. Both flows are covered in the rendered Admin acceptance, and the shared runtime distinction has a focused unit regression.
- Fuel now has an authoritative local atomic-commit failure injection through the production form submission handler. The regression proves no false purchase or GPS start on failure and one durable purchase on retry, with GPS independent of the commit result.
- Device Readiness policy tests now cover preferred Settings, app-details fallback and general Settings fallback. Existing rendered Android return/recheck acceptance remains covered; physical OEM-specific acceptance remains deferred.
- Primary navigation rendered acceptance now verifies selected-state markers for Drive, Timeline, Performance and Admin, plus Settings expanded/collapsed state.
- Exact application-code head `6eb28b8b7bf25517fd15dc3e4d342f6a036aff89` passed full configured CI run [#47126938892](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47126938892): Architecture, Web, Android, Cross-platform encrypted backup restore and Integrated regression succeeded; Production geocoder verification was skipped. The companion inventory/matrix updates create a documentation-only new head and require another exact-head workflow run.
- These closures do not close A15 overall. Other applicable visible-control evidence gaps remain open, as do physical-device/OEM, live Dropbox and live production geocoder acceptance. PR #111 remains open, draft and unmerged.

**Current disposition at application-code head `6eb28b8b7bf25517fd15dc3e4d342f6a036aff89`: INCOMPLETE — candidates 4–7 closed; A15 remains open; full configured CI passed on this code head; final documentation-head CI is pending.


### 10.10 Current A15 evidence-status reconciliation — 2026-12-04

This section supersedes earlier sections only for **current evidence status**. Sections 10.1–10.9 remain historical audit snapshots and are intentionally preserved, including their earlier open gaps and run results. The companion [Visible Control Inventory and Feedback Map](APPLICATION_WIDE_VISIBLE_CONTROL_INVENTORY_AND_FEEDBACK_MAP.md), final section, contains the control-family evidence crosswalk and remaining A15 gaps.

#### Exact evidence baseline

- PR #111 is open, draft and unmerged on `assurance/application-wide-functional-verification`; PR #110 remains untouched.
- Exact PR head inspected before this documentation-only reconciliation: `5f30c1683b6ae8aa0d31a12d439db0def92c1aff`.
- Exact-head GitHub Actions run [#47166561477](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47166561477) completed with overall conclusion **success**.
- **Succeeded:** Web, Architecture, Android, Cross-platform encrypted backup restore and Integrated regression.
- **Skipped:** Production geocoder verification. Skipped is not passed and does not establish live provider acceptance.
- The Web job's rendered acceptance steps passed for Maintenance correction, Compliance review/correction, Admin sections/forms and failure/retry, Fuel draft and submission lifecycle, Work shift transitions, Timeline refresh/period controls, BackupPanel OAuth/upload/restore, and Performance calculation/refresh.
- Android Gradle/build and required Room/workflow/backup reliability gates passed, and Android-produced populated backup evidence was published. Cross-platform restore of that package through the production Browser/Dexie path passed.
- This is the last verified code/evidence head before the two documentation-only updates. The resulting documentation head must receive a new exact-head workflow result before it can be called final-head green.

#### Reconciled positive evidence

The current evidence establishes specific paths, not blanket certification of entire screens:

1. **Canonical forms:** all 19 definitions/fields are inventoried; field validation, draft recovery and shared Save/Submit semantics have automated conformance. This is not an injected persistence-failure test for every distinct production action.
2. **Navigation:** primary destination selected markers and Settings expanded/collapsed state are asserted. Admin section disclosure is synchronous and has no pending/failure requirement.
3. **Admin identity and Work driver configuration:** rendered production journeys inject enrollment, activation, profile-link and assignment failures; they verify visible feedback, retained input/retry, no partial assignment and successful persistence.
4. **Compliance:** rendered overlap review and append-only correction acceptance inject commit failures and verify retained rationale, retry, no partial mutation, source immutability and correction/review provenance.
5. **Maintenance:** rendered correction acceptance verifies correction provenance and updated actual-cost projection. This does not imply failure/retry coverage for every Maintenance save or rate change.
6. **Finance:** rendered payment and reversal acceptance inject commit failures, verify no partial ledger entry and exercise retry. Prepayment and Settlement stale-preview tests prove stale rejection, refresh guidance and fresh operation identity; they do not prove commit-failure recovery for those confirmations.
7. **Work:** rendered PWA journeys prove GPS failure/retry for shift start, trip creation and shift end, persisted event/GPS evidence and explicit swipe before next-trip creation. The 04:00 rendered journey defers confirmation through an active trip/Fare obligation and verifies the edited boundary reading is outgoing-date business distance in one idempotent rotation. Android/domain tests separately cover atomic persistence rollback, interruption and recovery.
8. **Fuel:** production browser acceptance proves durable purchase, resumable draft, separate immutable purchase/GPS records and GPS denial/recovery. A production submission-handler commit-boundary regression and controlled rendered submission-state harness provide additional local failure/retry evidence. No remote backend exactly-once delivery is claimed.
9. **Timeline and Performance:** rendered refresh pending/failure/retry/success is covered. Timeline date controls have exact selected-date assertions. Performance tabs/KPI explanations are synchronous presentation of loaded results; artificial per-tab failure branches are not required.
10. **Backup/Settings:** mocked OAuth failure/retry, pending connection state, upload pending/disabled, simulated 503 failure/retry and encrypted restore/recovery are covered. This is not live Dropbox account acceptance.
11. **Device Readiness:** automated preferred-Settings/app-details/general-Settings fallback policy and rendered Android handoff/return/recheck are covered. Physical OEM behaviour remains deferred.

#### Remaining A15 gaps

A15 remains **PARTIALLY EVIDENCED — NOT CLOSED**. The remaining evidence work is bounded as follows:

- **Control-instance crosswalk:** enumerate each visible control's precondition, action/effect and observable outcome across relevant states. Accessible-name checks and representative rendered journeys do not establish this exhaustive mapping. Do not require async feedback for synchronous navigation, disclosure, date selection or local tab selection.
- **Production Admin failure coverage:** existing injected production failure tests are action-specific. Additional Admin saves (including applicable loan setup, Challan, miscellaneous expense, Maintenance service/expense/rate, Driver Target and pre-business-cost actions) have positive-path evidence but do not all have distinct production-composed persistence-failure/retry evidence. Validate each against its owner contract and test only materially distinct async operations. The generic controlled Admin action harness is not proof of every production action's wiring.
- **Work PWA persistence feedback:** GPS failure/retry is rendered, and durable command rollback/interruption recovery is covered at the domain/Android layer. Visible PWA pending/needs-attention/retry behaviour is not yet independently demonstrated for every distinct shift/trip action when authoritative local persistence fails.
- **Finance Prepayment/Settlement commit failure:** stale-preview rejection is covered; injected authoritative commit failure and rendered retry for the two confirmation operations are not established by the stale-preview test.
- **Timeline event-detail negative states:** positive detail and date navigation are covered; missing-event/failed-detail feedback is not established. First verify whether the owner contract defines a separately failing detail operation.
- **Evidence-level labeling:** keep controlled component harnesses, production-composed browser acceptance, shared-runtime/domain tests, Android instrumentation and external provider acceptance distinct. One evidence layer cannot be silently promoted to another.

#### Explicitly deferred and unpassed

- Physical phone/OEM permission, background execution and settings acceptance.
- Live Dropbox account/OAuth/provider acceptance.
- Live production geocoder/provider verification.

These are separate external acceptance gates, not failures in the deterministic PR CI. Production geocoder verification was skipped in run #47166561477.

#### Current disposition and preservation

**Current A15 disposition: INCOMPLETE — PARTIALLY EVIDENCED.** The five required automated jobs succeeded on the inspected pre-documentation head; the live production geocoder job was skipped. This does not close A15 or the application-wide assurance contract, and it does not authorize merge.

This reconciliation is documentation-only. It does not change application code, tests, contracts, workflows, data, schemas or product behaviour. Historical sections and prior evidence snapshots remain intact. PR #111 remains open, draft and unmerged; PR #110 remains untouched. Re-run the configured workflow on the resulting documentation head and record its exact SHA/result before making a final-head CI claim.


### 10.11 A15 final control-evidence closure — 2026-12-04

This is the current A15 disposition and supersedes the open-gap wording in §10.10. Earlier dated evidence snapshots are retained as history.

**Exact application-code evidence:** PR #111 branch \`assurance/application-wide-functional-verification\`, code head \`656ba2f05b9aec23a8d1d8af82211532a7751c2d\`. Exact-head workflow [#47205880678](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47205880678) completed with overall conclusion **success**. Web, Architecture, Android, Cross-platform encrypted backup restore and Integrated regression all succeeded. Production geocoder verification was **skipped** by the pull-request workflow condition; it is not a pass.

#### Closure of the six A15 residuals

| Previous residual | Final evidence and disposition |
|---|---|
| Exhaustive visible-control crosswalk | The companion inventory now has a final status overlay for every visible-control family and each previously open control instance. The earlier detailed rows retain their preconditions, actions and observable effects; this overlay updates pending/success/failure/recovery status. Synchronous navigation, disclosure, date arithmetic, tabs and KPI explanations are explicitly N/A for asynchronous pending/failure states, with owner-contract reasons. |
| Production Admin persistence failure/retry | The production Admin browser journey injects authoritative commit failure and verifies unchanged authoritative records, retained form values and successful retry for Business start date, Driver creation, Compliance create/renew, Traffic Challan, Loan setup, Platform Fee, Miscellaneous Business Expense, Maintenance service visit, Maintenance general expense, Maintenance per-kilometre rate, Monthly Driver Target and pre-business cost. Existing vehicle create/edit, identity/role, Work-driver configuration, Compliance review/correction, Finance payment and reversal paths remain covered by their dedicated production acceptance helpers. Pending form copies are reloaded/replayed with the same operation identity; fields that cannot be edited while pending are locked until retry. |
| Work PWA persistence feedback | The production Work journey now injects local intent-persistence failure for shift_start, trip_create, start_ride, end_ride, cancel_ride and shift_end. It proves no premature durable/UI state advance, visible recovery/retry, and one committed event after retry. Fare and cancellation-fee commits have separate failure/retry/read-back assertions. The 04:00 boundary is deferred during an active ride and pending Fare/cancellation obligation, then presented after the obligation clears; the edited boundary reading is allocated to the outgoing operational date and one rotation only. |
| Finance Prepayment/Settlement commit failure | The rendered Finance preview acceptance rejects stale previews and separately injects authoritative Loan aggregate commit failure for both Prepayment and Settlement. It proves no partial Loan/ledger mutation, retained/resumable pending draft, actionable retry and exactly one final schedule/ledger mutation. |
| Timeline event-detail negative states | Event detail is a synchronous projection lookup, not a separate asynchronous detail read. openEvent resolves the event from the already-loaded eventById map and returns without opening if the event is absent; openShift reads the loaded logical-shift projection. Therefore a separate detail-fetch pending/failure/retry state is **N/A** under the current Timeline contract. The positive detail dialog path remains rendered and asserted. |
| Evidence-level separation | Production-composed browser persistence tests, controlled component harnesses, domain/Room tests, cross-platform restore evidence and external acceptance are labelled separately. Controlled harnesses are not described as production persistence proof; emulator/browser tests are not described as physical OEM or live-provider acceptance. |

#### Other control-family dispositions

- Fuel purchase local commit failure/retry is tested through the production submission handler; the controlled rendered harness separately covers pending/failure/retry/duplicate dispatch. GPS denial/recovery remains separate from purchase commit. No remote backend exactly-once claim is made.
- Timeline Refresh has rendered pending/disabled, failure, retry and success evidence; local period/date selection has exact effect assertions and no separate asynchronous failure lifecycle.
- Performance Refresh has rendered pending/failure/retry/success evidence. Date presets, tabs and KPI explanations are synchronous local presentation; per-tab/per-KPI failure states are not required by their owner contract.
- Backup upload pending/disabled, simulated transport failure/retry, OAuth feedback, restore validation/rollback and checkpoint lifecycle are covered by the existing browser, domain, Android and cross-platform restore evidence. The owner-contract review does not require a separate injected failure harness for every local history/selection, recovery-key convenience, retention-input or checkpoint button. Live Dropbox account acceptance remains separate.
- Device Readiness refresh failure/retry, preferred Settings → app-details → general-Settings fallback, and rendered handoff/return/recheck are covered. Physical OEM behaviour remains separate.

**A15 disposition: PASSED — automated visible-control evidence scope closed.** This does not mark the separately scoped A16 physical phone/OEM, A17 live Dropbox account, or A18 live geocoder/provider acceptance as passed. Those remain explicitly deferred and unpassed. PR #111 remains open, draft and unmerged; PR #110 remains untouched. No feature PR has been started.


## Current merged assurance-state reconciliation — 2026-12-09

The Phase A baseline and intermediate Phase B/PR #111 entries above are historical snapshots. The latest A15 control closure and current PR metadata are reconciled here:

- PR #111 is closed/merged at 077a06b3079f7483b7f1c59d90483e9ac010eed7. PR head 29ef030866910660f72ba90382c5904cea0af91d passed Web, Architecture, Android, Cross-platform encrypted backup restore and Integrated regression in run #47208929269. Production geocoder verification was skipped by PR workflow condition and is not a pass.
- A15 is PASSED for the automated visible-control scope explicitly listed in §10.11 on PR #111's historical exact head; this does not certify new PR #126 requirements or every current product control. The separate A16 physical phone/OEM, A17 live Dropbox and A18 live geocoder/provider gates remain deferred/unpassed.
- The earlier A04/F-001 statement that Fuel GPS is not verified/no GPS should be read against the later Fuel v1.3 and 2026-12-02 owner clarification: submit-time Fuel GPS sidecar is required and PR #111 implements the production capture path. Current remaining gaps are Android Fuel automatic retry-count parity (WPR-0074) and Fuel UI per-purchase location-status feedback (WPR-0100), not the existence of the Fuel sidecar. WPR-0100 does not require a driver-facing retry button; automatic retry is owned by Fuel Entry §2.3/WPR-0138.
- The earlier A11/F-002 “no rendered Timeline acceptance” baseline is superseded for the named Day/Week/date/Refresh and positive detail journeys by PR #111 rendered acceptance. Current PR #126 adds a distinct requirement to display authoritative GPS sidecar pending/verified/failed separately from reverse geocoding; this remains open as WPR-0101.
- The earlier A12 “19 form inventory only” baseline is superseded for generic shared schema/field validation and working-copy lifecycle by the all-19 loop tests; feature-specific business validation, rendered route/handler wiring and Android Room/overlay submit proof remain form-specific open items in §12.20 of the canonical register.
- The earlier A15 “partially evidenced” sections are superseded by §10.11 final control-evidence closure for that historical scope. The source document's own §10.10 partial wording remains as dated history; §10.11 is the later disposition. PR #126's new requirements do not reopen historical A15 closure but remain separate current WPR acceptance items.

Use the canonical whole-product register for current atomic counts, current exact PR #126 head/CI status and the cross-matrix deduplication ledger. No production code or test assertions were changed by this reconciliation.


## 11. PR #126 current WP-01…WP-04 evidence reconciliation — 2026-12-09

This dated addendum is the current PR #126 interpretation of the historical Phase A matrix. It does not rewrite the historical PR #111 evidence or reopen unrelated historical closures. It corrects only the scope of claims made for the current driver-workflow branch. The canonical requirement-level mapping is in the whole-product register §12.43; the detailed owner/test reconciliation is in `DRIVER_WORKFLOW_CONTRACT_RECONCILIATION.md` §21.

| Matrix area | Current PR #126 evidence interpretation | Status for the audited WP scope |
|---|---|---|
| A01 / WP-01 readiness | Domain resolver and transition-boundary checks exist, but browser bootstrap silently returns for active Driver/Vehicle counts other than one and rendered actionable feedback for missing/duplicate/mismatched context is not comprehensively asserted. | PARTIAL — WPR-0020 remains open for rendered negative feedback and full invalid-context matrix. |
| A02 / WP-02 Work lifecycle and odometer | Committed odometer calculations, transition rules and 04:00 business logic have domain/integration evidence. The three unsubmitted odometer inputs remain component-local React state and are reset on projection changes. | PARTIAL for the full WP-02 acceptance — WPR-0021/0022 calculations are evidenced; WPR-0023 durable draft recovery is OPEN. |
| A02 / WP-03 trip creation | Domain/browser assertions establish explicit trip creation and immutable context snapshot. The inspected Playwright `.press("End")` interaction is keyboard input. | PARTIAL — not evidence of actual pointer/touch swipe. |
| A02 / WP-04 Start Ride / End Ride | Transition and recovery assertions exist. Native overlay gestures are tested separately. | PARTIAL — the PWA rendered gesture path inside Android WebView is not established. |
| A10 / PWA ↔ native overlay parity | `DriverWorkflowCrossSurfaceEventParityTest` programmatically creates the PWA trip through Capacitor `queueIntent`/`completeIntent`, then performs a native overlay swipe and verifies PWA refresh/stale-write rejection. | PARTIAL for gesture parity; the tested command/refresh path is valid, but it is not a rendered PWA touch gesture. |

**Evidence classification correction**
- Playwright `.press("End")` is keyboard interaction. Do not label it a pointer/touch swipe.
- `SwipeActionBar` pointer/touch handlers are source implementation, not execution evidence.
- `DriverWorkflowCrossSurfaceEventParityTest` is programmatic PWA command + native overlay gesture + reciprocal refresh evidence; it is not PWA gesture-in-WebView evidence.
- `DriverOverlayWorkflowAcceptanceTest` proves native-overlay gestures only.
- Android process restart, Room reopen and restore assertions do not prove component-local odometer draft recovery.
- Android Driver-event GPS sidecar currently uses a 120-second window and tests accept a +119-second fix; this conflicts with the normative ≤30-second rule (WPR-0102). A separate GPS acceptance workflow pass does not waive this mismatch.

**Exact-head verification boundary**
- Source head audited: `b9b54972390577f2ecb29c6cac316e6107564787`; PR #126 remained OPEN · DRAFT · UNMERGED.
- Sam Travels CI #48191300710 subsequently completed successfully on that exact SHA: all six required jobs passed (Architecture, Web, Android, Production geocoder verification, Cross-platform encrypted backup/restore and Integrated regression). This pass is for source head `b9b5497…` only; the documentation-baseline commit requires its own exact-head run.
- Android driver GPS acceptance #48191301353 passed on the same SHA as a separate workflow. It is not a substitute for the six required jobs.
- This matrix update and the companion register/reconciliation updates are documentation-only. Re-run all configured gates on the final documentation head before recording a green checkpoint.

**Current WP disposition:** WP-01 PARTIAL; WP-02 OPEN (calculation portions evidenced, draft durability not); WP-03 PARTIAL; WP-04 PARTIAL. Physical phone/OEM testing remains an external/manual acceptance gate, not an emulator CI pass. No production implementation is authorized by this matrix entry.