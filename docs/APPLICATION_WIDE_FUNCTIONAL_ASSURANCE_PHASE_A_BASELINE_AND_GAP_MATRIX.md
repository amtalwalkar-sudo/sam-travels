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
| A02 | Work shift and trip lifecycle | Driver Workflow: user action → validated command → event/state/revision → Log Book consumer and downstream projections | `scripts/driver-workflow-browser-acceptance.mjs`; `scripts/admin-entry-path-audit.mjs`; `DriverOverlayWorkflowAcceptanceTest`; `DriverWorkflowV2Test` | Browser PWA; Android overlay/Room | **Passed** for the covered rendered and instrumented journeys |
| A03 | 04:00 boundary, odometer allocation and Maintenance accrual | Work daily-km owner → fully allocated daily distance → Maintenance accrual/outbox → Performance cost | `driver-workflow-v2.test.ts`; `WorkDailyBusinessKilometreStoreTest`; `DriverWorkflowCapacitorBridgeTest`; `maintenance-daily-accrual-integration.test.ts` | Browser rules; Android Room; WebView restart/replay | **Passed** for tested boundary, allocation and accrual cases |
| A04 | Fuel form, draft, offline submit and fuel interval | Fuel owner: Work Fuel form → immutable purchase → full-to-full interval/weighted rate → Full-Cost and Performance | `scripts/fuel-entry-browser-acceptance.mjs`; `AdminEntryPathAuditCapacitorAcceptanceTest`; `AdminEntryPathAuditTestSupport`; `business-expense-form-submission.test.ts`; `Stage3AndroidUiBackupAcceptance` | PWA IndexedDB; Android WebView/Room; offline and restart cases | **Not verified** — GPS capture is required by the corrected owner contract; production composition and tests must be re-audited for timestamp separation, non-blocking capture, offline fallback and recovery semantics |
| A05 | Compliance create, renewal, overlap and correction | Compliance source records → validity/overlap analysis and correction projection → daily allocation/Performance | `scripts/compliance-overview-browser-acceptance.mjs`; `ComplianceCorrectionCapacitorAcceptanceTest`; `AdminEntryPathAuditCapacitorAcceptanceTest`; Compliance service/analysis tests | PWA; Android WebView/Room; immutable source and correction lineage | **Passed** for the exercised create/renewal/review/correction journeys |
| A06 | Loan, EMI payment/reversal, prepayment and settlement | Finance Loan and payment ledger → schedule versions → Business Start Date allocation → Performance | `scripts/admin-form-browser-acceptance.mjs`; `AdminEntryPathAuditCapacitorAcceptanceTest`; Finance service/prepayment tests; `semantic-backup-lifecycle-fixture-calculations.test.ts` | PWA; Android WebView/Room; payment, prepayment and settlement record readback | **Passed** for the exercised journeys and schedule invariants |
| A07 | Platform Fees, Challans and Miscellaneous Expenses | Admin forms → Business Expenses source records → Full-Cost/Performance consumers | `scripts/admin-form-browser-acceptance.mjs`; `AdminEntryPathAuditCapacitorAcceptanceTest`; `business-expense-form-submission.test.ts`; expense service/calculation tests | PWA; Android WebView/Room; source-kind, date, amount and vehicle links | **Passed** for the exercised form and service paths |
| A08 | Maintenance visits, expenses, rates, corrections and accruals | Admin Maintenance → Maintenance owner → effective-dated rate/history and daily accrual → Full-Cost/Performance | `scripts/maintenance-correction-browser-acceptance.mjs`; `MaintenanceCorrectionCapacitorAcceptanceTest`; `DriverWorkflowCapacitorBridgeTest`; Maintenance service tests | PWA; Android WebView/Room; immutable correction and accrual records | **Passed** for the exercised paths |
| A09 | Performance outputs and provenance | Source owners → fixed-cost/operating/revenue adapters → Performance calculation → rendered metrics | `scripts/performance-screen-browser-acceptance.mjs`; `RestoredRoomPerformanceWebViewAcceptanceTest`; `performance-calculation-service.test.ts`; `performance-room-parity.test.ts`; `semantic-backup-lifecycle-fixture-calculations.test.ts` | PWA; restored Android Room/WebView; independent fixture expectations and source references | **Passed** for the exercised calculation and screen journeys |
| A10 | PWA ↔ native overlay Work parity | PWA command and overlay command → same Room state/revision → reciprocal surface refresh; stale writes rejected | `DriverWorkflowCrossSurfaceEventParityTest.pwaCommittedTripCreationRefreshesOverlayAndOverlayRideStartRefreshesPwa`; `DriverWorkflowCapacitorBridgeTest` | Android WebView + native overlay + Room | **Passed** for the tested bidirectional Work path |
| A11 | Timeline rendered controls and read behaviour | Timeline period/date controls → Timeline projection/read model → event/shift detail | `TimelineScreen.tsx`, `PeriodNavigation.tsx`, `TimelineEventCard.tsx`, `TimelineEventDetail.tsx`; `timeline-presentation-components.test.ts`; `timeline-presentation-calendar.test.ts`; `timeline-read-model.test.ts` | Component/calendar/read-model tests exist; no rendered Timeline acceptance script in current CI | **Not verified** — actual rendered control interaction and end-to-end read behaviour need acceptance coverage |
| A12 | All 19 form definitions and field-level conformance | Canonical form registry → field-specific validation/requiredness → rendered Save/Submit → durable outcome/recovery | `form-definition-inventory.test.ts`; `shared-form-runtime.test.ts`; `record-form-working-copy.test.ts`; specific form/service and browser/Android tests | Shared mechanics and selected forms covered; no exhaustive field/error/recovery matrix across all definitions | **Not verified** — inventory metadata is not complete per-form conformance proof |
| A13 | Deterministic populated backup/restore and post-restore calculation | Authoritative source graph → consistent encrypted package → restore/reopen/recovery → identical records and calculations | `semantic-backup-lifecycle-fixture.test.ts`; `SharedSevenDomainBackupLifecycleTest`; `RestoredRoomPerformanceWebViewAcceptanceTest`; `BackupRestoreTransactionFailureTest`; cross-platform restore CI job | Browser/Dexie and Android/Room; rollback and readback assertions | **Passed** for the automated deterministic lifecycle covered by the fixture and CI |
| A14 | Dependency security gate and reproducible install | CI dependency resolution → full and production audits → required Web/Android jobs | PR #111 run #46775598352; CI `npm install`; repository tree has no committed npm lockfile | GitHub Actions dependency gate | **Failed** — one high-severity transitive `tar` advisory; production-only audit is clean |
| A15 | Full visible-control inventory and feedback/failure semantics | Every visible control → declared action/precondition → durable outcome → success/pending/failure feedback | Work/Admin/Performance/Backup acceptance scripts and component tests; Timeline rendered coverage absent; per-form validation coverage incomplete | PWA and Android surfaces | **Not verified** — inventory and test coverage are not yet exhaustive across every screen/control |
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
| A15 Exhaustive visible-control inventory and feedback/failure semantics | **Not verified** | Existing screen/form acceptance is broad, but a complete control-by-control inventory and every failure-feedback combination has not been demonstrated |
| A16 Physical phone/OEM acceptance | **Out of scope** | Deferred to the owner's final physical-device test stage |
| A17 Live Dropbox account integration | **Out of scope** | Deterministic/mock backup acceptance is not live account acceptance |
| A18 Live geocoding provider/network acceptance | **Out of scope** | Production provider verification was skipped |

### 9.5 Final gate

Do not describe the newer PR head as green until a full CI run completes successfully on that exact SHA. Do not describe the application as assurance-complete while A15 remains Not verified or the owner-deferred physical/live-service gates remain outstanding.
