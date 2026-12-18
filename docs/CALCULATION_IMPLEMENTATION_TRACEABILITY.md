# Calculation Implementation Traceability

**Authority:** [End-to-End Calculation Contract](./CALCULATION_INPUT_DEPENDENCY_INVESTIGATION.md)  
**Execution rules:** [Implementation Guardrails](./CALCULATION_IMPLEMENTATION_GUARDRAILS.md)

This ledger is updated with each implementation phase. Statuses are independent: implemented, tested, and UI-verified. A blank or pending state is not evidence of completion.

## Phase 0 — Contract and dependency foundation

**Status: complete on `6e46b572e5aecd254a0f2d56334162362a4ddbcb`; CI run #6708 passed.** The graph was reviewed against the current Full-Cost and Performance adapters. Its source dependencies distinguish the logical requirements from the existing broad `Promise.all` implementation: EMI and Compliance remain independent; Fuel and Maintenance share confirmed business distance but not each other's rate/accrual readiness; paid challans are included only downstream of Full-Cost; active-day evidence is tied to submitted trip closeouts and finalized Work shift/distance integrity. This is the contract baseline; service isolation remains later-phase work.

| Requirement | Implementation | Automated test | Affected screen | Implemented | Tested | UI-verified |
|---|---|---|---|---|---|---|
| Shared result status vocabulary and typed component result | `packages/domain/src/calculation-readiness-v1.ts` | `tests/calculation-readiness-v1.test.ts` | No direct UI yet; consumed by later phases | Yes | Passed CI run #6708 on exact Phase 0 head | N/A |
| Available result may contain verified zero; withheld result cannot contain an amount and needs a reason | Same as above | Same as above | Later consumer screens | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | Pending integration |
| Source revision provenance and reporting period validation | Same as above | Same as above | Later consumer screens | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | Pending integration |
| Explicit calculation dependency graph | Same as above | Same as above | No direct UI; drives invalidation | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | N/A |
| Deterministic transitive downstream invalidation | Same as above | Same as above | Full-Cost and Performance consumers in later phases | Yes | Passed CI run #6708 on exact Phase 0 head | Pending integration |
| Graph reference and cycle validation | Same as above | Same as above | N/A | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | N/A |
| Binding scope, phase, test, UI and PR guardrails | `docs/CALCULATION_IMPLEMENTATION_GUARDRAILS.md` | Review against PR acceptance | All affected existing screens | Yes | Reviewed | Pending phase-specific UI verification |
| End-to-end user-facing presentation acceptance | Contract + guardrails | Screen-specific tests to be linked in later phases | Work, Fuel entry, Challan, Maintenance history, Full-Cost, Performance, Admin diagnostics | Documented | Pending | Pending |

## Phase 1 — source semantics and closeout evidence

**Status: complete on tested implementation head `5b9bd70ccecc00770b885e77156e4f0aa578d963`; CI run #6742 passed all jobs, including Android Room/workflow coordination/backup reliability and the final integrated regression gate.**

| Requirement | Implementation / evidence | Automated regression coverage | UI-verified |
|---|---|---|---|
| Challan date is Payment date, not Issue date; preserve existing `businessDate` storage | `packages/application/src/admin-form-definitions.ts`; `packages/features/business-expenses/calculations.ts`; `scripts/admin-form-browser-acceptance.mjs` | `tests/business-expense-form-submission.test.ts`; rendered Admin form acceptance selector now targets Payment date | Passed rendered Admin Challan form acceptance with Payment date label in CI run #6742 |
| Paid challan recognized on its payment date; unpaid challan excluded | Existing daily expense source projection; explicit payment-date regression | `tests/business-expenses-calculations.test.ts`; `tests/full-cost-breakeven-challan-payment-date.test.ts`; `tests/performance-operating-cost-adapter.test.ts` | Passed rendered Performance dashboard acceptance in CI run #6742; source-date projection regressions passed |
| Pickup/approach cancellation remains pending until explicit closeout; explicit ₹0 is valid | Existing Work v2 and TripFinancialService flow; no business rule change | `tests/driver-workflow-v2.test.ts`; `tests/trip-financial-service.test.ts` | Browser workflow regression passed; Android Room workflow/closeout gate passed in CI run #6742 |
| Pending cancellation is not a submitted revenue/working-day source | `TripFinancialService.submittedTripFinancialRecords()` filters pending records | `tests/trip-financial-service.test.ts`; `tests/full-cost-breakeven-service.test.ts` | Passed rendered Performance dashboard acceptance in CI run #6742 |
| Browser and Android/Room cancellation flow parity; zero-fee submission atomic and recoverable | Existing browser Work/Room implementations and transaction boundary | `tests/driver-workflow-v2.test.ts`; `tests/trip-financial-service.test.ts`; `android/app/src/androidTest/java/in/samtravels/app/DriverCancellationFeeStoreTest.kt`; `android/app/src/androidTest/java/in/samtravels/app/PerformanceActiveDrivingDayRoomParityTest.kt` | Browser and Android Room/WebView parity plus backup reliability gate passed in CI run #6742 |
| No-trip shift remains non-working; submitted zero-fee pickup cancellation is working | Existing active-day source rules require submitted trip closeout; pending closeout excluded | `tests/full-cost-breakeven-service.test.ts`; `tests/performance-trip-revenue-adapter.test.ts`; Android Room active-day parity test | Passed rendered Performance dashboard acceptance in CI run #6742 |

## Phase 2 — independent source reads, readiness and Driver Target

**Status: implementation and automated regression coverage are present on current head `caeb56458ed92fc909187f8c0bb2024dcf177cbb`. Exact-head CI run #7059 (push) and #7060 (pull request) both completed successfully.** The browser job includes rendered acceptance for Work, Fuel entry, Maintenance correction/history, Admin forms, Full-Cost readiness and Performance. Admin calculation-diagnostics presentation is not yet separately verified; do not infer it from unit diagnostics tests.

| Requirement | Implementation | Automated regression coverage | Status / evidence |
|---|---|---|---|
| EMI allocation does not depend on Compliance reads | `getEmiReport()` in `packages/application/src/business-start-date-cost-allocation-service.ts` | `tests/business-start-date-cost-allocation-service.test.ts` | Implemented and tested; exact-head web/CI passed |
| Compliance allocation does not depend on EMI/loan reads | `getComplianceReport()` in same service | Same isolation test file | Implemented and tested; exact-head web/CI passed |
| Performance consumes independent allocation reports and preserves shared Business Start Date identity | `packages/application/src/performance-fixed-cost-allocation-adapter.ts` | `tests/performance-fixed-cost-allocation-adapter.test.ts`; service integration tests | Implemented and tested; exact-head CI passed |
| Component-only reports do not persist as complete combined-allocation provenance | Component-only reads skip canonical combined provenance persistence | `tests/business-start-date-cost-allocation-service.test.ts` | Implemented and tested; exact-head CI passed |
| Full-Cost has independent Fuel, Maintenance, dated-cost and distance readiness; withheld results have reasons and no numeric value | `packages/domain/src/full-cost-breakeven.ts`; rendered `PerformanceFullCostReadinessPanel` | `tests/full-cost-breakeven.test.ts`; zero-distance and source-failure regressions | Implemented, tested and rendered in Performance browser acceptance |
| Performance source reads fail independently and retain successful source rows | `packages/application/src/performance-calculation-service.ts`; typed source readiness domain/panel | `tests/performance-source-readiness.test.ts`; `tests/performance-calculation-service.test.ts` | Implemented and tested; rendered Performance acceptance checks nine source outcomes and provenance |
| Fuel failure does not withhold independently verified Maintenance; Maintenance failure does not erase independently supported Fuel/other costs | Full-Cost source-specific readiness and Performance orchestration | Full-Cost and Performance source-isolation regressions | Implemented and tested; rendered Full-Cost panel verifies withheld components do not leak numeric values |
| Revenue, EMI, Compliance and manual pre-business-cost failures remain independent | Performance orchestration settles independent reads and records unavailable reasons | `tests/performance-calculation-service.test.ts` | Implemented and tested; Performance failure/retry acceptance is part of web CI |
| Driver Target uses real selected-period and lifetime Full-Cost, not an aggregate-cost substitute | `PerformanceOperatingCostAdapterV1.calculateFullCost()`; `performance-driver-target-v1.ts` | `tests/performance-operating-cost-adapter.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Implemented and tested; rendered Performance dashboard acceptance passed |
| Driver Target requires all Full-Cost components, shared Business Start Date, vehicle identity, confirmed distance and verified revenue | Driver Target readiness projection and Full-Cost prerequisite/component panel | `tests/performance-driver-target-v1.test.ts`; service integration tests | Implemented and tested; rendered Performance acceptance checks three shared prerequisites and nine cost components |
| Active working days use authoritative Work/Shift and submitted ride/cancellation evidence, preserving 04:00 operational dates | Full-Cost active-day component matches submitted trip context to finalized Work daily-distance shift identity/date | Full-Cost boundary/shift mismatch tests; Driver Target service tests; Android Room active-day parity | Implemented and tested; rendered Performance acceptance shows active-day source/provenance |
| Missing active-day evidence differs from verified zero active days | Explicit active-day readiness; complete Work evidence may prove zero | `tests/performance-driver-target-v1.test.ts`; `tests/full-cost-breakeven-zero-distance-maintenance.test.ts` | Implemented and tested; exact-head CI passed |
| Monthly target remains fixed monthly rupee surplus above Full-Cost; only the startup month is prorated, later months are full, and daily Passbook pacing is calendar-day based | Driver Target domain projection and Performance target presentation | `tests/performance-driver-target-v1.test.ts`; rendered Passbook acceptance | Owner-approved in Addenda J/L; domain tests and rendered acceptance now cover calendar-day pacing across the startup month and a later full month, including a partial viewing range. Exact-head six-gate CI remains pending before C-02 closure |
| Daily/lifetime Full-Cost reconciliation and source-revision/schedule mismatch rejection | Driver Target readiness reconciliation and snapshot identity checks | `tests/performance-driver-target-v1.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Implemented and tested; exact-head CI passed |
| Passbook surplus uses verified revenue less Full-Cost and withholds claims when dependencies are unavailable | Performance Passbook projection from Full-Cost daily/monthly results | Driver Target domain/service tests; rendered Passbook unavailable assertion | Implemented, tested and rendered |
| Maintenance correction history displays corrected expense and visit values | `scripts/maintenance-correction-browser-acceptance.mjs` | Maintenance correction service and provenance tests | Rendered Maintenance correction/history acceptance passed in exact-head web CI |
| Fuel form can be opened without an active shift; draft resumes; purchase is retry-safe | `scripts/fuel-entry-browser-acceptance.mjs`; `scripts/fuel-submission-state-browser-acceptance.mjs` | Fuel purchase, draft recovery and submission-state tests | Rendered Fuel acceptance passed in exact-head web CI |
| Work shift and trip transitions preserve closeout/operational-day evidence | `scripts/driver-workflow-browser-acceptance.mjs`; `scripts/driver-workflow-boundary-acceptance.mjs` | Work workflow, 04:00 boundary and Room parity tests | Rendered Work acceptance and Android gates passed in exact-head CI |
| Admin Challan uses Payment date and unpaid obligation is not treated as paid cost | `scripts/admin-form-browser-acceptance.mjs` | Paid/unpaid date projection and Full-Cost/Performance adapter tests | Rendered Admin Challan form acceptance passed in exact-head web CI |
| Admin calculation diagnostics are presented in the rendered Admin UI with calculation-specific source state | `AdminPerformanceSettingsSection` within existing Business → Performance section | `scripts/admin-form-browser-acceptance.mjs` now refreshes and asserts source readiness, active-day/target rows and source revisions | Implemented; exact-head browser and Android CI pending |

### Screen acceptance matrix — exact head `caeb56458ed92fc909187f8c0bb2024dcf177cbb`

| Screen / surface | Rendered acceptance evidence | Status |
|---|---|---|
| Work / Shift | `driver-workflow-browser-acceptance.mjs` plus 04:00 boundary acceptance; Android Room/workflow gates | Passed exact-head CI |
| Fuel entry | `fuel-entry-browser-acceptance.mjs` and `fuel-submission-state-browser-acceptance.mjs` | Passed exact-head CI |
| Admin Challan | `admin-form-browser-acceptance.mjs` verifies Payment date form label and submission | Passed exact-head CI |
| Maintenance history | `maintenance-correction-browser-acceptance.mjs` verifies corrected expense and visit values/history | Passed exact-head CI |
| Full-Cost Breakeven | Rendered Performance Full-Cost readiness panel verifies shared prerequisites, nine components, active-day provenance and withheld-value behavior | Passed exact-head CI |
| Performance / Driver Target / Passbook | `performance-screen-browser-acceptance.mjs` verifies startup-only selected-period/monthly targets, nine source outcomes, Full-Cost, active days, Passbook withholding and provenance. `performance-control-failure-browser-acceptance.mjs` now renders a complete Passbook fixture and checks daily cumulative values on the startup date, startup-month end, next-month dates and a partial viewing range | Rendered daily pacing is explicitly covered by the complete-fixture browser harness; exact-head CI must pass before the screen acceptance is closed |
| Admin calculation diagnostics | `AdminPerformanceSettingsSection` renders read-only calculation source readiness/reasons, affected downstream calculations from the dependency graph, active-driving-day and Driver Target dependency states, snapshot identity and source revisions; `admin-form-browser-acceptance.mjs` exercises these rendered details | Implemented; rendered Admin diagnostics browser acceptance passed on exact head `5785aa5557c670a99f496e9c6d01a9b679b71ed4`; Android and integrated gates pending |

### Cross-cutting acceptance still requiring explicit closure

- **Snapshot fences audited and covered:** repository-wide before/after revision fence is captured around source preparation/reads and rejects changed business-record revisions (`AuthoritativeRecordSnapshotBoundaryV1`; `tests/performance-calculation-service.test.ts`, including restore-journal churn exclusion). Per-source snapshot identities are compared before/after; Business Start Date/fixed-cost identities must match; repeated source IDs at conflicting revisions/schedule versions are rejected (`performance_source_snapshot_changed_during_calculation`, `performance_source_snapshot_revision_mismatch`, `performance_source_revision_conflict`). Exact-head CI passed these regressions on `caeb564`.
- **Source failure isolation:** EMI versus Compliance is covered in both directions; Fuel-unavailable with Maintenance available is covered. A reverse Maintenance-unavailable/Fuel-available regression has now been added in `tests/performance-source-readiness.test.ts` on `761c5e8`; exact-head CI is running and must pass before this row is closed.
- Verify shared prerequisites (Business Start Date, vehicle identity and confirmed business distance) are represented as explicit readiness results with provenance, and that incomplete prerequisites do not produce a complete-looking target.
- Fuel historical interval maturation/backfill was completed by merged PR #116 with six-gate exact-head CI evidence. Physical phone/OEM acceptance remains separately deferred.

## Later phases — current status

| Scope | Status | Evidence / remaining work |
|---|---|---|
| Contract, typed readiness and dependency graph | Complete on Phase 0 exact head | Earlier evidence retained below |
| Challan Payment date and submitted cancellation/active-day semantics | Complete on Phase 1 exact head | Earlier evidence retained below |
| Independent source reads and typed Full-Cost/Performance readiness | Implemented and regression-tested on current head | Exact-head CI green; finish cross-cutting snapshot-fence audit |
| Driver Target Full-Cost and active-day integration | Implemented and regression-tested on current head | Exact-head CI green; rendered Performance acceptance passed |
| Work, Fuel, Challan, Maintenance, Full-Cost and Performance screen acceptance | Passed on current head | See screen matrix above |
| Admin calculation-diagnostics rendered acceptance | Rendered browser acceptance passed on exact head `5785aa5557c670a99f496e9c6d01a9b679b71ed4`; full cross-platform CI pending | Android Room-backed Admin entry-path and integrated gates still running |
| Fuel historical maturation and automatic historical backfill | Implemented and automated-verified in merged PR #116 | Exact head `ecfecff777976fe739cba70587102d7b018bd3e7`; six-gate run #47582143758 |
| Physical phone testing | Deferred to final stage | Not represented as completed by browser/Android CI |

## Evidence log

| Date | Commit / PR head | Evidence | Result |
|---|---|---|---|
| 2026-12-05 | `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | CI run #6708 completed successfully: web, Android, architecture, encrypted backup/restore and integrated regression gate passed; production geocoder verification skipped | Green for this exact Phase 0 head |

| 2026-12-05 | `b14a8a63f316aaa28d5af6068ec73e14f9a25c88` | Phase 1 started: Admin Challan form date relabelled to Payment date; projection comment and form-mapping assertion updated | New head requires fresh CI; rendered UI verification and cancellation/workday integration evidence remain pending |
| 2026-12-05 | `6076a93e8d41c5ffbdcd2c44484ef8c8cef5eb12` | Phase 1 Admin Challan Payment date relabel and form regression added; CI #6717 exposed stale browser selector `Issue date` | CI failed only at rendered Admin form selector; selector corrected in next commit |
| 2026-12-05 | `84e86d7918bedceaea010e87e277294f8e636126` | Updated rendered Admin form acceptance selector to Payment date | Awaiting new CI |
| 2026-12-05 | `8dbb9c6a6f784fba4e14d8f3aab2da408117709c` | Added daily paid/unpaid payment-date test and pending cancellation source exclusion test | Awaiting new CI |
| 2026-12-05 | `6b4bce63d580488e7833636ec0a7a7f3821f4936` | Added Full-Cost paid challan payment-date projection test and Performance adapter date/provenance test | Awaiting new CI |
| 2026-12-05 | `6339bf8663b4fd3f1c4ce81f44236b53a41e72f7` | Explicit zero-fee cancellation asserted as an active day in Full-Cost browser service test and Android Room/WebView parity projection | Included in final green CI run #6742 |
| 2026-12-05 | `5b9bd70ccecc00770b885e77156e4f0aa578d963` | Corrected stale rendered Admin Challan selector from Issue date to Payment date; CI run #6742 completed successfully: architecture, full web regression/build and rendered acceptance, Android Gradle/unit/instrumentation plus required Room/workflow/backup gate, production geocoder, cross-platform encrypted backup restore, and integrated regression gate all passed | Phase 1 closed on this exact tested implementation head |

| 2026-12-05 | `de683773d604630c47cf57e19e439e2b999cfeb6` | Isolated Full-Cost challan payment-date test into a focused file to preserve the repository's 400-line test-file architecture limit | Awaiting exact-head CI |


## Phase 1 closeout decision

Phase 1 is closed. The final tested implementation head is `5b9bd70ccecc00770b885e77156e4f0aa578d963` (CI run #6742, all required jobs successful). The traceability rows above record implementation, automated test, and rendered-screen evidence separately. Phase 2 may now begin under the approved scope; no PR merge is authorized or performed.

| 2026-12-05 | `70c68142fef74e43ebddb40b43a249f5d617ef65` | Added direct regression proving EMI-only reports do not call Compliance reads, Compliance-only reports do not call loan reads, and component-only reports do not persist as canonical combined provenance. Performance adapter now consumes separate reports. | Awaiting exact-head CI; Phase 2 remains in progress |


| 2026-12-05 | `1ad64bd7ce43a6197ccb6f6d65c6908e467ae90b` through `179d28f4f03e692adc490005d239ea901803839a` | Performance orchestration now settles independent reads and records unavailable source reasons; fixed-cost adapter independently captures EMI/Compliance snapshots; added Revenue-failure and EMI-failure regressions. | CI pending on current head; rendered-screen and full no-value semantics remain outstanding |


| 2026-12-05 | `3579206158ab04e3fd5418211474b4b8a29a2557` | Added typed per-source Performance readiness for Revenue, Fuel, Maintenance, dated operating costs, EMI, Compliance, manual recovery, source completeness and Driver Target; added isolated source failure, verified-zero, incomplete-source and Fuel/Maintenance independence regressions; rendered Performance acceptance checks all eight components and provenance | Awaiting exact-head CI and rendered PWA result; broader Phase 2 remains in progress |


## Driver Target — Full-Cost and active-working-day integration

**Status: implementation committed on the current PR branch; exact-head automated CI and rendered acceptance are pending.** This slice preserves the frozen monthly target rule: the configured rupee amount is a fixed monthly surplus above Full-Cost Breakeven. Active-working-day evidence is required for classification and averages, but never prorates the target.

| Requirement | Implementation | Automated coverage | Rendered verification |
|---|---|---|---|
| Use actual Full-Cost for selected period and lifetime target position | `PerformanceOperatingCostAdapterV1.calculateFullCost()` calculates both periods from the same prepared Full-Cost source projection; `PerformanceCalculationServiceV1` passes both results to the domain target projection | `tests/performance-operating-cost-adapter.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Pending exact-head CI |
| Require all Full-Cost components and shared Business Start Date, vehicle and confirmed-distance prerequisites | `performance-driver-target-v1.ts` withholds target values and reasons when any Full-Cost component/prerequisite is incomplete or unavailable | `tests/performance-driver-target-v1.test.ts` | Existing rendered Performance Full-Cost readiness panel acceptance; exact-head CI pending |
| Require authoritative active-working-day evidence; preserve 04:00 shift/trip assignment | Consumes Full-Cost's active-day result built from submitted trip/cancellation context matched to finalized Work daily-distance shift IDs and immutable operational dates | Existing `tests/full-cost-breakeven-service.test.ts` boundary/shift mismatch cases; new zero-distance Maintenance coverage | Existing rendered distance history and active-day acceptance; exact-head CI pending |
| Distinguish missing active-day evidence from a valid zero-active-day period | Target requires complete distance evidence; zero qualifying days is valid when Work distance evidence is complete. Maintenance cost is verified zero when complete distance evidence proves zero business km | `tests/performance-driver-target-v1.test.ts`; `tests/full-cost-breakeven-zero-distance-maintenance.test.ts` | Pending exact-head CI |
| Reconcile Full-Cost with Performance daily/lifetime costs and reject mixed source revisions/schedules | Current target-readiness implementation reconciles Full-Cost while excluding the separately recovered manual pre-business amount; Addendum L now requires the shared manual + EMI + Compliance pool to be included in the Full-Cost basis | `tests/performance-driver-target-v1.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Existing tests are not proof of Addendum L conformance; update and rerun under C-01/C-03 |
| Calculate Passbook surplus from gross verified revenue less Full-Cost | When lifetime target readiness is available, the Passbook is rebuilt from the same Full-Cost daily results; monthly positions use Full-Cost monthly totals | `tests/performance-driver-target-v1.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Pending exact-head CI |
| Verify Maintenance history after correction | Browser acceptance now checks corrected expense and visit values in the rendered Maintenance history, not only persistence and aggregate total | `scripts/maintenance-correction-browser-acceptance.mjs` | Pending exact-head CI |

Fuel historical maturation/backfill is automated-verified by merged PR #116. If a required effective rate or historical source remains incomplete for a particular record/date, Full-Cost and Driver Target must still be withheld rather than substituting a partial cost total.


## Exact-head acceptance evidence — 2026-12-05

- Tested PR head: `caeb56458ed92fc909187f8c0bb2024dcf177cbb`.
- Push CI run #7059 / run ID `47545546997`: web, architecture, Android, cross-platform encrypted backup restore and integrated regression gate succeeded; production geocoder verification was skipped for the push event.
- Pull-request CI run #7060 / run ID `47545554676`: web, architecture, Android, cross-platform encrypted backup restore, production geocoder verification and integrated regression gate succeeded.
- The web workflow includes rendered PWA acceptance for Maintenance correction/history, Compliance overview, Admin workspace/forms and persistence retry, Fuel draft/submission recovery, Work shift transitions, Performance calculations/dashboard and Performance refresh failure/retry.
- These CI results close the exact-head automated gates; they do not close the separately identified Admin calculation-diagnostics rendered acceptance or the explicit two-fence code/test audit above.
- PR #115 was merged on 2026-12-07; its former draft/unmerged status is historical. No merge authorization is implied for currently open draft PRs.


## Acceptance-matrix follow-up — 2026-12-05

- Snapshot-fence audit completed against `packages/application/src/performance-calculation-service.ts`, `packages/application/src/authoritative-record-snapshot-boundary.ts`, and `tests/performance-calculation-service.test.ts`. Both the repository-wide before/after fence and per-source identity/revision fences have direct regression coverage.
- Added the missing reverse-direction Maintenance failure isolation regression at commit `761c5e8b5b42cf854c9092f8665de0d87c5f6d8a`: a Maintenance accrual readiness failure must not withhold a verified Fuel result or dated platform-fee result. Exact-head CI is pending for this addition.
- Admin calculation-diagnostics rendered acceptance remains open. Existing `tests/local-diagnostics.test.ts` verifies privacy-safe local diagnostic persistence/export, not a rendered Admin calculation-readiness/diagnostics screen.


## Admin calculation diagnostics slice — 2026-12-05

- Added a read-only **Business → Performance → Calculation diagnostics** panel; no new accordion section or Admin restructuring.
- Admin can select an operational calendar date and refresh the authoritative Performance calculation.
- The panel renders per-source readiness and withheld reasons, active-driving-day and Driver Target readiness, snapshot identity, and source revision references. It does not mutate records or block Work.
- Browser acceptance now exercises the rendered panel, including source readiness, source revisions, active-day and target dependency rows.
- Unit-level local diagnostics remain a separate privacy-safe event store; this panel presents calculation-specific source state rather than exposing raw diagnostic payloads.
- Implemented on the PR branch; exact-head CI and rendered acceptance execution are pending.


## Cross-cutting source-failure and rendered Admin diagnostics closure slice — 2026-12-05

- Added the rendered Admin calculation diagnostics surface inside the existing Business → Performance section. It shows per-source readiness and reasons, active-driving-day and Driver Target dependency status, snapshot identity, and source revision references. It is read-only and does not block Work.
- Added browser acceptance for the rendered diagnostics panel. The diagnostics title uses a subordinate heading so existing Admin form field-scoping acceptance continues to resolve the Pre-business costs form correctly.
- The Android Room-backed Admin entry-path acceptance exposed a heading-scope regression when the diagnostics panel was inserted before the Pre-business costs form. Corrected the heading level without changing the form or its fields.
- Added the reverse EMI/Compliance failure regression: unavailable Compliance must preserve verified EMI rows while marking Compliance unavailable and withholding actual profit.
- Added fixed-cost adapter-level failure isolation: a rejected Compliance report does not erase canonical EMI rows; the Compliance list rejects explicitly and completeness records its unavailable reason while EMI remains complete.
- The reverse Fuel/Maintenance failure regression and repository/per-source snapshot fences remain part of this acceptance slice.
- Exact-head CI is required to close these changes; do not infer success from the earlier green head. Fuel historical maturation/backfill and physical phone testing remain deferred.


## Current exact-head verification update — 2026-12-05

- Current PR head: `5785aa5557c670a99f496e9c6d01a9b679b71ed4`.
- Exact-head architecture gate passed.
- Exact-head web regression, build, and rendered PWA acceptance passed. This includes the Admin calculation diagnostics panel, Performance dashboard and retry, Work, Fuel entry/recovery, Maintenance correction/history, Compliance overview, Admin forms, Timeline, and encrypted BackupPanel browser acceptance.
- Android Room-backed instrumentation and dependent cross-platform backup/restore plus integrated regression gates are still running. Do not mark the full CI matrix green until those gates finish.
- The prior Android failure on `06abd678` was traced to the Admin heading selector ambiguity; fixed by making Calculation diagnostics a subordinate heading. The reverse EMI/Compliance regression was moved into the existing source-failure suite to remain within the architecture file-size gate.


## Admin affected-calculation diagnostics refinement — 2026-12-05

- The Admin diagnostics panel now computes and displays downstream affected calculation components for each mapped failed/incomplete source dependency using the shared calculation dependency graph.
- Active-driving-day readiness shows the downstream calculation impact of Work shift evidence.
- Browser acceptance now asserts that the affected-calculation explanation is rendered alongside source readiness, reasons and revision references.
- Exact-head CI is pending for this refinement.


## Full-Cost source-read isolation and rendered readiness — implementation added, CI pending

- `packages/application/src/full-cost-breakeven-service.ts` now settles independent source reads separately. Business-expense entries/output, trip financials, Work authoritative records/snapshot capture, Fuel purchase/rate history, Maintenance, correction references and historical trip backfills retain their own failure reasons.
- Vehicle identity and the Business Start Date allocation remain shared prerequisites and fail closed with explicit prerequisite errors; operating-configuration and final snapshot-consistency fences remain in force.
- Failed expense reads withhold dated expense components without erasing independent EMI/Compliance, Fuel or Maintenance results. Failed trip reads withhold miscellaneous trip-dependent costs and active-working-day classification while preserving confirmed Work distance and unrelated components. Failed Work reads withhold confirmed distance/active-day readiness without erasing independently readable dated/fixed costs.
- `packages/domain/src/full-cost-breakeven.ts` now requires every declared source dependency for each component. Miscellaneous expenses require business-expense, trip-financial and historical-trip-backfill readiness; active-working-day classification has its own readiness state, separate from confirmed distance.
- Added focused service regressions in `tests/full-cost-breakeven-source-failures.test.ts` for expense failure, trip failure, Work snapshot/read failure and shared-prerequisite fail-closed behavior.
- Added a rendered component regression in `tests/full-cost-breakeven-readiness-panel.test.tsx` proving the failed component reason is shown, its amount is withheld, and independent EMI remains numeric.
- Extended `scripts/performance-screen-browser-acceptance.mjs` to inspect all seven cost-component rows and reject numeric values for any unavailable/incomplete component.
- Exact-head CI, including typecheck/build, architecture limits, unit tests and rendered browser acceptance, is pending. This slice is not complete until CI is green and any failures are corrected.
- Fuel historical backfill and physical phone testing remain deferred; PR #115 remains draft and unmerged.


## Full-Cost component source isolation — implementation complete, exact-head CI pending

- FullCostBreakevenService now settles independent business-expense, trip-financial, Work-record, Fuel purchase/rate, and allocation reads separately. Maintenance, correction-reference, and historical trip-backfill reads also retain component-specific failures.
- EMI and Compliance now use their independent getEmiReport() and getComplianceReport() paths. A failed EMI read withholds EMI only; a failed Compliance read withholds Compliance only. Both reports must agree on Business Start Date, settings source identity, and settings revision. If neither report is available, or the identities disagree, the shared allocation prerequisite fails closed.
- Business-expense correction-reference failures are scoped to platform fees, paid traffic challans, or miscellaneous expenses. Fuel correction failures remain scoped to Fuel. A failed expense-entry/daily-output read withholds all dated expense categories because both are required to build that projection.
- Confirmed Work distance is a shared prerequisite for Fuel and Maintenance. Fuel readiness does not depend on Maintenance accrual readiness, and Maintenance readiness does not depend on Fuel rate readiness. Active-working-day classification is separately gated by trip-financial reads.
- A Work record read failure after a coherent snapshot has been captured withholds confirmed distance, Fuel and Maintenance while preserving independently verified dated expenses and fixed allocations. Failure to capture or verify the shared repository snapshot, vehicle identity, operating configuration, or Business Start Date allocation remains fail-closed.
- Maintenance reconciliation was extracted to packages/application/src/full-cost-breakeven-maintenance-projection.ts; fixed allocation reads and component readiness mapping are isolated in packages/application/src/full-cost-breakeven-allocation-read.ts and packages/application/src/full-cost-breakeven-source-completeness.ts to preserve architecture size limits.
- Service regressions in tests/full-cost-breakeven-source-failures.test.ts cover expense, trip, Work, shared prerequisite, independent EMI/Compliance, and per-category correction-reference failures. tests/full-cost-breakeven-readiness-panel.test.tsx verifies rendered failure reasons, withheld numeric amounts, and surviving independent values.
- scripts/performance-screen-browser-acceptance.mjs checks all seven cost-component rows and rejects numeric amounts for unavailable/incomplete components.
- The latest source head passed web regression/build/rendered PWA and architecture gates. Android and dependent backup/restore gates were still running at the time of this documentation update; exact-head CI must be rerun after this documentation commit.
- Fuel historical backfill and physical phone testing remain deferred. PR #115 remains draft and unmerged.


## Phase 3 — Fuel historical maturation (PR #116)

**Status:** Implementation in progress on `feature/fuel-historical-maturation`. The historical interval projection and Full-Cost integration are committed; exact-head CI and all cross-platform/UI acceptance gates remain pending. Do not mark this phase complete until they pass.

| Requirement | Implementation | Automated regression coverage | Status |
|---|---|---|---|
| Derive daily historical Fuel from completed full-to-full intervals and exact Work odometer overlap | `packages/application/src/full-cost-breakeven-fuel-historical-allocation.ts`; `full-cost-breakeven-fuel-projection.ts` | `tests/full-cost-breakeven-fuel-historical-allocation.test.ts` | Implemented; CI pending |
| Exclude opening baseline and personal odometer gaps; include partial and closing purchases | Existing `calculateFuelIntervals` consumed by historical allocation | Historical allocation regression suite | Implemented; CI pending |
| Withhold open intervals, incomplete Work allocations and unsupported dates | Historical allocation emits incomplete daily status/reason; Fuel readiness updated independently | Open interval, unallocated Work and partial coverage cases | Implemented; CI pending |
| Recompute from corrected source revisions and remain deterministic on retry | Projection rebuilt from corrected purchase snapshot; correction refs retained by Full-Cost | Corrected purchase revision and retry determinism case | Implemented; CI pending |
| Fuel failures do not prevent Maintenance processing | Fuel projection catches calculation errors and marks only Fuel readiness incomplete; Maintenance projection remains separately invoked | Existing source-isolation suite; targeted regression pending | Implemented; CI pending |
| Rendered Full-Cost/Performance values and readiness | Existing rendered Performance surfaces consume Full-Cost projection | Pending | Pending |
| Browser–Android/Room parity | Shared Work source facts are preserved; native projection parity has not yet been implemented/verified | Pending | Pending |
| Encrypted backup/restore and restored recomputation | Existing Work/Fuel source backup coverage; historical derived projection is recomputed, not persisted | Pending | Pending |

## Phase 2 closeout — 2026-12-06

**Status: closed on PR #115 head `aaaa7d2257323fb23ffbb51e90baa0f82c4677bb`.** Exact-head pull-request CI run #7290 (run ID `47565920753`) passed all six required jobs: web regression/build/rendered PWA acceptance, architecture, Android Room/workflow/backup reliability, production geocoder verification, cross-platform encrypted backup restore, and integrated regression gate. The web acceptance includes the rendered Admin calculation-diagnostics panel, Full-Cost readiness, Performance/Driver Target/Passbook, Work/Shift, Fuel entry, Maintenance history and Admin forms.

This closeout supersedes older Phase 2 entries above that say the Admin diagnostics browser acceptance or exact-head Android/backup gates are pending. Physical phone testing remains deferred to the final stage. PR #115 remains draft and unmerged.

**Phase numbering:** this repository-wide ledger defines independent source reads/readiness, Full-Cost composition and Driver Target as Phase 2 (PR #115). Fuel historical maturation/backfill is Phase 3 (PR #116); the Fuel implementation plan's local sequence numbering does not rename the repository-wide phases.

## Phase boundary correction — authoritative plan checked 2026-12-06

The approved phase plan at `docs/CALCULATION_INPUT_DEPENDENCY_INVESTIGATION.md` defines **Phase 2** as independent source boundaries **and historical Fuel rate maturation** (Phase 2, items 1–6 at lines 943–953). Therefore:
- PR #115 closes the source-isolation implementation slice only; its exact-head CI run #7290 / `47565920753` passed all six required jobs.
- PR #116 is the remaining Phase 2 Fuel-maturation/backfill slice. It is not Phase 3.
- Phase 2 remains OPEN until PR #116's full acceptance is complete: correction/reversal and retry coverage, rendered Full-Cost/Performance historical values and withheld states, explicit browser–Room parity, explicit encrypted backup/restore recomputation from restored Fuel + Work facts, updated acceptance evidence, and green exact-head CI.
- Phase 3 must not begin before those gates are closed. Physical phone testing remains deferred to the final stage and is not represented as completed by CI.
- Earlier entries in this ledger that label PR #116 as Phase 3 or declare overall Phase 2 closed are superseded by this correction.

## Phase 2 — Fuel historical maturation closeout update — 2026-12-06

This section supersedes the older ledger headings above that label PR #116 as Phase 3. The authoritative phase plan includes historical Fuel rate maturation in Phase 2. Phase 2 is **still open** pending the latest shared-fixture Android Room parity CI.

| Requirement | Implementation / evidence | Automated verification | Status |
|---|---|---|---|
| Historical daily Fuel allocation from completed full-to-full intervals and exact confirmed Work odometer overlap | `packages/application/src/full-cost-breakeven-fuel-historical-allocation.ts` integrated through Full-Cost Fuel projection | `tests/full-cost-breakeven-fuel-historical-allocation.test.ts` | Passed run #47576446433 on exact head `6b68596e8ce20277833f2ea8d5979283f97fb73a` |
| Multiple intervals, purchase correction/reversal, odometer regression, Work-distance correction and deterministic retry | Same derived projection; no second persisted authority | Historical allocation regression suite | Passed run #475764 |
| Fuel-only failure isolation from Maintenance | Fuel projection readiness is scoped to Fuel; Maintenance accrual remains independent | `tests/full-cost-breakeven-fuel-service-integration.test.ts` and source-isolation suite | Passed run #475764 |
| Rendered historical amount, withheld state and component-specific provenance | `PerformanceFullCostReadinessPanel` consumes Full-Cost component results and distinct Fuel/Work refs | `tests/full-cost-breakeven-readiness-panel.test.tsx` | Passed run #475764 |
| Encrypted browser backup/restore recomputes historical allocation from restored Fuel + Work source facts | Browser snapshot export/encrypt/decrypt/restore then re-runs the historical projection | `tests/business-expenses-backup.test.ts` | Passed run #475764 |
| Browser–Android/Room parity over identical canonical Fuel + Work facts | Shared fixture `android/app/src/androidTest/assets/fuel-historical-projection-v1.json`; TypeScript projection test and Android Room round-trip/backup-restore test consume it | `tests/full-cost-breakeven-fuel-room-parity.test.ts`; `FuelHistoricalRoomParityTest.kt` | Added at `30168c6`; exact-head CI pending |
| Physical device operation | Deferred until final stage by explicit project decision | Manual phone test | Deferred; not a CI gate |

**Exact-head CI evidence:** run #47576446433 passed all six required jobs on `6b68596e8ce20277833f2ea8d5979283f97fb73a`: web, architecture, Android, production geocoder verification, cross-platform encrypted backup/restore, and integrated regression. This does not yet cover the newly added shared-fixture Room parity test at `30168c6`.

**Phase boundary:** PR #116 remains the Phase 2 Fuel-maturation/backfill slice, not Phase 3. Keep Phase 3 paused until the shared fixture's browser and Android tests pass on the same exact head, all six required CI jobs are green on that head, and the acceptance matrix is updated with that evidence. PR #116 remains draft and unmerged.


## Phase 2 Fuel historical maturation — final exact-head verification — 2026-12-06

**Automated acceptance: complete.** Exact-head CI run #47582143758 passed all six required jobs on `ecfecff777976fe739cba70587102d7b018bd3e7`.

| Requirement | Evidence | Status |
|---|---|---|
| Historical interval projection, corrections/reversals, deterministic retry and exact Work odometer overlap | `tests/full-cost-breakeven-fuel-historical-allocation.test.ts`; web regression on exact head | Passed |
| Fuel-only failure isolation; Maintenance remains independent | `tests/full-cost-breakeven-fuel-service-integration.test.ts` and source-isolation suite | Passed |
| Rendered Full-Cost historical amount, withheld states and Fuel/Work provenance | `tests/full-cost-breakeven-readiness-panel.test.tsx`; rendered browser acceptance on exact head | Passed |
| Browser encrypted backup/restore recomputes from restored Fuel + Work source facts | `tests/business-expenses-backup.test.ts`; cross-platform encrypted backup restore gate | Passed |
| Shared browser–Android Room parity using identical canonical fixture | `tests/full-cost-breakeven-fuel-room-parity.test.ts`; `FuelHistoricalRoomParityTest.kt` | Passed |
| Android Room snapshot export, clear, restore and source-envelope/provenance verification | `FuelHistoricalRoomParityTest.kt`; Android job on exact head | Passed |
| Architecture, web/rendered PWA, Android, production geocoder, encrypted cross-platform restore, integrated regression | CI run #47582143758 on `ecfecff777976fe739cba70587102d7b018bd3e7` | All six passed |

The Android failure on the preceding head was a test-fixture defect: Fuel purchases referenced a Vehicle record that the fixture omitted. The test graph now contains the valid Vehicle-owned envelope and asserts it survives Room restore. Native relationship validation remains strict and unchanged.

**Remaining non-CI item:** physical phone testing remains deferred to the agreed final stage. This does not invalidate the six green automated gates and is not represented as completed.

**Phase boundary:** PR #116 completes the remaining Phase 2 Fuel historical maturation/backfill automated acceptance. Phase 3 remains paused until explicit project closeout authorization. PR #116 remains draft and unmerged.


## Phase 3 — Full-Cost composition

**Status: implementation in progress on draft PR #117.** Product authority is Breakeven Contract v2.1 Addendum K, explicitly approved 2026-12-06. It retains the dependency plan's two outputs: Operating Breakeven excludes traffic challans; Full-Cost Breakeven includes paid traffic challans. Driver Target uses the explicit Full-Cost output. PR #117 remains stacked on PR #116; neither PR is merged.

| Requirement | Implementation | Automated regression | Status |
|---|---|---|---|
| Versioned two-output contract supersedes old single-output restriction | `docs/BREAKEVEN_AND_DRIVER_TARGET_CALCULATION_CONTRACT.md` Addendum K; dependency plan reconciliation | Documentation review | Recorded |
| Both outputs derive from the same source projection and period | `calculateFullCostBreakevenV1` composes both summaries from canonical daily rows, component readiness and shared prerequisites | `tests/full-cost-breakeven.test.ts` | Implemented; aggregation assertions cover daily, weekly, monthly and yearly totals |
| Paid traffic challans excluded from Operating and included in Full-Cost | Output composer includes challans only in Full-Cost | `tests/full-cost-breakeven.test.ts` | Implemented |
| Challan correction-source failure does not block Operating | Category-specific correction readiness is separate from shared business-expense readiness | `tests/full-cost-breakeven-source-failures.test.ts`; domain failure-isolation test | Implemented; Operating remains complete and Full-Cost total is withheld |
| First-use partial component visibility; no complete-looking total | Each output exposes a verified subtotal; complete total is omitted while required components are withheld | `tests/full-cost-breakeven.test.ts`; `tests/full-cost-breakeven-readiness-panel.test.tsx` | Implemented |
| Rendered Performance readiness shows separate outputs and withheld reasons | `PerformanceFullCostReadinessPanel` renders Operating and Full-Cost independently | Rendered component test and full Performance PWA acceptance | Implemented |
| Driver Target is based on explicit Full-Cost output | Target readiness, daily reconciliation, lifetime reconciliation and monthly target positions now consume `fullCostBreakeven`, not the legacy aggregate | `tests/performance-driver-target-v1.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Implemented |
| Historical Fuel corrections rebuild affected Full-Cost results without changing Maintenance accruals | Projection is recomputed from corrected Fuel source revisions and exact Work odometer evidence; no cached derived authority is introduced | `tests/full-cost-breakeven-fuel-service-integration.test.ts`; historical allocation correction/retry suite | Implemented; integration test verifies Fuel and Full-Cost change while Maintenance remains unchanged |
| Browser–Android/Room parity and encrypted restore | Shared canonical Fuel/Work fixture and restored semantic calculation parity gates | Phase 2 Room parity and current Phase 3 exact-head CI | Phase 2 parity passed; Phase 3 current run pending |
| Architecture, web, rendered PWA, Android, production geocoder, encrypted backup restore and integrated regression | Required six CI gates | Run #47587530327 passed on earlier Phase 3 head `05c230502e02bad1607dfd6e82c4e5fa1c3ce2d4`; run #47589490034 is running on `f8847f6aa12c75ed7275e6d01c183e2ae8ef7fa7` | Current exact-head verification pending |

**Current exact-head verification:** run #47589490034 targets `f8847f6aa12c75ed7275e6d01c183e2ae8ef7fa7`. Architecture and web (including full web regression, build and rendered PWA acceptance) have passed. Android is still running; production geocoder, encrypted backup/restore and integrated regression have not yet reported final results. Do not claim this head green until all six gates pass on this exact SHA.

**Scope and phase boundary:** No Performance redesign, Phase 4, unrelated Admin restructuring or physical phone testing is included. Physical phone testing remains deferred to the agreed final stage. PR #117 remains draft and unmerged; PR #116 remains untouched, draft and unmerged.


## Phase 3 exact-head CI and audit continuation — 2026-12-06

This entry supersedes the stale Phase 3 CI status immediately above. PR #117 head `b1b91d72f3e58b46c8a6542972fdaf9720e85670` passed exact-head CI run **#47590047946**. All six required gates completed successfully: web regression/build/rendered PWA, architecture, Android, production geocoder verification, cross-platform encrypted backup/restore, and integrated regression. The earlier references to runs #47587530327 and #47589490034 as the current or pending verification are historical and no longer describe the current head.

| Phase 3 acceptance area | Current evidence | Audit status |
|---|---|---|
| Two independent outputs and paid-challan inclusion rule | Addendum K; domain tests verify Operating excludes paid challans and Full-Cost includes them | Implemented and tested |
| Challan-only source failure isolation | Service and domain failure tests; Operating remains complete while Full-Cost withholds its total | Implemented and tested |
| Period aggregation | Daily, ISO-week, calendar-month and calendar-year totals are composed from canonical daily rows | Implemented and tested; continue auditing edge cases and reconciliation |
| Driver Target uses Full-Cost | Driver Target integration now reads explicit `fullCostBreakeven` totals | Implemented and tested |
| Historical Fuel correction propagation | Integration test changes corrected Fuel purchase revision, recalculates the affected date, preserves Maintenance accrual, and exposes the new Fuel provenance | Implemented and tested for the exercised date/revision path |
| Browser/Android/backup and production integration gates | Exact-head CI #47590047946 on `b1b91d72f3e58b46c8a6542972fdaf9720e85670` | All six passed |

**Remaining Phase 3 audit work:** verify all legacy consumers no longer interpret the compatibility aggregate `totalCostPaise` as a complete breakeven when a required source is withheld; strengthen date/period boundary and partial-readiness aggregation tests where needed; and ensure the rendered screen presents the two outputs without a legacy single-total ambiguity. Any code change will require a fresh exact-head run of all six gates.

**Phase boundary:** PR #117 remains draft and unmerged. PR #116 remains untouched, draft and unmerged. No Phase 4, unrelated Performance redesign, or physical phone testing is included.


## Phase 3 dual-output presentation audit — 2026-12-06

The exact-head CI result for `53a80000a7d20f3b6eb243cab6a485cfd1838017` is green (all six required gates passed). The next presentation audit found a remaining diagnostic surface that still displayed the legacy single aggregate and period buckets as if they were Full-Cost. That surface now renders the explicit `operatingBreakeven` and `fullCostBreakeven` summaries, including independent readiness, withheld reasons, and subtotal-vs-complete-total labels at daily, weekly, monthly and yearly levels. It no longer displays the compatibility aggregate as a breakeven output.

The main Performance ledger labels now explicitly distinguish ledger costs (which include paid challans and recovery allocations) from the separate Operating and Full-Cost Breakeven outputs. The monthly table caption states the same distinction. Driver Target continues to consume only the Full-Cost summary.

| Presentation / consumer | Contract after audit |
|---|---|
| Full-Cost diagnostic panel | Explicit Operating and Full-Cost outputs only; legacy aggregate and period totals are not presented |
| Performance readiness panel | Renders both output summaries independently |
| Performance period/lifetime cost KPIs | Labelled Performance ledger costs, not breakeven; explanatory copy identifies paid challans and recovery allocations |
| Daily and monthly Performance tables | Ledger cost subtotal terminology; monthly caption distinguishes the two breakeven outputs |
| Driver Target and passbook | Full-Cost only; withheld unless complete Full-Cost evidence is available |

The presentation changes are committed but require fresh exact-head CI. PR #117 remains draft and unmerged; PR #116 remains untouched and unmerged.

## Phase 3 closeout audit — 2026-12-06

This closeout supersedes the earlier Phase 3 continuation entries above.

| Closeout item | Final implementation and evidence | Status |
|---|---|---|
| Legacy-consumer audit | Audited the Full-Cost diagnostic panel, Performance readiness panel, Performance ledger labels, operating-cost adapter and Driver Target reconciliation. User-facing breakeven surfaces consume the explicit `operatingBreakeven` / `fullCostBreakeven` summaries; the Performance ledger is explicitly labelled as ledger cost, not breakeven; Driver Target validates and consumes only the complete Full-Cost output. The raw `totalCostPaise` field on the legacy period result is now documented in code as a compatibility-only aggregate and must not be treated as either output. | Closed; targeted call-path and rendered-surface audit |
| Period and partial-readiness reconciliation | Coverage includes arbitrary selected ranges, ISO-week/year rollover, calendar month/year rollover, leap day, and canonical daily-to-week/month/year sums. Added a two-date cross-year regression proving an unavailable challan source preserves complete Operating output while every Full-Cost daily/weekly/monthly/yearly subtotal remains explicitly incomplete and has no complete total. | Closed; automated regression added |
| Historical Fuel invalidation and revision fences | Full-Cost rebuilds from current Fuel purchase/interval and Work daily-distance facts on every calculation. The authoritative record snapshot boundary rejects a source revision change during projection. Added a two-operational-date service integration regression: correcting a purchase in the first full-to-full interval updates only that date, retains the next interval's Fuel amount, preserves both Maintenance accruals, and exposes the corrected purchase revision. Existing historical allocation tests cover retry determinism and Work-distance/purchase revision provenance. | Closed; automated regression added; source fence regression retained |
| Acceptance traceability and UI ambiguity | Diagnostic and Performance panels show the two named outputs independently, with component readiness, withheld reasons and verified-subtotal versus complete-total wording. Driver Target is bound to Full-Cost. The six-gate CI result below is the final automated acceptance evidence; physical phone testing remains deferred to the agreed final stage. | Rendered acceptance implemented; exact-head CI pending |

**Phase boundary:** Phase 3 retains Operating Breakeven (excluding traffic challans) and Full-Cost Breakeven (including paid challans), as required by Addendum K. No Performance redesign or unrelated Admin restructuring is included. PR #117 remains draft and unmerged; PR #116 remains untouched, draft and unmerged.

## Phase 3 final automated closeout — 2026-12-06

The Phase 3 closeout implementation and regressions passed all six required CI jobs on exact head `9f51bf08d289cf168473045af1927b67a391bc1d`, run **#47599028509**:

| Required gate | Result |
|---|---|
| Web regression, production build and rendered PWA acceptance | Passed |
| Architecture | Passed |
| Android Room, Work coordination, process-restart recovery and backup reliability | Passed |
| Production geocoder verification | Passed |
| Cross-platform encrypted backup restore through Browser/Dexie | Passed |
| Integrated regression gate | Passed |

The closeout includes the date-scoped historical Fuel correction regression, source-revision snapshot rejection coverage, cross-year/partial-readiness period reconciliation, explicit dual-output presentation, and Driver Target's Full-Cost-only dependency. Earlier Phase 3 entries that say acceptance or exact-head CI is pending are superseded by this final evidence.

**Phase 3 automated acceptance: complete.** Physical phone testing remains deferred to the agreed final stage and is not claimed as complete. PR #117 remains draft and unmerged; PR #116 remains untouched, draft and unmerged. Phase 4 may now begin on a separate stacked draft PR.

## 2026-12-11 — Owner-decision and merged-phase reconciliation

This dated addendum supersedes older status statements in this historical ledger where they conflict with current repository state or the latest approved owner decisions. Earlier entries remain historical evidence at their recorded commits; they are not current policy.

### Approved calculation decisions

- **Shared pre-business recovery:** eligible manual pre-business cost entries join the same aggregate 18-month recovery pool as qualifying pre-start Compliance amounts and complete scheduled EMI amounts. The pool is counted once and is consumed by both Operating and Full-Cost Breakeven under Addendum K; paid traffic challans remain the only intentional output difference.
- **Manual effective date:** a manual entry is eligible only when it has an explicit valid business/effective date strictly before the Business Start Date. Creation/edit timestamps are not substitutes. Missing, invalid or unreviewed dates are excluded as review-required; existing undated entries require explicit review and assignment of their actual effective date. Performance owns the manual records; Business Start Date allocation owns the shared recovery schedule.
- **Driver Target:** Addendum J remains authoritative: only the first Business-Start-Date month is prorated once; each later calendar month carries the full monthly target even when the selected report range includes only part of that month.
- **Daily Passbook guide:** expected cumulative progress is paced evenly over calendar days. In the startup month, spread the one-time prorated target across days from the Business Start Date through month-end; later months spread the full monthly target across every calendar day. Days off and partial viewing ranges do not pause, reset or reduce the guide. This is cumulative pacing, not a daily pass/fail rule.

The normative details are now recorded in Breakeven Contract Addendum L, the Business Start Date Cost Allocation Contract, the Performance Passbook addendum and the Central Engines/Financial Aggregation contracts.

### Current implementation disposition

- **C-01 — implementation and automated acceptance verified on PR #138 head `33d93c92c1dd42eeadf4bd64d0604e4730625480`:** the Business Start Date allocation service composes eligible EMI, Compliance and explicitly dated manual costs into one canonical 18-month pool. Member/summary separation, source-once reconciliation, independent source failures and correction provenance have regression coverage. The exact-head Actions run [#8562](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48719740216) passed all six required gates, including Android Room, rendered Performance, cross-platform encrypted backup/restore and integrated regression.
- **C-02 — implementation and automated acceptance verified on the same PR #138 head:** startup-only first-month proration, full later-month obligations and calendar-day Passbook pacing are covered by domain tests. The rendered Performance acceptance verifies the complete-fixture Passbook guide across the startup month, a later full month and a partial viewing range that begins after Business Start Date, including zero active days. The exact-head six-gate run #8562 passed.
- **C-03 — implementation and automated acceptance verified on the same PR #138 head:** Performance owns manual pre-business record lifecycle and reviewed date assignment; the Business Start Date allocation service consumes that public source and owns the shared schedule. Effective-date, review-required, source-failure and shared-pool regressions are present. The exact-head six-gate run #8562 passed.
- **Independent verification disposition:** C-01/C-02/C-03 remain open pending independent review of the production call paths, source ownership, correction/retry behavior and the linked rendered, Room-parity and restore evidence. The automated exact-head CI requirement is satisfied for PR #138 head `33d93c92c1dd42eeadf4bd64d0604e4730625480`; do not describe independent review or physical-device/OEM acceptance as complete.

### Merged phase and PR status correction

- PR #116 (Fuel historical maturation and automatic backfill) was merged on 2026-12-07. Its final head `ecfecff777976fe739cba70587102d7b018bd3e7` passed all six required CI jobs in run #47582143758. Automated Phase 2 Fuel historical maturation/backfill acceptance is complete; physical phone/OEM acceptance remains a separate deferred gate.
- PR #117 (Operating and Full-Cost Breakeven composition) was merged on 2026-12-07. Its final head `dcaccf1869be291da523bd6ba2743deda666c2f0` passed all six required CI jobs in run #47600180096. Its dual-output implementation evidence is retained; the new C-01/C-02/C-03 defects are separate and are not closed by that earlier CI.
- PR #115 is also merged. PRs #129, #130, #133, #134 and #138 remain open/draft/unmerged. PR #135 remains open/draft/unmerged for traceability; its two unique contributions are preserved on successor branch `fix/preserve-full-cost-manual-recovery-acceptance` from PR #138 head `0f7d033322461fdce7b30b340bf82dac512434f5`. PRs #136 and #137 are closed. No merge, closure, or draft-status change is authorized by this addendum.
- The current main baseline for this documentation reconciliation is `5674c45268c9034af26b94adf8fdb660235a86b2`. The earlier Phase 3 records that say PR #116/#117 remain draft/unmerged are historical and superseded by the actual GitHub merge metadata above.

### Verification boundary

This addendum records owner decisions, implementation disposition and the remaining acceptance boundary. PRs #129 and #134 must pass all six required CI gates on their exact final documentation heads; their current recorded runs do not yet satisfy that requirement. PR #138's exact implementation head `33d93c92c1dd42eeadf4bd64d0604e4730625480` passed all six required gates in run #8562. The run includes the rendered Performance/Passbook acceptance, Android Room workflow and calculation parity checks, production geocoder verification, cross-platform encrypted backup/restore and integrated regression. The automated acceptance evidence is now recorded; independent review of the production paths and evidence remains open for C-01/C-02/C-03. Physical-device/OEM acceptance remains separate.


## 2026-12-12 — Preservation of unique PR #135 acceptance evidence

PR #135 contains several unique acceptance and fail-closed behavior contributions that are absent from, or not fully represented in, the later PR #138 tree. The relevant behaviors are preserved without importing PR #135's divergent implementation history:

- `packages/domain/src/full-cost-breakeven.ts` now includes `pre-business-recovery` in the public component-result type and evaluates every readiness result matching a component source (and every matching optional source), rather than selecting only the first. This prevents an earlier `complete` result from masking a later `review-required` result. The production Full-Cost service emits both the base manual-source read status and a review-required status for a legacy manual cost, so all matching states must participate in the component readiness decision. `tests/full-cost-manual-recovery.test.ts` proves that the legacy manual pre-business cost with an unreviewed effective date withholds both Operating and Full-Cost outputs and carries the explicit review-required reason. The redundant success-path case already exists in `tests/full-cost-breakeven.test.ts`; this successor retains the unique review-required regression only.
- `apps/web/src/ui/AdminPerformanceSettingsSection.tsx` restores the rejected-submission restart path so a form submission rejected by the shared runtime can be corrected and resubmitted instead of leaving a rejected working copy stuck. `packages/application/src/performance-admin-settings-service.ts` verifies the persisted envelope effective date when replaying a legacy date-assignment command, not only the command payload.
- `packages/application/src/performance-fixed-cost-allocation-adapter.ts` fails closed when the combined manual source is not configured, includes manual sources in missing-period/incomplete-daily checks, and retains row-level source references while deduplicating only identical source/revision/schedule identities. The adapter regression now requires the manual source to be reported unavailable in the split-read fallback.
- `scripts/admin-production-failure-acceptance.mjs` restores IndexedDB form-working-copy inspection and richer failure diagnostics when the injected authoritative Admin persistence failure does not surface in the rendered status. The existing authoritative-record and visible-form-value assertions remain intact.

**Implementation status:** implemented on `fix/preserve-full-cost-manual-recovery-acceptance`, based directly on PR #138 head `0f7d033322461fdce7b30b340bf82dac512434f5`. The readiness-composition defect is corrected; the focused regression and diagnostic helper are restored. No PR #138 production implementation is replaced beyond the narrowly required fail-closed readiness fix.

**Verification status:** not yet verified. Run the focused Full-Cost manual recovery test and Admin production failure browser acceptance, then all six required CI gates on the final successor head. The current C-01/C-02/C-03 independent production-path review remains open; this preservation does not close it.

**Protection:** PR #135 remains open/draft/unmerged. PR #138 remains open/draft/unmerged. PR #139 and PR #141 remain open/draft/unmerged. Phase 4B Group 2 remains open. No PR merge, PR closure, or group/phase closure is authorized.


### Additional content-level preservation from PR #135

- The manual pre-business source is a required member of the canonical combined recovery read. A missing constructor dependency now rejects with `business_start_date_manual_cost_source_unavailable`, is carried as `manualFailure`, and is surfaced as unavailable by the Full-Cost completeness adapter rather than silently substituting an empty manual-cost list. `tests/business-start-date-cost-allocation-service.test.ts` covers the missing-source case.
- `PerformanceOperatingCostKindV1` excludes `pre-business-manual-recovery` at the type boundary, matching the runtime allowlist and keeping manual recovery on its separate canonical recovery path rather than admitting it as an ordinary operating cost.
- The later #138 combined-report fallback, revision-aware source-ref behavior, and manual-recovery reference filtering are retained where they are more complete than the earlier #135 implementation. The old #135 all-source deduplication is not copied because collapsing distinct revisions could hide a conflict.
- Replay verification now checks the correction envelope's persisted business date; correction creation writes that same effective date into the envelope, so valid idempotent replay succeeds while tampering is rejected.

**Verification:** implementation and regression updates are committed; exact-head six-gate CI and focused Admin browser acceptance remain pending on the final successor SHA.

- The legacy allocation-read fallback now carries `manualFailure` from the combined report into Full-Cost source completeness; `tests/full-cost-breakeven-allocation-read.test.ts` protects that propagation when `getCombinedReport` is not available.
- The selected-period Driver Target is labelled as a period target, not a “prorated monthly target”; the browser acceptance assertion was updated to protect the clearer wording. The underlying startup-only proration and full later-month obligation remain unchanged.


## 2026-12-13 — PR #146 exact-head verification update

This entry supersedes the pending-verification statements in the 2026-12-12 PR #135 preservation addendum above. PR #146 head `00c149ce243b84486fd60701b75283c685ee4bd6` passed all six required CI gates in workflow run [#49065309097](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/49065309097):

| Required gate | Result |
|---|---|
| `web` | Passed |
| `architecture` | Passed |
| `android` | Passed |
| Production geocoder verification | Passed |
| Cross-platform encrypted backup restore | Passed |
| Integrated regression gate | Passed |

The Web job log confirms that `tests/full-cost-manual-recovery.test.ts` passed (1 test). The same job completed the rendered Admin persistence-failure acceptance for all listed Admin sections, including Pre-business cost, with unchanged read-back and successful retry. The rendered Performance calculations/dashboard end-to-end acceptance also passed. These are automated CI/rendered-browser results; they do not close the separate independent C-01/C-02/C-03 production-path review or physical-device/OEM acceptance.

**Verification status:** the PR #146 preservation slice is automated-verified on the exact head above. The focused Full-Cost manual-recovery regression and Admin production-failure browser acceptance are no longer pending. Independent review remains open. PR #146 remains open, draft and unmerged; PR #135 and #138 remain open, draft and unmerged; PR #139 and #141 remain protected and untouched; Phase 4B Group 2 remains open. No merge, PR closure, or group/phase closure is authorized.
