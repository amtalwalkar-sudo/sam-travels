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

## Phase 2 — independent source reads and Fuel historical backfill

**Status: implementation in progress.** The Business Start Date allocation service now exposes independent EMI-only and Compliance-only reports. EMI reads Business Settings, Loans, schedule history, prepayments and payments without calling the Compliance overview or correction chain. Compliance reads Business Settings and Compliance records/corrections without listing loans or reading EMI schedules/payments. Component-only reports do not write a partial result into the canonical combined-allocation provenance history. Performance fixed-cost adapter now consumes the two reports independently while retaining a shared Business Start Date revision check.

| Requirement | Implementation | Automated test | UI-verified |
|---|---|---|---|
| EMI allocation does not depend on Compliance reads | `getEmiReport()` in `packages/application/src/business-start-date-cost-allocation-service.ts` | New isolation regression in `tests/business-start-date-cost-allocation-service.test.ts` | Pending; Performance UI verification follows source orchestration integration |
| Compliance allocation does not depend on EMI/loan reads | `getComplianceReport()` in same service | New isolation regression in `tests/business-start-date-cost-allocation-service.test.ts` | Pending |
| Performance adapter consumes independent allocation reports and preserves source revision identity | `packages/application/src/performance-fixed-cost-allocation-adapter.ts` | Updated `tests/performance-fixed-cost-allocation-adapter.test.ts` | Pending |
| Component reports do not masquerade as complete combined allocation provenance | Component-only reads skip canonical combined provenance persistence | `tests/business-start-date-cost-allocation-service.test.ts` asserts no partial provenance write | Pending |
| Full-Cost domain exposes independent readiness results for Fuel, Maintenance, dated cost categories and confirmed business distance; withheld components carry a reason and no value | `packages/domain/src/full-cost-breakeven.ts` | `tests/full-cost-breakeven.test.ts` adds Fuel-unavailable/Maintenance-available regression; exact-head CI pending | Pending rendered Full-Cost and Maintenance history verification |
| Performance independent reads: Revenue, Fuel, Maintenance, dated operating costs, EMI, Compliance, manual pre-business costs, source completeness and Driver Target now carry separate typed readiness outcomes with value/reason/provenance semantics through the domain result. Fuel readiness is derived independently from Maintenance readiness; a Fuel-rate failure leaves confirmed Maintenance available. | `packages/application/src/performance-calculation-service.ts`; `packages/domain/src/performance-source-readiness-v1.ts`; `packages/features/performance/presentation/PerformanceSourceReadinessPanel.tsx` | `tests/performance-source-readiness.test.ts`; `tests/performance-calculation-service.test.ts` | Rendered Performance acceptance now asserts all nine source outcomes and provenance; pending exact-head CI |
| Performance independent reads: Revenue, operating costs, EMI, Compliance and manual pre-business costs can fail independently; failed reads contribute unavailable completeness without erasing other successful source rows. Fixed-cost EMI/Compliance snapshot capture and identity checks now tolerate one failed component while retaining shared Business Start Date checks. | `packages/application/src/performance-calculation-service.ts`; `packages/application/src/performance-fixed-cost-allocation-adapter.ts` | `tests/performance-calculation-service.test.ts` covers Revenue failure with verified costs retained and EMI failure with Compliance retained; exact-head CI pending | Pending rendered Performance verification. Legacy aggregate fields still require explicit unavailable-result propagation / suppression before this is end-to-end accepted. |

## Later phases — not yet implemented

| Phase | Required scope | Implementation | Tests | UI verification |
|---|---|---|---|---|
| 1 | Challan payment-date semantics; zero-fee cancellation closeout and working-day evidence | Complete on `5b9bd70ccecc00770b885e77156e4f0aa578d963` | Passed CI run #6742, including Android Room/WebView parity and integrated regression gate | Admin Challan Payment date form and Performance dashboard acceptance passed in CI run #6742 |
| 2 | Independent source reads; Fuel interval maturation and automatic historical backfill; Maintenance independence | In progress: EMI/Compliance allocation source reads split; Full-Cost/Performance failure isolation and Fuel backfill remain | Pending exact-head CI and expanded regression suite | Fuel, Maintenance history, Full-Cost and Performance pending |
| 3 | Partial/complete Full-Cost composition and breakeven | Pending | Pending | Full-Cost and relevant breakeven presentation pending |
| 4 | Performance revenue/cost/P&L/Driver Target dependency composition | Pending | Pending | Performance pending |
| 5 | Calculation-specific driver status and Admin diagnostics | Pending | Pending | Work and Admin diagnostics pending |
| 6 | Cross-platform, backup/restore, recovery, parity and release regression | Pending | Pending | Browser/Android verification pending; physical phone testing reserved for final stage |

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
| Reconcile Full-Cost with Performance daily/lifetime costs and reject mixed source revisions/schedules | Target readiness verifies date-level and lifetime totals excluding manual pre-business recovery, plus overlapping source revisions and schedule versions across period/lifetime projections | `tests/performance-driver-target-v1.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Pending exact-head CI |
| Calculate Passbook surplus from gross verified revenue less Full-Cost | When lifetime target readiness is available, the Passbook is rebuilt from the same Full-Cost daily results; monthly positions use Full-Cost monthly totals | `tests/performance-driver-target-v1.test.ts`; `tests/performance-calculation-driver-target-service.test.ts` | Pending exact-head CI |
| Verify Maintenance history after correction | Browser acceptance now checks corrected expense and visit values in the rendered Maintenance history, not only persistence and aggregate total | `scripts/maintenance-correction-browser-acceptance.mjs` | Pending exact-head CI |

Fuel historical maturation and automatic backfill remain explicitly deferred. If Fuel readiness is incomplete, Full-Cost and Driver Target remain withheld rather than substituting a partial cost total.
