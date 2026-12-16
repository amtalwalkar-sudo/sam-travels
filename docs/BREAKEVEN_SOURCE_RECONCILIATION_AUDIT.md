# Breakeven Upstream Source Reconciliation Audit

**Audit date:** 2026-11-14  
**Repository:** `amtalwalkar-sudo/sam-travels`  
**Audited implementation baseline:** `90f68258d6be581a644512751090a87fd90b5f67` on `fix/breakeven-upstream-source-conformance` (draft PR #82; full CI run `43554173161` passed: Architecture, Web, Android and Integrated regression; Production geocoder verification skipped as configured)  
**Purpose:** Compare the five previously discussed and approved upstream source areas against their normative contracts and actual implementation.  
**Result:** Product decisions recovered and documented. Several upstream implementation mismatches remain. **Breakeven runtime implementation must not start until the blocking findings below are corrected and re-audited.**

This is an evidence snapshot, not a runtime change. It does not authorize or claim implementation of the breakeven engine, Driver Target, Target Passbook, predictive breakeven, or Performance presentation.

## 1. Audit method and authority

The audit compared the source contracts and implementation present at the named baseline. The normative ownership map is:

| Source area | Normative owner |
|---|---|
| Compliance records, validity, renewals, gaps and overlap review | `docs/ADMIN_CAPABILITY_CONTRACTS.md`, Compliance section |
| Compliance and whole-EMI daily/monthly/yearly allocation | `docs/BUSINESS_START_DATE_COST_ALLOCATION_CONTRACT.md` |
| EMI mathematics and original schedule | `docs/FINANCE_LOAN_CALCULATION_CONTRACT.md` |
| Fixed-EMI/shorter-tenure prepayment | `docs/FINANCE_LOAN_PREPAYMENT_CONTRACT.md` |
| Settlement and loan closure | `docs/FINANCE_LOAN_SETTLEMENT_AND_CLOSURE_CONTRACT.md` |
| Trip, vehicle, driver and operational-date snapshots | `docs/WORK_DRIVER_TRIP_SNAPSHOT_INTEGRATION_CONTRACT.md` |
| Fuel purchases, expense source entries and interval measurements | `docs/FUEL_ENTRY_AND_BUSINESS_EXPENSE_CALCULATION_CONTRACT.md` |
| Confirmed odometer distance and daily business-kilometre projection | `docs/WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md` |
| Final cost/earnings aggregation and exclusions | `docs/BREAKEVEN_AND_DRIVER_TARGET_CALCULATION_CONTRACT.md` |

The source-owner contracts take precedence over legacy summary fields, old calculation outputs, and historical PR descriptions. The current audit does not reinterpret those approved decisions.

## 2. Compliance — decision recovery and implementation result

**Decision status: recovered, documented and implementation-adjusted. Date-range overlap withholding is implemented; full CI verification passed on audit baseline `90f68258d6be581a644512751090a87fd90b5f67` (run `43554173161`).**

Approved rules:
- `validFrom` and `validTo` are actual inclusive Asia/Kolkata calendar dates. The total record cost is fixed across that record's validity period.
- A renewal creates a new linked Compliance record with its own actual dates and amount. The prior record and its history remain unchanged.
- Early renewal overlap is allowed and reported as an exact intersection. Late renewal leaves an actual uncovered gap; gap analysis never fabricates coverage.
- An overlap requires an append-only decision tied to the exact source IDs and revisions. A stale or unresolved decision does not count as confirmation.
- The source cost is allocated over inclusive validity days. Business Start Date carry-forward redistributes the same complete source amount over remaining eligible dates without changing source dates or extending expiry.

Evidence:
- `packages/features/compliance/analysis.ts`: inclusive validity-day calculation, gap detection, pairwise overlap detection, and exact per-record daily fractions.
- `packages/features/compliance/overlap-review.ts`: append-only review chain, exact source pair/date/revision matching, and stale/fork fail-closed behaviour.
- `packages/application/src/compliance-analysis-service.ts`: owner-service read model and correction projection.
- `packages/domain/src/business-start-date-cost-allocation.ts`: inclusive-day allocation, Business Start Date carry-forward, deterministic paise distribution, and withholding for unresolved overlap state.
- `tests/business-start-date-cost-allocation-service.test.ts`: renewal period/cost preservation and unresolved-overlap coverage.

**Implementation correction:** `BusinessStartDateCostAllocationService.getReport()` now creates the full per-record daily allocation, then partitions it by exact unresolved/rejected/stale overlap dates. Only those date portions are withheld; eligible non-overlap dates remain allocated. A confirmed review allows every distinct source record's actual daily contribution. Regression coverage checks that non-overlap dates survive an unresolved partial overlap.

**Disposition:** Compliance product decisions are closed. The date-range correction is implemented in PR #82; final CI verification remains pending.

## 3. EMI — schedule, prepayment and closure

**Decision status: recovered, documented and implementation-adjusted. The reporting projection now composes schedule history and applies the settlement cutoff; final CI verification remains pending.**

Approved rules:
- Original EMI schedule is anchored to the loan's actual first EMI date. Due dates are monthly, on the first of each calendar month.
- Each EMI allocation period starts on that instalment's due date and ends the day before the next due date; the final scheduled period ends on the last day of that calendar month.
- Use the complete scheduled EMI amount; do not split principal and interest for business-cost allocation.
- The only approved prepayment mode is **Reduce Tenure**. The regular EMI amount and due dates remain unchanged. Prepayment reduces principal, the final adjusted instalment may be smaller, and the final due date moves earlier.
- A prepayment between EMI dates is effective after all instalments due through the prepayment business date have been fully paid and allocated, and before the next unpaid instalment. The already-open allocation period remains attributed to the prior schedule through the day before that next due date; the revised schedule supplies future instalments from the next unpaid due date.
- Settlement/closure is permitted only on a scheduled EMI due date after all instalments due through that date are fully paid and allocated. Settlement is the closing principal after that date's EMI. The settlement entry and Loan closed state commit atomically. The closure-date EMI allocation period is truncated to that date inclusive; no later-date EMI allocation is emitted.

Evidence:
- `packages/application/src/finance-loan-prepayment-service.ts`: rejects any mode other than `reduce_tenure`; checks all EMIs due through the prepayment business date are fully allocated; computes principal after those instalments; records the effective date and remaining due dates; creates a new schedule revision.
- `packages/features/finance/loan-prepayment-calculation.ts`: fixed-EMI schedule generation and earlier final due date.
- `packages/application/src/finance-loan-settlement-service.ts`: restricts settlement to a scheduled EMI due date, verifies all due EMIs are fully paid, takes closing principal after the settlement-date EMI, and atomically writes the settlement ledger entry plus Loan closed state.
- `packages/domain/src/business-start-date-cost-allocation.ts`: implements due-date-to-next-due-date-minus-one periods and final-month-end period semantics.

**Implementation correction A — schedule history:** `BusinessStartDateCostAllocationService.getReport()` now composes immutable schedule versions into one timeline. Each outgoing version contributes only rows before the next version's first unpaid due date; the revised schedule contributes from that due date onward. `allocateScheduledEmisV1` accepts row-level schedule-version provenance, preserving the outgoing open period and one complete pre-business carry-forward across the composite horizon.

**Implementation correction B — settlement cutoff:** the allocation input now accepts an inclusive `allocationEndDate`. The service excludes later scheduled rows and caps the final period at the settlement business date. The former test that expected post-closure allocations has been replaced with a regression asserting no future EMI source allocation and retention of the pre-business historical EMI amount.

**Disposition:** Finance schedule and transaction rules are closed. Both reporting-allocation corrections are implemented in PR #82; final CI verification remains pending.

## 4. Earnings and expenses — authoritative date and attribution

**Decision status: recovered, documented and implementation-adjusted. Paid-only expense recognition, vehicle attribution and cancellation trip snapshots are implemented; final CI verification remains pending.**

Approved date/attribution rules:
- Completed-ride fare is gross and entered by the driver after the ride. It inherits the immutable trip context captured at trip creation: trip ID, vehicle, driver/assignment, shift and Asia/Kolkata operational date. Submission time is audit metadata, not a replacement business date.
- Cancellation fee is linked to its cancellation event/trip and inherits that same immutable trip context. No separate cash/platform or payout-received workflow exists.
- Parking/toll inherits the trip's immutable context and date. The existing form's inclusion/payer control decides whether it is already part of the fare/customer charge or is a separate driver expense. No double recognition.
- Platform pass/commission is a separate expense only after actual payment and driver entry, on its paid business date. No commission engine, settlement matching or payout reconciliation.
- Challans are recognized only when paid and entered, on the actual paid business date. If an unpaid challan source is retained, its businessDate must be corrected to the actual paid date before recognition; issue date/reference remains descriptive metadata and never accrues an unpaid charge.
- Miscellaneous business expenses use the explicit business date on the source entry. Creation/submission timestamps are audit metadata.
- Initial operating scope is one car and one driver.

Evidence:
- `docs/WORK_DRIVER_TRIP_SNAPSHOT_INTEGRATION_CONTRACT.md` defines immutable trip context with `vehicleId`, `driverId`, `assignmentId`, `shiftId` and `operationalDate`.
- Completed-ride financial obligations already receive `tripContext` at the event boundary: `packages/storage-browser/src/driver-workflow.ts` writes it on completed-ride closeout, and Android `DriverWorkflowStore.kt` passes it to `DriverTripFinancialStore` / `DriverCancellationFeeStore.createPendingCompletedRideObligation`. The current TypeScript `CompletedTripFinancialObligation` type does not declare that stored snapshot, so the typed public model must be brought into line.
- Cancellation-fee obligations do **not** currently capture the same context: browser `driver-workflow.ts` creates the obligation with tripId, cancellationEventId and createdAt only; Android `DriverWorkflowStore.kt` calls `DriverCancellationFeeStore.createPendingObligation` without tripContext, and that store writes no context. Because the active trip context is cleared on cancellation, this is a real missing-snapshot path.
- `packages/application/src/trip-financial-service.ts` exposes cancellation submission and completed-ride submission operations but no stable public query returning both submitted financial record types with their immutable trip context. The new query must preserve source IDs/revisions and reject legacy cancellation records whose context cannot be recovered from an authoritative immutable trip-create event.
- `packages/features/business-expenses/calculations.ts` and `packages/application/src/business-expenses-service.ts`: expense entries have an explicit `businessDate`; challans require a vehicle and paymentStatus, while platform-fee entries are defined as already-paid events with businessDate as the actual paid date. The source model does not need a separate `paidAt` field for platform fees.
- The current trip form/domain uses `tollPayer` and `parkingPayer` values. The domain summary adds customer-paid amounts to customer charge and driver-paid amounts to driver expenses; retain the existing payer semantics and ensure the breakeven adapter consumes only the separate driver expense once.

**Implementation correction A — paid-only challans:** `calculateDailyBusinessExpenses()` now leaves unpaid challans visible in source records but skips them in recognized daily totals. Paid challans are recognized on their paid business date. Regression tests cover unpaid and paid entries separately.

**Implementation correction B — gross fare and separate platform charges:** the source validator rejects `alreadyNettedFromIncome: true`; `BusinessExpensesService` requires vehicle attribution and rejects legacy netted treatment; the daily aggregator always recognizes the paid platform fee separately. Tests cover the paid source and fail-closed legacy state.

**Paid platform fee event semantics:** the source model intentionally has no unpaid platform-fee state. A platform-fee row represents an already-paid transaction and its `businessDate` is the actual payment date; no separate pending/unpaid accrual state should be introduced. The source-entry command/form must preserve this event-only meaning and must not substitute `createdAt`/`submittedAt` for the paid business date. The absence of a `paymentStatus` field is therefore not a defect by itself.

**Implementation correction C — platform vehicle attribution:** paid platform charges now require a vehicle ID and validate it against the Vehicle owner.

**Implementation correction D — cancellation attribution and public query:** browser and Android cancellation closeout now copy the immutable tripContext captured at trip creation into the cancellation-fee obligation. The Android store requires the context rather than silently omitting it. `TripFinancialService.submittedTripFinancialRecords()` exposes both submitted cancellation-fee and completed-ride financial records; legacy records without context remain explicitly unresolved rather than being attributed from current selection. Browser, Android and service tests cover snapshot preservation and the shared read model.

**Additional boundary:** `calculateDailyBusinessExpenses()` still exposes `normalOperatingExpensePaise` and `fullCostExpensePaise`. These are legacy source-summary outputs, not two breakeven metrics. The breakeven product contract permits exactly one full-cost breakeven. No consumer may register, label, or present the legacy normal/operating subtotal as an operating-breakeven calculation.

**Disposition:** Expense and trip source adapters require upstream fixes before breakeven implementation.

## 5. Fuel — completed intervals and prospective rates

**Decision status: recovered, documented and implementation-adjusted. Weighted prospective rate history is now derived by the fuel owner and exposed to application consumers; final CI verification remains pending.**

Approved rules:
- Fuel purchase date is the actual Asia/Kolkata calendar date derived from the purchase timestamp.
- A full refill is a checkpoint. The first accepted full refill establishes the baseline; the next accepted full refill closes the interval.
- The interval distance is closing odometer minus opening odometer and must be positive and confirmed.
- Partial refills are not checkpoints, but all partial refills after the baseline and before/including the closing full refill contribute their actual quantity and spend. Include the closing full refill; exclude the opening baseline full refill from consumption in that interval.
- Invalid, ambiguous, out-of-order or non-increasing sequences are not guessed. An interval without a closing full refill remains incomplete and produces no rate.
- Weighted fuel cost/km is total included spend divided by total confirmed kilometres across all valid completed intervals.
- A new effective rate begins the calendar day after the interval completion date. Earlier dates retain the prior rate.
- Daily breakeven fuel cost is confirmed business kilometres multiplied by the effective weighted-average rate. Fuel purchase spend must not be added again as a separate daily breakeven expense.

Evidence:
- `packages/features/business-expenses/calculations.ts` pairs consecutive full-tank checkpoints per vehicle, orders by purchase timestamp, requires positive odometer distance, flags ambiguous timestamps and invalid sequences, and includes all purchases after the opening checkpoint through and including the closing checkpoint.
- `FuelIntervalV1` exposes per-interval spend, confirmed distance and cost-per-km ratio with source IDs/revisions.
- `FuelPurchaseV1` validates `businessDate` against `occurredAt` in Asia/Kolkata (UTC+05:30).
- `packages/features/business-expenses/fuel-cost-rate-history.ts` now derives a cumulative weighted rate after each completion date, retains exact source IDs/revisions, and sets `effectiveFrom` to the day after interval completion. `BusinessExpensesService.listFuelCostRateHistory()` exposes that deterministic read model.
- `calculateDailyBusinessExpenses()` adds each fuel purchase's spend to the purchase-date `fuelPaise`, `normalOperatingExpensePaise` and `fullCostExpensePaise`. This is valid as a purchase-source summary only; those direct purchase totals must not be consumed as the breakeven fuel consumption cost.

**Implementation correction:** The weighted history is available as a source-owned read model. Legacy daily purchase summaries still represent actual purchase spend for source/accounting views; breakeven must consume confirmed business kilometres multiplied by the effective rate and must never add purchase spend again.

**Disposition:** Full-tank interval eligibility and prospective weighted-rate history are implemented in PR #82. Final CI verification and downstream consumer contract checks remain pending.

## 6. Daily business-kilometre projection and unresolved legacy distance

**Decision status: recovered and documented. The Work/Shift contract is consistent with the approved distance rules.**

Evidence and rules:
- `docs/WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md` makes Work/Shift the sole authority for confirmed shift odometer readings and business kilometres.
- `packages/storage-browser/src/driver-workflow.ts` and `android/app/src/main/java/in/samtravels/app/WorkDailyBusinessKilometreStore.kt` both append one immutable shift contribution to the vehicle/operational-date projection. They derive the operational date from the outgoing shift start, calculate the odometer delta, retain personal kilometres separately, and expose `totalBusinessKm` plus `unallocatedBusinessKm`.
- Both implementations mark a shift contribution `awaiting_operational_boundary` when a normal shift end crosses 04:00 without rotation. A confirmed `shift_rotate` resolves the outgoing contribution to `allocated`; rotation is rejected during an active trip and uses the same confirmed odometer reading as outgoing end and incoming start.
- `packages/application/src/maintenance-daily-accrual-integration.ts` consumes the authoritative daily projection and fails closed unless the exact rotation contribution is allocated and the day's unallocated total is zero. This demonstrates the existing downstream completeness guard.
- New v2 shift starts/ends require confirmed odometer readings. Business kilometres are end reading minus start reading; personal kilometres between shifts are separately recorded and excluded.
- A 04:00 boundary does not interrupt an active trip. Once the trip reaches a terminal state, the driver confirms one odometer reading; the outgoing shift's complete confirmed distance is assigned to its original operational date and the new shift begins at the same reading.
- Legacy v1 shifts remain readable but are not backfilled with invented odometer readings or kilometres. Fuel must use the same confirmed Work daily-distance authority.
- Regression evidence exists in `tests/driver-workflow-v2.test.ts`, `android/app/src/androidTest/java/in/samtravels/app/DriverWorkflowV2Test.kt`, and `android/app/src/androidTest/java/in/samtravels/app/WorkDailyBusinessKilometreStoreTest.kt` for v2 odometer projection, boundary rotation, personal/business separation and active-trip rotation rejection. A focused Android regression now asserts that a pre-rotation `awaiting_operational_boundary` contribution appears in `unallocatedBusinessKm` and is excluded from `totalBusinessKm`.

No additional product decision is required. The breakeven consumer must use the complete authoritative daily projection and must not substitute GPS endpoint displacement, fare/trip distance, elapsed time, or a manually estimated total.

## 7. Blocking work before breakeven implementation

The following work belongs to the upstream owners and must be completed before breakeven code starts:

1. **Compliance:** date-range overlap withholding is implemented and has service-level regression coverage.
2. **Finance allocation:** composite schedule history and inclusive settlement-date cutoff are implemented with service/domain regression coverage.
3. **Trip financial attribution:** browser and Android cancellation snapshots and a shared submitted-source read model are implemented with PWA, Android and service regression coverage.
4. **Business expenses:** paid-only challan recognition, gross-fare/separate platform-charge handling and mandatory vehicle attribution are implemented with expense-service/calculation tests. Existing trip-financial tests cover independent toll/parking payer selection and customer-charge versus driver-expense semantics.
5. **Fuel:** prospective weighted rate history is implemented in the fuel-owning feature and exposed by the application service, with interval and service tests.
6. **Distance:** the pending/unallocated boundary state now has a focused Android regression; PWA/Android daily projections retain the same allocated/pending model.

**Remaining gate:** re-audit the source read models and confirm this commit remains the PR head after the review. Full Architecture, Web, Android and Integrated regression CI passed on this exact commit in run `43554173161`; Production geocoder verification was skipped by workflow configuration. The source owners are implemented, but breakeven implementation remains blocked pending that source read-model re-audit.

## 8. Explicitly out of scope

This audit does not authorize:
- Breakeven calculation implementation before the blocking upstream work is complete.
- Driver Target or Target Passbook design/implementation before breakeven is reliable.
- Predictive breakeven, a second expense ledger, operating breakeven, payout/settlement reconciliation, refunds/reversals/adjustments, multi-vehicle or multi-driver allocation, or Performance redesign.
- Physical-phone acceptance during this documentation pass; it remains at the end of the overall work.

## 9. Audit disposition

**Product decisions:** recovered and documented in normative source contracts.  
**Documentation reconciliation:** completed by the v1.9 source-contract references and amendments.  
**Upstream implementation corrections:** present in draft PR #82; Architecture, Web, Android and Integrated regression CI passed on exact head `90f68258d6be581a644512751090a87fd90b5f67` (run `43554173161`).  
**Breakeven runtime implementation:** **blocked** until the source read models are re-audited, notwithstanding the green CI.  
**Runtime code changed:** yes, only in upstream source owners and their regression tests. No breakeven engine, target calculation or presentation has been implemented.


## 10. Post-PR #97 source read-model re-audit — 2026-11-17

**Re-audit baseline:** PR #97 architecture branch after conformance cleanup; source evidence inspected against the current branch implementation. This section supplements the historical audit above; it does not rewrite its original baseline or silently approve product policy.

### 10.1 Source-to-consumer trace

| Source contract | Owning implementation → consumer | Evidence observed | Finding |
|---|---|---|---|
| Work/Shift odometer and daily distance | Work v2 shift/rotation → `work:daily-business-km` → Maintenance daily accrual → Full-cost source projection → Performance operating-cost adapter | PWA/Room parity fixture; `maintenance-daily-accrual-integration` fail-closed checks; `tests/performance-operating-cost-adapter.test.ts`; Android `WorkDailyBusinessKilometreStoreTest` | Confirmed business km only; unallocated boundary contribution blocks accrual; personal km remains separate. Automated coverage exists; physical-device acceptance remains deferred. |
| Fuel purchase and weighted rate | `BusinessExpensesService.listFuelPurchases()` → append-only correction projection → full-to-full interval calculation → prospective weighted rate history → confirmed daily business km × effective rate → full-cost source projection | `tests/business-expenses-calculations.test.ts`; `tests/business-expenses-service.test.ts`; `tests/full-cost-breakeven-service.test.ts` | Purchase spend is not separately added to breakeven; missing effective rate for positive km marks fuel completeness incomplete. A new service regression was added to prove a corrected intervening purchase changes the next weighted rate; its exact-head CI is pending. |
| Platform fees, challans and miscellaneous expenses | Business Expenses source records and daily projection → FullCostBreakevenService | `tests/business-expenses-service.test.ts`; `tests/business-expenses-calculations.test.ts`; `tests/full-cost-breakeven-service.test.ts` | Platform fee is a paid event; unpaid challan excluded; paid challan recognized; standalone reversals remain signed on reversal date. |
| Trip gross fare and cancellation fee | Work immutable tripContext → TripFinancialService submitted read model → `PerformanceTripRevenueAdapterV1` | `tests/performance-trip-revenue-adapter.test.ts`; trip-financial service tests; browser/Android cancellation snapshot coverage | Current records use immutable operational date; missing/invalid legacy context is incomplete, not guessed from current selection. |
| Driver-paid trip toll/parking | Submitted trip closeout payer fields → FullCostBreakevenService dated driver expense; linked duplicate expense records are shadowed | `tests/full-cost-breakeven-service.test.ts`; `tests/business-expenses-service.test.ts` | Trip obligation is counted once. Matching manual duplicate and its reversal do not cancel the trip obligation. Customer-paid amounts are not driver expenses. |
| Compliance validity and overlap | Compliance analysis/review → BusinessStartDateCostAllocationService → canonical daily rows → fixed-cost adapter/full-cost projection | `tests/business-start-date-cost-allocation-service.test.ts`; `tests/performance-fixed-cost-allocation-adapter.test.ts` | Renewal restates from the renewed record; unresolved overlap withholds only intersecting dates and remains review-required. Canonical daily rows are consumed without re-spreading. |
| EMI schedule, prepayment and settlement | Finance Loan schedule history/payment ledger → BusinessStartDateCostAllocationService → canonical daily EMI rows → fixed-cost adapter/full-cost projection | `tests/finance-loan-prepayment-service.test.ts`; `tests/business-start-date-cost-allocation-service.test.ts`; `tests/performance-fixed-cost-allocation-adapter.test.ts` | Fixed EMI / shorter tenure and schedule-history composition are implemented; settlement cutoff excludes future allocations. Commit compares loan, payment-ledger and prepayment-state revisions atomically. A competing-prepayment CAS regression was added; exact-head CI is pending. |
| Maintenance rate and accrual | Maintenance rate history + fully allocated Work daily km → immutable daily accrual → full-cost projection | `tests/maintenance-correction-indexeddb.test.ts`; Work daily allocation tests; Maintenance service tests | Accrual snapshots the effective operational-date rate and is idempotent for the same daily-distance revision. A changed source snapshot conflicts rather than silently rewriting the accrual. |

### 10.2 Findings that are now evidenced

1. **Trip cancellation attribution:** the earlier audit's missing cancellation snapshot is corrected in the current branch. Browser and Android cancellation closeout copy immutable tripContext; the public submitted-trip-financial read model exposes both submitted record kinds and refuses to invent context for legacy records.
2. **Fuel correction restatement:** the Business Expenses service projects append-only corrections before deriving fuel intervals and weighted rate history. A targeted regression now checks the corrected amount flows into the next completed interval's weighted rate. The test is not counted as passing until CI on the exact new head succeeds.
3. **Prepayment concurrency boundary:** the Finance prepayment commit uses one compare-and-set batch over Loan revision, payment-ledger revision and prepayment-state revision. Competing previews therefore cannot both commit against the same stale state. A direct competing-command regression has been added and awaits exact-head CI.
4. **Canonical fixed-cost consumption:** the Performance fixed-cost adapter consumes canonical daily EMI and Compliance rows verbatim. EMI/Compliance pre-business carry-forward is already present in those rows; only manual pre-business entries use the generic recovery schedule. This prevents duplicate recovery.

### 10.3 Correction-chain source provenance — implementation added, CI pending

The Business Expenses owner now exposes listCorrectionReferences(targetRecordId), returning the immutable correction record identity (historical-correction:<correctionId>) and chain revision separately from the original source record revision. FullCostBreakevenService carries those references into fuel activity and dated expense source references. The original purchase/expense envelope revision is not falsified or overwritten.

Regression coverage now checks:
- corrected fuel purchase values are applied before completed-interval weighted rate history is rebuilt;
- the Business Expenses owner returns the correction-chain reference independently;
- the full-cost calculation provenance contains the correction record reference for the affected fuel rate.

**Disposition: implementation and focused tests added; exact-head CI has not yet confirmed them.** Maintenance correction-capable sources remain subject to a separate owner-path verification; do not infer they are covered by the Business Expenses change.

### 10.4 Remaining verification boundaries

- The current source adapter tests use deterministic fixtures; they do not constitute a complete reconciliation of every migrated production record.
- The optimistic shared repository fence is not a database transaction or serializable snapshot.
- Browser/Room shared fixtures and Android reliability tests are automated parity evidence, not physical-device acceptance.
- The separate Performance product requirements for cumulative Driver Target Passbook, active-driving-day distance summaries and final UX approval remain open; this source audit does not close them.

**Re-audit disposition:** The earlier upstream blockers are materially addressed in source implementations and their adapters. The source read-model review is **partially closed**, with explicit correction-chain provenance still open and the two newly added regressions awaiting exact-head CI. Do not treat the historical statement “breakeven runtime implementation blocked” as a current source-code fact; PR #97 contains the Performance/full-cost calculation paths. Do not mark overall Performance product acceptance complete.

## 11. PR #97 follow-up — correction restore and active-driving-day source wiring (2026-11-17)

- Business Expenses correction records are global append-only records, not records owned by the feature:business-expenses: prefix. The backup participant now explicitly validates corrections whose featureId is business-expenses: original target presence/revision, contiguous correction-chain revisions, projected source validity, and matching chain-head identity. Fuel correction backup/restore coverage verifies the original purchase remains unchanged and the corrected amount is reproduced after restore.
- Maintenance expense corrections are separately owned by Maintenance. The Maintenance backup participant now validates Maintenance correction targets, contiguous chain revisions, projected amount validity and chain-head identity. The IndexedDB regression exercises correction replay after a records-table round trip.
- The Full-cost source projection now derives active-driving-day qualification from submitted completed-ride or cancellation-fee closeout records with immutable Work trip context. tripContext.shiftId is only captured by Work when an Online shift is active; the operational date is captured at trip creation and remains authoritative across a 04:00 crossing. A matching finalized daily-distance projection is added to provenance when available. If that projection is not yet available, the active day is still classified from the immutable trip context, while the distance source is marked incomplete rather than represented as confirmed zero.
- The full-cost result reports active-driving-day count and confirmed business kilometres per active day. Personal kilometres are not included in the numerator.
- Fuel historical corrections already restate the source-owned weighted-rate history; Business Expenses correction IDs/revisions are now explicitly carried into the downstream Full-cost provenance. Loan schedule/prepayment and Compliance validity/renewal remain governed by their owner services and effective-date snapshots; this follow-up does not mutate historical schedule or validity records.
- Maintenance per-kilometre accrual remains the only Maintenance cost currently included in the frozen Performance calculation contract. Whether visit/repair expense records are a separate eligible Full-cost item remains unresolved and must not be double-counted without explicit accounting approval.
- These additions are awaiting exact-head CI and do not close the complete source-reconciliation matrix or physical-device acceptance.


## 12. Effective-date provenance refinement — 2026-11-17

- Compliance correction references now flow from ComplianceAnalysisService through BusinessStartDateCostAllocationService into Performance fixed-cost source rows. The allocation provenance fingerprint includes correction references; a corrected Compliance validity date or amount is recalculated by the owner service and its correction chain is traceable downstream.
- EMI allocation rows now preserve scheduleVersion as well as the source loan revision. Performance fingerprints both, so prepayment schedule changes cannot be hidden behind an unchanged loan record identity.
- The owner services continue to determine effective dates: Compliance uses corrected inclusive validity dates; EMI uses the composite immutable schedule history and settlement cutoff. Performance consumes the resulting canonical daily rows and does not rebuild either schedule.
- Adapter and allocation tests now assert Compliance correction-chain references and EMI scheduleVersion. Exact-head CI is pending.

## 13. PR #97 implementation closure and current evidence — 2026-11-17

This section supersedes the pending exact-head CI and partially closed implementation dispositions in sections 10–12. It does not rewrite those historical baselines.

### 13.1 Source reconciliation matrix

| Source path | Current implementation and effective-date behaviour | Regression evidence | Implementation finding |
|---|---|---|---|
| Work/Shift and personal distance | Confirmed shift odometer facts feed the immutable daily business-kilometre projection; unallocated 04:00 boundary distance is withheld; inter-shift odometer gaps remain personal distance. Maintenance accrual requires fully allocated distance. | `tests/driver-workflow-v2.test.ts`, `tests/work-shift-contract.test.ts`, Android `WorkDailyBusinessKilometreStoreTest`, `MaintenanceCorrectionCapacitorAcceptanceTest` | Automated PWA/Room and recovery coverage passed; physical-device acceptance remains separate. |
| Fuel purchase corrections and weighted rates | Append-only correction chains are projected before full-to-full interval calculations. Corrected intervening purchase amounts restate the next completed interval and prospective weighted rate; the effective rate starts the day after interval completion. | `tests/business-expenses-service.test.ts`, `tests/business-expenses-backup.test.ts`, `tests/full-cost-breakeven-service.test.ts` | Correction values, correction IDs/revisions, restore and downstream fuel provenance are covered. Purchase spend is not double-counted as consumption cost. |
| Platform fees, challans and miscellaneous expenses | Corrections to business date/amount are projected by Business Expenses before dated outputs. Paid platform fees and challans are recognized on corrected effective dates; unpaid challans are excluded; reversals remain separate signed events on their own dates. | `tests/business-expenses-service.test.ts`, `tests/business-expenses-backup.test.ts`, `tests/full-cost-breakeven-contract-boundaries.test.ts` | Effective-date restatement and correction provenance are covered. |
| Trip fare, cancellation and trip-linked toll/parking | Immutable Work trip context supplies shift, vehicle and operational date; submitted closeout records supply gross fare/cancellation. Driver-paid toll/parking is counted once; linked duplicate expense and its reversal do not erase the trip obligation. | `tests/performance-trip-revenue-adapter.test.ts`, `tests/full-cost-breakeven-service.test.ts`, browser/Android cancellation snapshot tests | Source attribution and duplicate/reversal boundaries are covered; legacy missing context remains incomplete, not guessed. |
| Compliance | Compliance corrections are projected by the owner service. Corrected validity dates/amounts feed overlap review and canonical daily allocations; correction IDs/revisions flow through the Business Start Date allocation report into Performance provenance. | `tests/compliance-analysis-correction-projection.test.ts`, `tests/compliance-historical-correction.test.ts`, `tests/business-start-date-cost-allocation-service.test.ts`, `tests/performance-fixed-cost-allocation-adapter.test.ts` | Renewal/effective-date restatement, overlap withholding and downstream correction provenance are covered. |
| Loan EMI, prepayment and settlement | Fixed contractual EMI is retained; prepayment reduces tenure and creates immutable schedule versions. Canonical daily allocations carry scheduleVersion and apply the inclusive settlement cutoff; Performance consumes canonical daily rows without re-spreading them. | `tests/finance-loan-prepayment-service.test.ts`, `tests/business-start-date-cost-allocation-service.test.ts`, `tests/performance-fixed-cost-allocation-adapter.test.ts` | Schedule restatement, effective-date provenance, stale-preview concurrency and settlement cutoff are covered. |
| Maintenance correction and accrual | Maintenance expense corrections remain append-only and reproject from original plus full chain. Browser and Room backup validators check target, chain order/head and projected amount; restore reproduces projection/provenance. Work daily distance and immutable daily accrual snapshots remain unchanged. | `tests/maintenance-correction-indexeddb.test.ts`, Android `NativeMaintenanceBackupRoomTest`, `MaintenanceCorrectionCapacitorAcceptanceTest` | Correction/restore boundary is covered. Performance continues to include only confirmed per-km accrual; visit/repair expenses are not a second cost category without separate accounting approval. |
| Performance Passbook and active-driving-day distance | Cumulative Passbook runs from Business Start Date through selected end date; active day requires an Online Work shift and a submitted ride/cancellation closeout on the same immutable shift/date. Daily/weekly/monthly distance uses confirmed allocated business km and excludes personal km. | `tests/performance-calculation-v1.test.ts`, `tests/full-cost-breakeven-contract-boundaries.test.ts`, `scripts/performance-screen-browser-acceptance.mjs`, Android `PerformanceActiveDrivingDayRoomParityTest` | Approved addendum implementation and automated parity/acceptance coverage are complete. |

### 13.2 Exact automated verification

- At the time of this historical PR-head evidence section, PR #97 remained draft and unmerged. It was subsequently merged as `a15acb791a2e452a3bb84e271ab7b0e27c73500c`; see section 14 for post-merge status.
- Final exact PR head: `0f198be0d796a67521ea5d6763bac3d949f33718`, workflow run [`44095766482`](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44095766482).
- Architecture, Web, Android and Integrated regression jobs all passed on this exact SHA. Android emulator-backed Room/workflow/backup reliability, focused GPS lifecycle threading, and debug-signed phone-test APK publication also passed.
- At the time of this historical PR-head check, production geocoder verification was skipped and the update-compatible APK was skipped because PR #97 had not yet merged. Subsequent main-branch evidence is recorded in section 14.
- The final follow-up commit includes the leap-year/month-end recovery boundary and explicit per-day Passbook cumulative arithmetic assertions.

### 13.3 Remaining evidence boundaries

1. This closes the automated source-owner/correction/effective-date implementation matrix against deterministic fixtures. It does not prove a record-by-record audit of a deployed production dataset; no such dataset is present in this repository evidence.
2. The cross-source snapshot guard remains an optimistic revision-vector fence, not a serializable database transaction.
3. Maintenance visit/repair expenses remain outside Performance costs under the current approved accounting boundary; no duplicate Maintenance cost is introduced.
4. Physical Android phone acceptance remains deferred to the agreed final testing stage.
5. Final visual composition approval remains separate from the calculation and rendered-PWA implementation evidence.

**Implementation disposition:** the requested source reconciliation, correction/restore provenance, Passbook and active-driving-day distance implementation gates are closed in PR #97 with automated regression coverage. The remaining items above are explicitly separate production-data, architecture-guarantee, accounting-policy or release-acceptance boundaries.

## Subsequent documentation-head verification — 2026-11-17

The documentation reconciliation at PR head `29e21174f682e8de1ef3a605f5b8cdc6fdd9d800` was independently verified by [workflow run #44098341486](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44098341486). Architecture, Web, Android and Integrated regression all completed successfully. The Android Room/workflow/backup reliability gate and debug-signed phone-test APK publication passed. Production geocoder verification was skipped by workflow configuration; physical-device acceptance remains deferred. This commit contained documentation changes only; the code-bearing implementation and its full test evidence remain recorded separately above.


## 14. Post-merge source and correction evidence reconciliation — 2026-11-17

### Repository and CI state

- PR #96 and PR #97 are both merged. PR #97 merge commit: `a15acb791a2e452a3bb84e271ab7b0e27c73500c`. PR #96 documentation merge commit / main baseline at the start of this quality pass: `b54181330e4e89d1f25b2e1e56a40b8264f19014`.
- The merged implementation passed Architecture, Web, Android, Production geocoder verification and Integrated regression on main commit `a15acb7` in [run #44107617073](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44107617073).
- The subsequent documentation-only main commit `b541813` passed Architecture and Web but its Android instrumentation gate failed in `MaintenanceCorrectionCapacitorAcceptanceTest` at `Driver form` ([run #44110381218](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44110381218)). The Integrated regression gate failed because Android was unsuccessful; production geocoder verification was skipped because it depends on Android. The failure occurred after the Admin correction had appended and the original record had been verified unchanged, but before this test reached the Driver correction, cross-driver rejection and Room restore assertions.

### Correction-chain evidence status

- **Browser/IndexedDB:** `HistoricalCorrectionService` appends immutable correction records and updates the per-target chain head through one compare-and-set batch. The Maintenance browser tests validate correction projection, original-record immutability, backup validation, restore and provenance reproduction. The rendered-PWA Maintenance correction acceptance is part of the passing Web job on `b541813`.
- **Android/Room:** the Android acceptance test covers Admin correction, Driver correction of the driver's own record, rejection of another driver's record, append-only chain revisions and backup/restore. The failing `b541813` run did not complete the latter Driver/restore assertions in that test. Draft PR #98 corrects the test's readiness wait and extracts the shared WebView helpers without weakening assertions. Its exact head `3df3a20babc9078eaa19696bedc6bc2f7a756096` passed Architecture, Web, Android and Integrated regression in [run #44114268889](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44114268889); the Android full instrumentation gate passed, re-verifying the Driver correction, cross-driver authority, chain and Room restore path. Post-merge production geocoder/release verification remains pending.
- **Source preservation:** the intended invariant remains that the original Maintenance expense, Work odometer/daily-distance facts and immutable Maintenance accrual snapshots are not rewritten by a correction. Correction projections are downstream views with chain-head/provenance validation.
- **Performance cost boundary:** Maintenance visit/repair expense corrections are not silently added as a second Performance cost category. The approved Performance Maintenance cost remains confirmed business kilometres multiplied by the effective per-kilometre accrual rate.

### Production-data boundary

The source-owner and correction/effective-date implementation matrix is supported by deterministic repository fixtures and automated browser/Room paths. However, no deployed production database/export is included in the repository or connected evidence reviewed here. Consequently, a record-by-record reconciliation of historical production records, migrated source IDs/revisions, correction chains, effective dates and resulting Performance values remains **open / not evidenced**. This is a separate data-validation task and must not be inferred from CI or synthetic fixtures.

### Other outstanding gates

- The revision-vector snapshot boundary detects observed source drift but is not strict transactional/MVCC snapshot isolation; retain that limitation in release reporting.
- The latest `b541813` run skipped production geocoder verification after Android failed. The preceding main push on `a15acb7` passed it; final-main verification must pass it again after the quality fix is merged.
- Live Dropbox OAuth/account-backed upload, download, history, revocation and restore acceptance remains a separate owner-run gate; automated mocks do not establish it.
- Physical Android phone/OEM acceptance remains explicitly deferred by the owner.
- Final Performance visual composition approval remains separate from calculation and wiring completion.
- Signed/update-compatible and unsigned release APK publication must be checked on the final successful main push; those release steps were skipped in the failed `b541813` run.

## 2026-12-11 — Shared pre-business recovery policy update

This addendum supersedes the historical §14/§15-era implementation note in §14.2 that only manual pre-business entries use a generic recovery schedule. That statement accurately described the earlier implementation but no longer represents the approved policy.

The owner has confirmed that eligible manual pre-business costs join the same aggregate 18-month pool as qualifying pre-start Compliance amounts and complete scheduled EMI amounts. A manual entry qualifies only with an explicit valid business/effective date strictly before the Business Start Date. Creation/edit timestamps are not substitutes. Undated, invalid or unreviewed entries remain review-required and excluded until their actual effective date is explicitly assigned with correction/audit provenance.

Performance continues to own manual entry records and their lifecycle. The Business Start Date allocation capability owns the combined recovery schedule and consumes eligible manual records through Performance's public read contract. There is no separate Performance manual-only recovery allocator. Every eligible EMI, Compliance and manual source amount must be counted once, with canonical daily rows and source provenance.

This is a policy reconciliation, not implementation evidence. The existing audit findings about canonical EMI/Compliance pass-through remain historical. The current production-path composition and member/summary handling must be verified against the updated contracts before this requirement is closed.
