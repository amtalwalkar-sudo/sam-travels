# Calculation Input Dependency Investigation and End-to-End Implementation Contract

## Purpose

Establish which inputs are genuinely essential to each business calculation, how calculations behave when source data is absent or unavailable, and how results should mature while the business is first collecting data.

This document is the authoritative end-to-end calculation implementation contract. Historical investigation findings below describe code inspected on the referenced revisions; user-approved decisions and the approved implementation plan are binding requirements. Implementation is authorized by the user's explicit approval in the conversation. Binding execution rules are in [CALCULATION_IMPLEMENTATION_GUARDRAILS.md](./CALCULATION_IMPLEMENTATION_GUARDRAILS.md).

## Working principles

1. Calculate each independently supportable result without waiting for unrelated source categories.
2. Never turn unknown, missing, pending, invalid, or failed-to-read data into a verified zero.
3. Preserve authoritative source ownership, provenance, date effectiveness, reconciliation, and accounting safeguards.
4. Distinguish a confirmed absence of a cost from a cost category that has not yet been entered or reviewed.
5. Report partial results with explicit completeness and unavailable reasons; do not present partial results as complete.
6. A source failure should block only calculations that genuinely require that source, not unrelated calculations.
7. During startup, allow data collection and supported calculations to proceed progressively. Do not invent odometer distance, fuel rates, or accruals.

## Investigation status

- Baseline investigation: complete for the four requested areas (expense completeness, source failure isolation, remaining Performance/fixed-cost dependencies, and result presentation), with open product decisions recorded below.
- Investigation: completed for the areas recorded in the evidence baselines; implementation must still validate assumptions against current source and tests.
- Implementation: authorized by the user; Phase 0 is beginning on this branch.
- Execution plan: approved. Follow the binding guardrails and maintain requirement traceability through implementation, tests, and UI verification.

## Evidence baseline 1 — calculation services and domain logic

**Repository revision inspected:** `main` at `51414c51563fb184ac91b298d1f11d565ce145d8`.

**Files directly inspected:**
- `packages/application/src/full-cost-breakeven-service.ts`
- `packages/application/src/performance-calculation-service.ts`
- `packages/domain/src/full-cost-breakeven.ts`
- `packages/domain/src/performance-calculation-v1.ts`
- `packages/application/src/business-start-date-cost-allocation-service.ts`
- `packages/application/src/performance-operating-cost-adapter.ts`
- `packages/application/src/performance-fixed-cost-allocation-adapter.ts`
- `packages/application/src/business-expenses-service.ts`
- `packages/application/src/vehicle-service.ts`

This was a focused source inspection, not a complete call-graph, UI, runtime, or test audit. Any statement below is limited to the paths inspected.

### Finding 1 — Full-Cost Breakeven vehicle resolution

The Full-Cost Breakeven service resolves an eligible operating vehicle and throws if it cannot resolve exactly one eligible vehicle.

- **Classification:** confirmed hard dependency in the current service path.
- **Meaning:** without a uniquely identified vehicle, the service currently cannot safely establish the vehicle context for the calculation.
- **Not yet decided:** whether this remains a hard blocker for every component or whether business-wide components can be calculated independently without vehicle-specific components.

### Finding 2 — Business Start Date

The Performance calculation service requires a Business Start Date and rejects a selected period entirely before that date. The fixed-cost allocation adapter also checks that its allocation snapshot uses the expected Business Start Date.

- **Classification:** confirmed hard dependency for the current Performance/fixed-cost allocation path.
- **Meaning:** this is not merely a missing expense category; it is a time-basis input for the calculation.
- **Not yet decided:** whether other calculations or independently supported sub-results can run before Business Start Date is configured. Do not invent a default date.

### Finding 3 — all-or-nothing source reads

The inspected Full-Cost Breakeven and Performance services aggregate source reads with `Promise.all`.

- **Classification:** confirmed technical failure dependency in the inspected orchestration.
- **Meaning:** rejection of one participating read can reject the enclosing calculation even when other source reads succeeded.
- **Recommendation for later design:** isolate source read failures by calculation dependency and return independently supported results with explicit unavailable/incomplete status. Preserve failure visibility; do not swallow errors or substitute zero.

### Finding 4 — missing effective fuel rate

In the inspected Full-Cost Breakeven projection, a fuel contribution can be initialized as zero when no effective fuel rate is available. When confirmed business distance exists but the rate is missing, completeness is marked incomplete.

- **Classification:** partial-result behaviour exists, with a presentation/accounting risk to verify.
- **Meaning:** the zero contribution is not evidence that fuel cost is actually zero. The incomplete status is essential to interpreting the result.
- **Recommendation:** represent the component as unknown/unavailable for that period, or otherwise ensure zero is never mistaken for a verified zero cost. Do not include an estimated rate in authoritative totals.

### Finding 5 — missing Maintenance accrual

The inspected Full-Cost Breakeven path marks Maintenance incomplete when confirmed business distance exists without a corresponding accrual. It can still construct a partial result.

- **Classification:** partial-result behaviour exists.
- **Meaning:** a missing accrual must not be treated as a confirmed zero Maintenance cost.
- **Recommendation:** retain the incomplete status and investigate whether all relevant date/distance combinations are detected, including pending daily allocation.

### Finding 6 — empty business-expense source and completeness

The inspected Full-Cost Breakeven service initializes the Business Expenses completeness category as complete. The inspected path did not establish that an empty expense list means the category has been reviewed and confirmed to contain no expenses.

- **Classification:** confirmed gap in the inspected completeness evidence; broader source behaviour still needs verification.
- **Risk:** absence of records may be indistinguishable from no expense having been entered.
- **Recommendation:** distinguish an explicitly confirmed empty category from an unreviewed/missing source. Verify this for platform fees, traffic challans, toll/parking and miscellaneous expenses before deciding the exact mechanism.

### Finding 7 — Performance domain treatment of individual missing/unverified rows

The inspected Performance domain calculation accepts collections of revenue and cost rows. It excludes unverified rows from authoritative totals and adds incomplete completeness entries. It also builds daily outputs across the period using zero-valued buckets when no row exists for a date.

- **Classification:** confirmed domain-level behaviour; interpretation depends on the completeness inputs supplied by adapters.
- **Meaning:** a missing row is not automatically evidence that the actual amount was zero. The completeness projection must tell the consumer whether that source/date is known to be complete.
- **Open verification:** inspect every adapter and caller to ensure absent rows, pending entries, and source-read failures are classified correctly.

### Finding 8 — fixed-cost allocation safeguards

The inspected fixed-cost allocation adapter consumes canonical EMI and Compliance daily allocation rows rather than rebuilding them. It reports review-required status for unresolved overlaps, missing original validity windows, incomplete daily allocation rows, and historical sources with no eligible allocation days.

- **Classification:** confirmed accounting safeguards in the inspected adapter.
- **Requirement:** resilience must not bypass these safeguards, reconstruct allocation rows independently, or include withheld/review-required amounts as verified costs.

## Initial data collection — current understanding and items to verify

The following describes the intended safe interpretation of startup states. It is not yet a claim that every UI and service currently behaves this way.

### A. No starting odometer recorded

- No confirmed baseline exists from which to derive distance.
- Do not infer zero kilometres driven and do not invent a starting reading.
- Distance-dependent fuel and Maintenance calculations cannot yet produce verified consumption costs.
- Independently supported fixed costs, revenue, and manually entered expenses may still be calculated where their own date/source requirements are satisfied.
- **Needs investigation:** exact Work startup behaviour, whether a starting reading is mandatory to begin a shift, and how the app represents the not-yet-established distance state.

### B. Starting odometer exists, but no confirmed daily business distance

- The starting reading is a baseline, not business distance by itself.
- Only fully allocated, authoritative daily business kilometres should feed consumption-based costs.
- Pending, disputed, or unallocated distance must not be counted as confirmed business kilometres.
- **Needs investigation:** how the first shift, first operational day, 04:00 boundary, and recovery/retry paths establish the first confirmed daily distance.

### C. Fewer than two qualifying full-tank fills

- Fuel purchases remain valid purchase/expense records.
- The consumption interval needed to establish the fuel rate is not yet complete.
- Do not estimate a rate or treat the unavailable rate as verified zero.
- Where confirmed business kilometres exist but no effective rate exists, fuel cost completeness must remain incomplete.
- **Needs investigation:** exact full-tank interval algorithm, eligibility rules, effective-date semantics, correction/reversal handling, and what the app currently displays before the first rate is established.

### D. Two qualifying full-tank fills and sufficient interval evidence

- A rate may be established only when the implemented interval's required distance and purchase evidence is complete and valid.
- The effective date must follow the existing fuel-rate contract; do not backdate a rate into periods for which it was not effective.
- **Needs investigation:** verify the exact effective date and the handling of partial refills, missing readings, odometer corrections, and out-of-order entries against code and tests.

### E. Normal operation

- Confirmed daily business kilometres feed the relevant consumption/accrual calculations.
- Maintenance accrual uses only confirmed allocated distance and the rate effective on that operational date.
- Fixed costs and expenses contribute from their authoritative source records and applicable dates.
- A missing or failed unrelated source should not prevent independently supportable outputs.

## Provisional dependency classifications

| Input/source | Current evidence | Provisional classification |
|---|---|---|
| Eligible operating vehicle | Full-Cost service requires exactly one | Hard dependency in current Full-Cost service |
| Business Start Date | Required by Performance and fixed-cost allocation snapshot | Hard dependency in current path |
| Confirmed business distance | Needed for distance-based consumption costs | Essential to those components, not necessarily to all calculations |
| Effective fuel rate | Missing rate leads to incomplete fuel contribution | Essential to verified fuel consumption cost when distance exists |
| Maintenance accrual | Missing matching accrual marked incomplete | Essential to verified Maintenance cost for applicable distance |
| Expense records / explicit no-expense confirmation | Empty source not proven complete | Completeness evidence gap |
| Individual source read success | `Promise.all` rejects on a failed read | Technical dependency; scope should be narrowed |
| EMI/Compliance allocation integrity | Canonical rows and review-required checks | Accounting safeguard; must remain intact |

## Investigation sequence recorded at baseline 1 — Work odometer startup and fuel interval lifecycle (completed in baseline 2)

The next investigation should inspect actual code and tests, not infer behaviour from this document.

### Work odometer / daily distance

1. Identify the authoritative starting-odometer source and the exact first-start flow.
2. Determine whether a shift can start without a baseline and what happens if the baseline is absent.
3. Trace first shift completion through daily allocation, including operational-date/04:00 handling.
4. Verify personal-distance gaps, unallocated distance, active-trip deferral, retry/recovery and corrections.
5. Establish what Full-Cost Breakeven and Performance receive before any confirmed daily distance exists.
6. Inspect browser and Android/Room parity tests for these initial states.

### Fuel purchase / full-tank interval

1. Trace fuel purchase validation and persistence.
2. Trace full-tank versus partial-refill classification.
3. Identify exact interval start/end requirements and the two-full-tank rule.
4. Establish when a rate first becomes effective and how it applies to historical dates.
5. Verify behaviour with zero fills, one full fill, two full fills, partial fills between full fills, missing odometer evidence, corrections, reversals, and out-of-order entries.
6. Trace how unavailable fuel rates reach Breakeven and Performance, including completeness and UI presentation.
7. Inspect unit, integration, browser/Room parity, and recovery tests.

## Investigation ledger

| ID | Area | Status | Outcome |
|---|---|---|---|
| INV-01 | Calculation service/domain dependency baseline | Partially inspected | Findings 1–8 above; callers/adapters/tests not exhaustively traced |
| INV-02 | Work starting odometer and first daily-distance lifecycle | Not started | Next investigation |
| INV-03 | Fuel full-tank interval and first effective rate | Not started | Next investigation |
| INV-04 | Expense-category completeness and explicit empty confirmation | Investigated — see baseline 4 | No per-category reviewed/confirmed-empty state; challan recognition date ambiguity recorded |
| INV-05 | Cross-calculation source failure isolation | Investigated — see baseline 5 | All-or-nothing orchestration confirmed; safe independent output candidates recorded |
| INV-06 | Remaining fixed-cost, revenue, target and other calculation dependencies | Investigated — see baseline 6 | Empty EMI/Compliance/revenue sources and hard configuration prerequisites verified |

## Rules for maintaining this document

- Add each investigation's evidence, file paths, relevant functions, tests, and observed outcomes to this document.
- Label findings as **confirmed**, **partially confirmed**, **not verified**, or **open**.
- Separate current implementation behaviour from desired behaviour and decisions awaiting user approval.
- Do not promote a recommendation into an implementation requirement without review.
- Do not change application code as part of the investigation-only work.
- When all relevant investigations are complete, prepare a phased execution plan with scope, dependencies, migration/data safety, tests, acceptance criteria, and rollout order. Review that plan before implementation begins.

## Historical non-goals recorded during investigation (superseded for the approved implementation)

- No changes to calculation algorithms, source adapters, UI, schemas, or persistence.
- No silent default values for missing data.
- No weakening of odometer, fuel interval, allocation, provenance, correction, or reconciliation rules.
- No implementation sequencing decisions based solely on the first partial inspection.


## Evidence baseline 2 — Work first odometer and fuel interval lifecycle

**Repository revision inspected:** `main` at `51414c51563fb184ac91b298d1f11d565ce145d8`.

**Additional files directly inspected:**
- `packages/features/work/presentation/DriverWorkflowPanel.tsx`
- `packages/domain/src/driver-workflow.ts`
- `packages/domain/src/work-distance-rules.ts`
- `packages/application/src/driver-workflow-service.ts`
- `packages/application/src/full-cost-breakeven-work-distance.ts`
- `packages/application/src/business-expenses-service.ts`
- `packages/features/business-expenses/calculations.ts`
- `packages/features/business-expenses/fuel-cost-rate-history.ts`
- `apps/web/src/ui/FuelEntryPanel.tsx`
- `contracts/work-distance-rules-v1.json`
- `docs/WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md`
- `docs/FUEL_ENTRY_AND_BUSINESS_EXPENSE_CALCULATION_CONTRACT.md`
- `tests/work-distance-rules-parity.test.ts`
- `tests/driver-workflow-v2.test.ts`
- `tests/driver-workflow-parity.test.ts`
- `tests/business-expenses-calculations.test.ts`
- Android Work workflow contract and instrumentation test paths, including `DriverWorkflowContract.kt`, `DriverWorkflowV2Test.kt`, and `DriverWorkflowPersonalDistanceParityTest.kt`.

This remains a source-and-test inspection. Tests were inspected but not executed as part of this documentation investigation.

### Finding 9 — first Work shift requires an explicit baseline reading

The Work panel shows "Not available yet" when no confirmed odometer exists. On the first shift it leaves the shift-start odometer field empty, explains that personal kilometres are unavailable, and disables Start shift until a reading is entered. The user-entered reading is a non-negative whole kilometre value.

The domain rule accepts the first reading only when there is no previous confirmed reading and no supplied previous-reading/personal-distance fields. It becomes the shift's baseline; it does not create business distance or personal distance by itself.

- **Classification:** confirmed startup prerequisite for the current v2 Work shift flow.
- **Practical effect:** before the first baseline reading is entered, the driver cannot start a v2 Work shift and cannot generate shift-derived business kilometres. The app does not infer the reading from GPS or another source.
- **Important distinction:** this does not mean all other business records or calculations must be blocked. Fuel purchases can be entered separately subject to their own validation and vehicle setup.
- **Subsequent shifts:** the start reading cannot be lower than the last confirmed reading. Any positive gap is recorded as personal kilometres, not business kilometres.

### Finding 10 — Work business distance is only known after a confirmed shift end/rotation

The shift-end rule calculates business kilometres as the confirmed end reading minus the confirmed start reading. A lower end reading is rejected. Equal readings are valid and represent a confirmed zero-business-kilometre shift.

The daily Work projection is derived from committed shift events. Full-Cost Breakeven's distance projection includes a daily record's business kilometres only when the record identity/schema, entry set, allocation status, unallocated total, and reconciled total all validate. Otherwise the contribution is withheld from the confirmed distance total and the source is marked incomplete.

- **Classification:** confirmed accounting boundary.
- **Practical effect:** a starting reading alone is not enough for distance-based costs. A completed shift or rotation must provide the second confirmed reading and a fully allocated daily projection.
- **Zero versus unknown:** a confirmed equal start/end reading is a real zero-distance contribution. A missing end reading, missing daily projection, or pending/unallocated contribution is not a confirmed zero-distance day.
- **Boundary:** an unconfirmed 04:00 cross-boundary contribution remains unallocated and excluded until the approved rotation confirms it. Maintenance must not accrue on it.

### Finding 11 — Fuel purchases are independent of an active Work shift, but currently require their own odometer entry

The Fuel Entry UI says a purchase can be recorded at any time without an active shift or trip. It requires an active operating vehicle and requires the user to enter an odometer reading, price/kg, and amount paid. The purchase contract also requires a positive whole-kilometre odometer value.

The panel's "latest recorded odometer" hint is derived from prior fuel purchases. It does not prefill the new odometer value from the Work shift baseline. A lower-than-latest-fuel-purchase reading produces a warning in the UI but is not blocked there; the interval calculation later withholds invalid full-checkpoint distance.

- **Classification:** confirmed independent entry path with a separate required measurement.
- **Practical effect:** fuel purchases can be recorded before the first Work shift, but not without entering an odometer value in the current UI/schema. Fuel entry is therefore not blocked by absence of a Work shift baseline, but it has its own odometer requirement.
- **Open requirement alignment:** the current Fuel Entry UI and contract require a manually entered odometer. This should be reconciled with the previously discussed simplified entry requirement before implementation work; do not silently change either contract or form as part of this investigation.
- **Not established by this inspection:** whether the intended future UI should derive/suggest the fuel odometer from the latest confirmed Work reading, retain a separate manually entered reading, or use another approved approach.

### Finding 12 — the first full-tank refill is a baseline, not a completed consumption interval

The fuel interval algorithm pairs consecutive non-partial (full-tank) purchases for each vehicle.

- The first full-tank purchase establishes the opening checkpoint.
- With only one full-tank checkpoint, the algorithm emits an explicit incomplete interval with `awaiting_full_checkpoint`; it does not publish km/kg, effective cost/kg, or cost/km.
- Partial purchases after the opening checkpoint and up to and including the next full-tank closing checkpoint contribute their calculated quantity and spend to that interval.
- The opening baseline purchase is not included in the interval it opens.
- Two full-tank checkpoints are therefore the minimum for the first interval, provided the odometer delta is positive and source timestamps/ordering are valid.
- If there are no full-tank checkpoints, partial-only purchases do not establish an interval. The purchases remain source records, but no consumption rate can be calculated.

- **Classification:** confirmed algorithm behaviour.
- **Practical effect:** before the first full-tank purchase, there is no interval baseline. After the first full-tank purchase, the baseline exists but the interval is still incomplete. After the next valid full-tank purchase, the first interval can become available.

### Finding 13 — fuel rate is prospective and begins after the closing checkpoint's business date

The rate-history builder uses available intervals with positive distance and spend. It accumulates interval spend and distance into a weighted average. For each completion business date, the resulting rate's `effectiveFrom` is the following calendar date. The fuel business date is derived using the Asia/Kolkata calendar.

- **Classification:** confirmed effective-date rule in the inspected implementation.
- **Practical effect:** completing the first interval does not backdate its cost/km rate to the opening checkpoint or the interval period. It becomes effective from the day after the closing refill's business date.
- **Safeguard:** periods before the first effective date have no established rate from this history. They must remain explicitly incomplete where confirmed business distance needs fuel costing; do not retroactively fill them with the later rate.

### Finding 14 — invalid full-checkpoint distance is withheld, not estimated

The interval algorithm marks an interval `needs_attention` when the closing odometer does not exceed the opening checkpoint, when another purchase makes the checkpoint timestamp ambiguous, or when the interval source ordering is invalid. It does not publish mileage or cost/km for that interval. The rate-history builder only consumes available intervals.

- **Classification:** confirmed accounting safeguard for the inspected cases.
- **Open verification:** confirm how corrections, reversals, out-of-order historical entries, partial-refill odometer regressions, and restored data affect the interval projection and its provenance.

## Startup behaviour established by this investigation

| Startup state | What the current code establishes | What can still proceed |
|---|---|---|
| Operating Driver/Vehicle configured; no Work baseline reading | Work shift start remains disabled until a non-negative first odometer is entered | Fuel entry can be opened independently if an active operating vehicle exists, but it requires its own odometer entry; other source records have their own requirements |
| First Work baseline entered; no shift end yet | Shift is active, but no shift-derived business distance has yet been finalized | Revenue and independent expense/fixed-cost sources may still be recorded/calculated where their own requirements are met |
| Shift ended with equal start/end readings | Confirmed zero business km | Other supported cost/revenue components can still calculate; distance-based costs use confirmed zero only if the daily projection is complete |
| One full-tank purchase only | Opening fuel checkpoint exists; interval is incomplete | Fuel purchase remains recorded; no consumption rate is available |
| Partial purchases after first full tank, before next full tank | Purchases are retained and await interval closure | No completed rate until the next valid full-tank checkpoint |
| Two valid full-tank checkpoints | First completed interval can establish a rate | Rate is effective from the day after the closing purchase's Asia/Kolkata business date |
| Pending/unconfirmed 04:00 rotation | Cross-boundary distance remains unallocated and excluded from confirmed distance | Independent calculations/sources may proceed; Maintenance must wait for fully allocated daily km |

## New open questions from baseline 2

1. Fuel Entry currently requires a separate odometer value even though it can be used before a Work shift. Confirm the intended product rule for how this reading relates to Work's authoritative odometer.
2. Confirm the desired UI location and driver access for Fuel Entry against the current implementation; this investigation only traced the existing Fuel Entry panel and its service dependencies.
3. Verify whether partial-refill odometer anomalies are validated consistently, not only the opening-to-closing full-checkpoint delta.
4. Trace fuel corrections/reversals and out-of-order historical edits through rate-history rebuild, Breakeven and Performance, including whether earlier rate snapshots are intentionally recomputed or retained.
5. Verify Android Room and browser parity for the fuel calculation lifecycle, not just Work odometer rules. The feature calculation module is platform-neutral, but a full Room read/write integration trace remains outstanding.

## Investigation ledger update

| ID | Area | Status | Outcome |
|---|---|---|---|
| INV-01 | Calculation service/domain dependency baseline | Partially inspected | Findings 1–8 above; callers/adapters/tests not exhaustively traced |
| INV-02 | Work starting odometer and first daily-distance lifecycle | Source and test paths inspected | First v2 shift requires explicit baseline; distance requires confirmed end/rotation and fully allocated reconciled daily projection; Android/browser parity test paths exist |
| INV-03 | Fuel full-tank interval and first effective rate | Core calculation, UI, contract and unit tests inspected | First full refill is baseline; second valid full refill closes first interval; rate starts next Asia/Kolkata business date; Fuel UI independently requires an odometer |
| INV-04 | Expense-category completeness and explicit empty confirmation | Open | Requires source and UI/caller verification |
| INV-05 | Cross-calculation source failure isolation | Open | Requires full dependency graph and failure-path tests |
| INV-06 | Remaining fixed-cost, revenue, target and other calculation dependencies | Open | Scope to be established from actual call graph |


## Evidence baseline 3 — calculation outputs before Work distance exists

**Repository revision inspected:** `main` at `51414c51563fb184ac91b298d1f11d565ce145d8`.

**Additional files directly inspected:**
- `packages/application/src/full-cost-breakeven-service.ts`
- `packages/domain/src/full-cost-breakeven.ts`
- `packages/application/src/business-start-date-cost-allocation-service.ts`
- `packages/application/src/performance-calculation-service.ts`
- `packages/application/src/performance-admin-settings-service.ts`
- `packages/application/src/performance-operating-cost-adapter.ts`
- `packages/application/src/performance-trip-revenue-adapter.ts`

### Finding 15 — Business Start Date is also a hard dependency for Full-Cost Breakeven

The Full-Cost Breakeven service calls the canonical Business Start Date cost-allocation report. That report throws `business_start_date_not_configured` when the Business Start Date setting is absent.

- **Classification:** confirmed hard dependency for the current Full-Cost Breakeven path, in addition to its exactly-one-eligible-vehicle requirement.
- **Meaning:** even if the user has some expenses or distance records, the current service cannot produce its Full-Cost result without the Business Start Date used by EMI/Compliance allocation.
- **Safeguard:** do not invent a date or reconstruct fixed-cost allocations outside their owning service.

### Finding 16 — Performance also requires a configured monthly Driver Target

The Performance service reads the monthly Driver Target as a required source. `PerformanceAdminSettingsServiceV1.getMonthlyTargetPaise()` throws `performance_driver_target_not_configured` if the settings record does not exist. A configured target of zero is valid; absence of the settings record is not treated as zero.

- **Classification:** confirmed hard dependency in the current Performance service.
- **Meaning:** Performance currently cannot run before both Business Start Date and the monthly Driver Target are configured.
- **Not a reason to block:** a target explicitly configured as zero is valid and distinct from a missing target.

### Finding 17 — Full-Cost Breakeven can still calculate dated costs without any Work distance, but its distance completeness can be misleading

When the authoritative Work repository is available but contains no daily-distance records and no trip-context records in the selected period, the inspected projection produces no activity rows and no active-day source issues. The domain distance-completeness check uses `every(...)` over the active-driving-day-distance completeness entries; with no such entries, it evaluates as complete.

The domain calculation then:
- emits daily rows for the selected date range;
- defaults business kilometres to zero when there is no activity row;
- continues adding dated costs such as EMI, Compliance and entered business expenses;
- returns `null` for average business kilometres per active driving day when no active days qualify.

Separately, the service marks Maintenance accruals unavailable when there are no committed daily business-kilometre accruals and no positive confirmed distance.

- **Classification:** confirmed empty-source completeness gap in the distance summary.
- **Risk:** a brand-new installation with no starting odometer or Work activity can expose a distance summary of zero kilometres marked complete, even though no baseline/distance evidence has yet been established. This conflates "no distance data yet" with "confirmed zero distance."
- **Important nuance:** the overall daily cost completeness is still affected by Maintenance being unavailable; the misleading status is specifically the distance summary's completeness.
- **Recommendation for later design:** represent "not yet established" separately from a verified zero-distance day. A confirmed zero-distance shift (equal start/end readings and a valid fully allocated daily projection) must remain distinguishable from no Work distance records at all.
- **Positive behaviour:** fixed/date-based costs can still be projected without Work distance. The calculation does not need to block all dated-cost contributions merely because fuel/maintenance distance inputs are not yet available.

### Finding 18 — Performance emits zero-valued daily rows when individual source rows are absent, with completeness supplied separately

The Performance domain calculation creates daily rows from Business Start Date through the requested period end. When no verified revenue or cost row exists for a date, the corresponding amount bucket defaults to zero. Unverified rows are excluded and add incomplete completeness entries. Daily `complete` is derived from the supplied global/date-scoped completeness entries.

The inspected trip-revenue adapter reports trip-financial completeness when it finds no unresolved submitted trip financial records or invalid backfills. The operating-cost adapter forwards Full-Cost source completeness.

- **Classification:** confirmed domain defaulting behaviour; correctness depends on completeness adapters and source workflow guarantees.
- **Meaning:** zero in a daily bucket is not, by itself, proof that all possible revenue/cost entries were made. The provenance/completeness result must be read with it.
- **Open verification:** inspect the full Performance screen/read-model presentation to ensure incomplete/unavailable results are not rendered as authoritative zero profit or target position.

### Updated startup calculation behaviour

| Startup configuration/data | Full-Cost Breakeven | Performance |
|---|---|---|
| No Business Start Date | Blocked by canonical allocation report | Blocked by Business Settings adapter |
| Business Start Date present, no eligible operating vehicle | Blocked by current exactly-one-vehicle scope | Vehicle dependency is not directly required by the pure Performance domain, but its operating-cost adapter obtains costs through Full-Cost projection |
| Business Start Date and vehicle present, no Work distance records | Dated costs can still be calculated; distance summary currently risks reporting zero as complete; Maintenance marked unavailable | Can calculate domain rows only if monthly Driver Target is also configured; Work-distance-derived costs are absent and inherited completeness matters |
| Business Start Date present, Driver Target absent | Not a direct Full-Cost requirement | Blocked by `performance_driver_target_not_configured` |
| Business Start Date and Driver Target present, no verified revenue/cost rows | Not applicable | Domain can produce zero-valued daily rows; completeness determines whether those zeros can be interpreted as complete |

## Corrections to earlier baseline wording

- Finding 2 is expanded: Business Start Date is a confirmed hard dependency for both the inspected Performance path and Full-Cost Breakeven's canonical allocation report.
- The initial Full-Cost vehicle requirement remains confirmed.
- The Performance monthly Driver Target is an additional confirmed hard dependency; it was not fully captured in baseline 1.
- Finding 17 is a stronger and more specific issue than the initial empty-distance concern: the Full-Cost distance summary can mark an entirely absent Work distance source as complete zero. This must be considered separately from the expense-category completeness gap.

## Investigation ledger update

| ID | Area | Status | Outcome |
|---|---|---|---|
| INV-01 | Calculation service/domain dependency baseline | Partially inspected | Findings 1–8 and 15–18; key service/domain paths inspected, but full caller/UI failure audit remains |
| INV-02 | Work starting odometer and first daily-distance lifecycle | Source and test paths inspected | First v2 shift requires explicit baseline; distance requires confirmed end/rotation and fully allocated reconciled daily projection; Android/browser parity test paths exist |
| INV-03 | Fuel full-tank interval and first effective rate | Core calculation, UI, contract and unit tests inspected | First full refill is baseline; second valid full refill closes first interval; rate starts next Asia/Kolkata business date; Fuel UI independently requires an odometer |
| INV-04 | Expense-category completeness and explicit empty confirmation | Open | Requires source and UI/caller verification |
| INV-05 | Cross-calculation source failure isolation | Open | Requires full dependency graph and failure-path tests |
| INV-06 | Remaining fixed-cost, revenue, target and other calculation dependencies | Partially inspected | Business Start Date and monthly Driver Target are confirmed Performance requirements; remaining source/caller requirements still need verification |


## Evidence baseline 4 — business-expense completeness and empty-category meaning

**Repository revision inspected:** `main` at `51414c51563fb184ac91b298d1f11d565ce145d8`.

**Additional files directly inspected:**
- `packages/application/src/business-expenses-service.ts`
- `packages/features/business-expenses/calculations.ts`
- `packages/application/src/full-cost-breakeven-service.ts`
- `packages/application/src/admin-form-definitions.ts`
- `apps/web/src/ui/AdminExpenseEntryForm.tsx`
- `apps/web/src/ui/AdminPlatformFeeSection.tsx`
- `apps/web/src/ui/AdminTrafficChallanSection.tsx`
- `apps/web/src/ui/AdminMiscBusinessExpenseSection.tsx`
- `tests/business-expenses-calculations.test.ts`
- `tests/business-expenses-service.test.ts`
- `tests/business-expense-form-submission.test.ts`
- `tests/full-cost-breakeven-service.test.ts`

### Finding 19 — expense records are source facts, but there is no per-category review/empty confirmation

The business-expense record schema has three non-fuel categories: `platform_fee`, `traffic_challan`, and `miscellaneous`. The Admin forms create individual expense entries. Neither the record schema nor the inspected form definitions include a daily/period/category declaration that the category was reviewed and had no expenses.

The daily expense calculator creates a date row only when it sees a fuel purchase or a recognized paid expense. It does not create rows for dates/categories with no records. Full-Cost Breakeven initializes the overall `business-expenses` completeness item as `complete`; it adds review/incomplete states for particular malformed or withheld records, but does not require evidence that each expense category was reviewed.

- **Classification:** confirmed completeness gap in the inspected source, service, and form paths.
- **Meaning:** no platform-fee record, no paid challan record, or no miscellaneous record is currently interpreted as zero expense/complete by this calculation path, even though the code cannot establish whether the user reviewed the category or simply has not entered the expense.
- **Important boundary:** this does not mean the app should force a separate zero entry for every category/date. The investigation has established the missing evidence distinction; the eventual workflow and granularity remain design decisions.
- **Required distinction for later design:** explicitly reviewed/no expense, not yet reviewed/entry may be missing, and source unavailable/failed must not collapse into the same empty array.

### Finding 20 — category-specific expense treatment

**Platform fees**
- The service requires a vehicle and a settlement/trip reference. The form asks for actual fee amount and reference; there is no automatic fee-percentage estimate in the inspected path.
- Platform fees are added to normal operating expense and full-cost expense. The calculation rejects a fee marked `alreadyNettedFromIncome`; gross fares are treated as authoritative and the fee is a separate cost.
- **Form/help-text mismatch:** the Platform Fees section says to mark fees already deducted from income, but the inspected form has no such field and the service rejects `alreadyNettedFromIncome: true`. This is a UI-contract inconsistency, not a completeness mechanism.

**Traffic challans**
- A challan requires a vehicle, reason or reference, and explicit `paid`/`unpaid` status.
- Unpaid challans remain source obligations but are omitted from daily recognized expense totals. Paid challans are included in full-cost expense and excluded from normal operating expense, matching the stated cost taxonomy.
- **Date ambiguity:** the form labels the date “Issue date”, while the calculation comment says the business date must be the actual payment date before the challan enters the daily expense projection. The record has one `businessDate` field. The intended distinction between issue date and payment/recognition date is not represented clearly in the form contract.
- **Classification:** paid/unpaid recognition behaviour is confirmed; date semantics require a product decision before implementation.

**Miscellaneous expenses**
- A category is required; vehicle and driver attribution are optional.
- Miscellaneous entries are included in normal operating and full-cost expense.
- Toll/parking entries require explicit standalone vs already-in-trip-closeout treatment. Linked duplicates are checked against the submitted trip financial source; invalid links and legacy toll/parking entries without treatment are withheld and mark Business Expenses `review-required`.
- This is a useful safeguard, but it does not prove that other miscellaneous categories have been reviewed when no record exists.

### Finding 21 — reversals and corrections do not supply category completeness

Expense entries support charge/reversal relationships, and historical correction projections are applied before read models are calculated. Invalid correction projections fail the relevant read. Reversals are validated against the original source and duplicate reversals are rejected.

- **Classification:** confirmed source integrity safeguards.
- **Meaning:** these protect records that exist; they do not establish that all applicable expense entries have been entered.
- **No change proposed here:** do not weaken reversal, duplicate, correction, attribution, or trip-closeout safeguards to make calculations more tolerant of missing inputs.

### Finding 22 — expense category conclusions

| Category | Current no-record behaviour | Current accounting treatment | Completeness conclusion |
|---|---|---|---|
| Platform fee | No record contributes zero; no explicit review marker | Actual fee contributes to normal and full cost | Cannot distinguish confirmed none from not entered |
| Traffic challan | No record contributes zero; unpaid record is retained but not recognized in daily costs | Paid challan contributes to full cost only | Cannot distinguish no challan from missing entry; issue/payment date semantics unclear |
| Miscellaneous | No record contributes zero; legacy toll/parking without treatment is review-required | Valid standalone expense contributes to normal and full cost; linked trip duplicate is suppressed | Some invalid/legacy records are caught, but no category review confirmation exists |

## Evidence baseline 5 — source failure isolation

**Additional files directly inspected:**
- `packages/application/src/full-cost-breakeven-service.ts`
- `packages/application/src/business-expenses-service.ts`
- `packages/application/src/business-start-date-cost-allocation-service.ts`
- `packages/application/src/compliance-analysis-service.ts`
- `packages/application/src/performance-calculation-service.ts`
- `packages/application/src/performance-operating-cost-adapter.ts`
- `packages/application/src/performance-fixed-cost-allocation-adapter.ts`
- `packages/application/src/performance-trip-revenue-adapter.ts`
- `tests/full-cost-breakeven-service.test.ts`
- `tests/performance-calculation-service.test.ts`
- `tests/performance-operating-cost-adapter.test.ts`
- `tests/performance-fixed-cost-allocation-adapter.test.ts`
- `tests/performance-trip-revenue-adapter.test.ts`

### Finding 23 — Full-Cost Breakeven is currently an all-or-nothing source projection

The Full-Cost service reads vehicles, expense entries, daily expense outputs, fuel purchases, fuel rate history, the canonical fixed-cost allocation report, submitted trip financials, and the shared authoritative record repository in one `Promise.all`. It then performs additional dependent reads for historical backfills, correction references, Maintenance vehicle records, and operating context.

- **Classification:** confirmed orchestration-level failure coupling.
- **Current effect:** rejection from any participating read rejects the Full-Cost source projection. The Full-Cost screen receives an error instead of a partial projection; Performance's operating-cost adapter also calls this projection, so the same failure can block Performance.
- **Genuinely dependent calculations:** the full-cost total cannot claim completeness if one of its required categories failed to load. However, a failed Maintenance read need not prevent independently sourced EMI/Compliance or platform-fee amounts from being calculated and clearly labelled partial; likewise a failed fuel-rate read need not erase dated EMI/Compliance amounts.
- **Not yet established:** exact safe partial-result boundaries and whether the current read-model interfaces can expose category-level errors without losing snapshot consistency.

### Finding 24 — source failures are also coupled below Full-Cost

- `BusinessExpensesService.listDailyExpenseOutputs()` and `listFuelReadModels()` read fuel purchases and expense entries with `Promise.all`; either read failure rejects that combined read model.
- `BusinessExpensesService.listExpenseEntries()` reads the shared record list and then operating vehicle/driver context. It tolerates a small set of known missing Work-driver assignment errors for business-wide entries, but propagates other context failures.
- `BusinessStartDateCostAllocationService.getReport()` reads Business Settings, Compliance allocation overview, and Loans with `Promise.all`. A failure in one blocks the canonical allocation report, including the other fixed-cost category.
- `ComplianceAnalysisService.buildAllocationOverview()` reads Compliance records and review events together; a failure in either blocks the overview. Historical correction projection failures also reject the Compliance projection.
- Per-loan schedule-history and payment reads are combined; a failure for one loan currently rejects the full allocation report.
- **Classification:** confirmed lower-level failure coupling in these inspected paths.

### Finding 25 — Performance calculation is currently all-or-nothing across its source ports

After Business Start Date is read and source snapshots are prepared, Performance reads monthly Driver Target, revenue, operating costs, EMI allocations, Compliance allocations, manual pre-business costs, and completeness in one `Promise.all`. Snapshot preparation and identity reads are also grouped with `Promise.all`. Any rejection aborts the whole Performance calculation.

- **Classification:** confirmed orchestration-level failure coupling.
- **Current effect:** a failure in revenue, target, EMI, Compliance, or any operating-cost/completeness read prevents all Performance results from being returned.
- **Genuine hard blockers in the current contract:** Business Start Date and monthly Driver Target are required to construct the current Performance period and target. The service currently throws if either is missing. This does not establish that every other source failure must erase every independently supported figure.
- **Snapshot safeguard:** shared snapshot identity, source revision, and repository-fence checks intentionally reject mixed or concurrently changing source sets. Any future isolation must preserve coherent per-result snapshots and must not publish a result assembled from incompatible revisions.

### Finding 26 — what can safely continue is identifiable, but not implemented as isolated results

| Failed source/read | Current affected result(s) | Independently supportable data that should be considered for later partial output |
|---|---|---|
| Fuel purchases or fuel-rate history | Full-Cost projection; Performance operating-cost adapter | Dated fixed costs, platform fees, challans and miscellaneous expenses, provided their own reads succeed |
| Maintenance vehicle records/rate history | Full-Cost projection; Performance operating-cost adapter | Fuel cost when its rate/distance are verified; fixed costs and dated expenses |
| Expense entries/daily expense projection | Full-Cost projection; Performance operating-cost adapter | Fuel consumption cost, Maintenance accruals, EMI/Compliance and revenue |
| Compliance records/review events/corrections | Canonical allocation report; Full-Cost and Performance | EMI allocation and operating costs/revenue, if read through independent consistent snapshots |
| Loan/schedule/payment read | Canonical allocation report; Full-Cost and Performance | Compliance allocation and operating costs/revenue |
| Work shared-record repository | Full-Cost distance provenance; Full-Cost and Performance operating costs | Dated fixed costs, revenue and entered expenses, with distance-dependent components unavailable |
| Trip financials/backfills | Full-Cost active-day classification and Performance revenue; possibly toll/parking matching | Non-trip expense records, fuel/Maintenance if their own source evidence is valid |
| Revenue adapter | Performance | Independently sourced costs and configured target |
| EMI allocation adapter | Performance | Revenue, operating costs, Compliance and manual recovery |
| Driver Target | Entire current Performance calculation | Full-Cost and non-Performance calculations are not dependent on this target |
| Business Start Date | Current Full-Cost and Performance paths via canonical allocation/time basis | Expense/fuel source records can still be recorded; a calculation without the canonical date is not currently supported |

- **Important qualification:** this table describes logical independence, not a claim that the current service can return these partial results. Current orchestration generally rejects the combined result.
- **Tests inspected:** the existing tests cover source revision mismatch, concurrent repository mutation, snapshot preparation/release, source validation, and completeness propagation. No test execution was performed, and the inspected test set does not demonstrate a general “one source read rejects while unrelated outputs still return” contract.

## Evidence baseline 6 — remaining Performance and fixed-cost dependencies

### Finding 27 — EMI: no loan records are currently treated as a complete empty allocation

The canonical allocation report iterates the loans returned by `FinanceLoanService.list()`. With no loan records, it creates no EMI allocation sources. The fixed-cost Performance adapter filters allocated EMI sources and its completeness check reports `complete` when it finds no overlap, missing period, incomplete daily rows, or historical-without-eligible-days issue.

- **Classification:** confirmed current empty-source behaviour in the inspected allocation and adapter paths.
- **Meaning:** the code cannot tell whether the business has no loan, or whether the required loan details have not yet been entered. There is no explicit “no active loan / no EMI applicable” confirmation in the inspected allocation completeness contract.
- **Safeguard already present:** once a loan exists, canonical EMI schedule rows, schedule versions, settlement cutoffs, and allocation provenance are consumed; the Performance adapter does not rebuild them.

### Finding 28 — Compliance: no records and coverage gaps are not promoted into Performance incompleteness

Compliance analysis computes coverage gaps and overlaps for groups formed from existing Compliance records. The allocation service uses the records and unresolved overlaps to create or withhold cost allocations; the inspected `getReport()` path does not convert `overview.gaps` into a completeness issue. If there are no Compliance records, there are no groups from which to derive a coverage gap. The fixed-cost adapter reports complete for an empty source set unless one of its existing allocation integrity checks fails.

- **Classification:** confirmed behaviour in the inspected path; whether every business requires a particular Compliance record is not encoded here.
- **Meaning:** no Compliance record can mean either “none applicable” or “not entered”; the current calculation cannot distinguish these states. Existing record coverage gaps are calculated for the Admin overview but are not reflected in the inspected Performance completeness adapter.
- **Open product/accounting decision:** define which compliance types are expected for the operating vehicle and whether a missing/expired coverage interval should block, warn, or be represented as a separate non-cost compliance issue. Do not invent an expected compliance catalogue from the current empty records.

### Finding 29 — Revenue: empty submitted-trip source can be reported complete without an explicit no-trip close

The Performance revenue adapter derives revenue from submitted Work trip financial records and submitted historical backfills. It reports `complete` when it finds no unresolved submitted financial records or invalid backfills. With no submitted records and no invalid backfills, the adapter returns complete; there is no explicit daily “no completed trip / no revenue” confirmation in the inspected interface.

- **Classification:** confirmed empty-source behaviour; whether a separate no-trip confirmation is needed depends on the Work trip lifecycle and closeout contract, which must be checked before choosing a fix.
- **Meaning:** no revenue rows may mean no trips occurred, or that expected trip financial closeouts have not been submitted. The adapter's current completeness check catches malformed/unattributed submitted records, but an empty set alone cannot prove there was no revenue to record.
- **Safeguard already present:** submitted records without valid immutable trip context or amount are excluded from verified revenue and marked incomplete; historical backfills retain distinct Admin-declared provenance.

### Finding 30 — Driver Target and Business Start Date are different from missing transaction sources

- A missing monthly Driver Target settings record throws `performance_driver_target_not_configured`; a configured target of zero is valid.
- Missing Business Start Date throws `business_start_date_not_configured` in both the Performance settings adapter and canonical allocation report.
- These are explicit configuration prerequisites, not empty transaction collections. Current Performance does not return a partial result without them.
- The investigation does not recommend silently defaulting either value.

### Finding 31 — fixed-cost safeguards must remain hard gates for affected allocations

The canonical allocation report withholds unresolved Compliance overlaps, flags missing source periods and incomplete daily allocation rows in the Performance fixed-cost adapter, and preserves schedule-version provenance for EMI. Historical sources with no eligible post-start allocation days are review-required in Performance completeness.

- **Classification:** confirmed safeguards.
- **Requirement for later design:** source isolation may let EMI continue when Compliance fails (or vice versa), but must not include the failed/withheld category as zero-complete or bypass canonical allocation, overlap review, schedule history, settlement, or provenance rules.

## Evidence baseline 7 — calculation result presentation and completeness cues

**Additional files directly inspected:**
- `apps/web/src/ui/FullCostBreakevenPanel.tsx`
- `packages/features/performance/presentation/PerformanceScreen.tsx`
- `packages/features/performance/presentation/performance-screen-model.ts`
- `packages/domain/src/full-cost-breakeven.ts`
- `packages/domain/src/performance-calculation-v1.ts`
- `packages/application/src/performance-operating-cost-adapter.ts`
- `packages/application/src/performance-fixed-cost-allocation-adapter.ts`

### Finding 32 — Full-Cost exposes completeness text but still presents partial totals as ordinary totals

The Full-Cost domain sets each daily row's `complete` flag based on whether every supplied completeness item is `complete`; distance summary completeness is separately derived. The Full-Cost panel displays the total cost and category totals even when provenance contains `incomplete`, `unavailable`, or `review-required` entries. It prints the source status lines, but does not label the headline total as provisional/partial or gate the ordinary total presentation. It also does not show the daily `complete` flag in its daily detail list.

- **Classification:** confirmed presentation risk.
- **Meaning:** a user can see a prominent rupee total while the component list below says some sources are unavailable or need review. The status is technically present, but the headline is not clearly qualified.
- **Recommendation for later design:** give each result an explicit completeness state and visible provisional/unavailable label adjacent to the total; show which components were omitted/withheld and why. Keep supported component amounts visible, but never style a partial total as the verified complete total.

### Finding 33 — Performance has a useful provisional banner, but its correctness depends on source completeness

Performance filters provenance completeness entries. If any are not complete, it displays “Provisional · … source checks need review”; otherwise it displays “Completeness checks passed”. Daily rows also show Complete/Review based on the domain's date-scoped completeness. If a source read throws, the screen shows a calculation error rather than a result.

- **Classification:** confirmed presentation safeguards, with an upstream empty-source weakness.
- **Meaning:** when adapters correctly report incompleteness, the user gets a clear global provisional banner and daily review status. But the empty EMI, Compliance, expense and revenue cases identified above can currently be marked complete, so the banner may say “Completeness checks passed” despite expected records not having been entered.
- **Additional risk:** period/lifetime KPI totals remain displayed as ordinary figures under a provisional banner; the banner is useful but is not repeated next to every KPI. Whether that is acceptable is a product presentation decision for the later plan.
- **Distance:** Performance has a separate distance projection error message; its absence does not necessarily invalidate independently calculated monetary outputs, but the screen currently derives some distance/fuel-per-km display values with zero fallbacks. Verify those display states during implementation planning.

### Finding 34 — an unavailable result and a partial numeric result need separate presentation states

The current service APIs primarily either return a result with a completeness list or throw and return no result. They do not yet provide a uniform component-level result model that distinguishes:
- verified amount (including a verified zero);
- partial amount with one or more missing/failed source categories;
- unavailable amount because its essential input is not established;
- review-required amount withheld due to a reconciliation/provenance issue.

- **Classification:** confirmed contract-level gap across the inspected calculation/result surfaces.
- **Recommendation for later design:** standardize per-component status and reason alongside amounts, while preserving calculation provenance and the distinction between a legitimate zero and unknown. A failed read must not be converted into an empty collection or zero.

## Updated investigation ledger — baselines 4–7

| ID | Area | Status | Outcome |
|---|---|---|---|
| INV-01 | Calculation service/domain dependency baseline | Partially inspected | Key service/domain paths inspected; full caller/UI failure audit now substantially expanded in baselines 5 and 7 |
| INV-02 | Work starting odometer and first daily-distance lifecycle | Source and test paths inspected | First v2 shift requires explicit baseline; distance requires confirmed end/rotation and fully allocated reconciled daily projection |
| INV-03 | Fuel full-tank interval and first effective rate | Core calculation, UI, contract and unit tests inspected | First full refill is baseline; second valid full refill closes first interval; rate starts next Asia/Kolkata business date |
| INV-04 | Expense-category completeness and explicit empty confirmation | Source, forms, service and tests inspected | No per-category reviewed/confirmed-empty state; paid challans only enter daily expense; issue/payment date mismatch identified |
| INV-05 | Cross-calculation source failure isolation | Main orchestration paths inspected | Full-Cost and Performance use all-or-nothing Promise.all orchestration; logical independent outputs identified but not implemented |
| INV-06 | Remaining fixed-cost, revenue, target and other calculation dependencies | Main adapters and tests inspected | Missing EMI/Compliance/revenue records can be treated as complete empty sources; missing target and Business Start Date are hard errors |
| INV-07 | Calculation presentation and completeness cues | Full-Cost and Performance presentation paths inspected | Performance has a provisional banner; Full-Cost displays unqualified totals alongside status text; empty-source false-complete risks remain |

## Investigation execution notes

- These baselines are source inspections and test-file reviews. No tests were executed as part of this investigation update.
- No application source, calculation, schema, persistence, or UI code was changed.
- No implementation phases have been selected. The remaining work is to close any targeted call-graph questions, reconcile the explicit business-rule decisions (especially challan date and what constitutes an expected EMI/Compliance/revenue/expense source), and then prepare the phased plan for review.


## Investigation closure

The four investigation areas requested for this ledger have now been inspected and recorded in baselines 4–7. This closes the investigation pass; it does **not** mean the identified gaps are fixed or that every product decision is settled.

The following decisions must be made explicitly during the phased-plan review rather than guessed during implementation:
1. What is the confirmation scope for “no expense” (per category, date, reporting period, or another review boundary)?
2. Should an unpaid traffic challan affect full-cost reporting on its issue date, payment date, or be shown separately as an outstanding obligation until payment? The current form label and calculation comment disagree.
3. Which EMI and Compliance source types are expected for the configured vehicle, and how does the user explicitly confirm that none apply?
4. What Work/trip lifecycle evidence is sufficient to confirm a zero-revenue day rather than an unsubmitted trip closeout?
5. Which component results may be returned independently after a source read fails, and what snapshot/provenance boundary is required for each partial result?
6. How should the Full-Cost and Performance screens label verified zero, partial, unavailable, and review-required figures?

After these decisions are reviewed, prepare the phased execution plan with dependency order, data/migration safety, tests, acceptance criteria, and rollout strategy. Until that plan is reviewed and approved, do not change application code.


## Evidence baseline 8 — dependency-based failure isolation and clarified business rules

**User decisions recorded on 2026-12-05 (scope clarification):**
- Empty platform-fee, traffic-challan, miscellaneous-expense, EMI, Compliance, or revenue collections are acceptable as zero. Do not add “reviewed no expense / no loan / no compliance / no revenue” confirmation workflows solely to distinguish empty from populated sources.
- A traffic challan is recognized on its **payment date**. An unpaid challan is not yet a paid cost; when paid, use the payment date for expense recognition.
- A shift that starts and ends without a trip is a non-working day.
- A driver who proceeds to pickup and then cancels, even with zero cancellation fee, has worked and the day is a working zero-revenue day.
- Whether another calculation can continue after a source failure must be determined by its actual dependencies.
- The Full-Cost headline may remain visible with drill-down detail; the desired drill-down layers are a future presentation step. Do not make headline re-labelling a prerequisite for this dependency-isolation work.

### Finding 35 — dependency graph for Full-Cost Breakeven

The current Full-Cost source projection combines multiple reads before building the output. The dependency map below separates the *logical calculation dependency* from the current implementation's unnecessarily broad orchestration dependency.

| Result/component | Data it actually depends on | If this source fails, what should remain calculable |
|---|---|---|
| Platform fees, paid challans, miscellaneous costs | Business expense entries and their daily projection/correction/reversal data; vehicle/driver attribution rules where present | These three entered-expense categories are affected. Fuel, Maintenance, EMI, Compliance and other independently loaded categories should remain available. |
| Fuel cost | Confirmed allocated Work business km for the operational date; effective fuel cost/km rate; fuel purchase/correction provenance used to establish that rate | Fuel cost and fuel-per-km outputs are unavailable/incomplete. Entered expenses, EMI, Compliance and Maintenance should remain calculable if their own inputs are sound. |
| Maintenance cost | Confirmed allocated Work business km; immutable daily Maintenance accrual; effective Maintenance rate and source/revision reconciliation | Maintenance cost is unavailable/incomplete. Fuel, entered expenses, EMI and Compliance should remain calculable if their own inputs are sound. |
| EMI | Business Start Date; loan records; prepayment schedule history; payment/settlement records; canonical EMI daily allocation | EMI component is unavailable/incomplete. Compliance and operating expenses should remain calculable. |
| Compliance | Business Start Date; Compliance records, review/overlap state and correction history; canonical Compliance daily allocation | Compliance component is unavailable/incomplete. EMI and operating expenses should remain calculable. |
| Active-driving-day count / active-day classification | Work online-shift and trip/closeout context for the same operational date and shift | Active-day count/averages are unavailable or incomplete. This must not erase independently calculated monetary costs. |
| Trip-linked toll/parking duplicate validation | Submitted trip financial closeout plus the linked expense/reversal record | The affected linked toll/parking entry must remain withheld/review-required if its duplicate status cannot be proven. Unrelated expense categories and other calculations should continue. |
| Business distance totals | Authoritative Work daily-distance record with all contributions allocated and reconciled | Distance and distance-dependent Fuel/Maintenance are unavailable/incomplete. Date-based entered expenses and fixed costs remain calculable. |
| Total Full-Cost amount | Sum of the independently available components above | A complete total requires all applicable component reads for that total. If a component source fails, the service may still return the sum of available components only if it explicitly identifies the omitted component and marks the aggregate incomplete; it must not silently treat the failed component as zero. |

**Current implementation coupling confirmed:** `FullCostBreakevenService.getSourceProjection()` uses one initial `Promise.all` for vehicle list, expense entries, daily expense outputs, fuel purchases, fuel rates, canonical fixed-cost allocation report, submitted trip financials, and the shared Work record repository. It then performs dependent reads for historical backfills, expense/fuel correction references, and Maintenance records. Any rejection currently rejects the whole source projection. The coupling is broader than the table's logical dependencies.

**Additional genuine shared prerequisites:** the current Full-Cost service requires exactly one eligible operating vehicle and obtains Business Start Date through the canonical fixed-cost allocation report. Those are current service-wide gates. The vehicle identity is materially required for vehicle-scoped Work distance, fuel and Maintenance. Business Start Date is materially required for canonical EMI/Compliance allocation. Later isolation should decide whether the screen can still show date-based entered expenses when fixed-cost allocation cannot be built; it must not fabricate EMI/Compliance allocations without the date.

### Finding 36 — dependency graph for Performance

| Performance result | Actual dependencies | Source failure effect that should be isolated |
|---|---|---|
| Revenue | Submitted completed-ride financials, submitted cancellation-fee closeouts, historical trip backfills/corrections | Revenue is unavailable/incomplete. Cost categories and target configuration remain independently calculable. |
| Operating costs: platform fee, challan, miscellaneous | Business expense entries/daily projection and correction/reversal validation | Affected entered-expense categories unavailable/incomplete; revenue, fixed costs and target remain calculable. |
| Operating costs: Fuel | Same Fuel + confirmed Work-distance dependencies as Full-Cost | Fuel component unavailable/incomplete; other costs/revenue/target remain calculable. |
| Operating costs: Maintenance | Same Work distance + Maintenance accrual/rate dependencies as Full-Cost | Maintenance component unavailable/incomplete; other costs/revenue/target remain calculable. |
| EMI | Loan/schedule/payment inputs and canonical Business Start Date allocation | EMI component unavailable/incomplete; Compliance, operating costs and revenue remain calculable. |
| Compliance | Compliance records/review/correction inputs and canonical Business Start Date allocation | Compliance component unavailable/incomplete; EMI, operating costs and revenue remain calculable. |
| Pre-business manual recovery | Manual pre-business cost entries and their provenance | Recovery component unavailable/incomplete; current-period source costs/revenue remain calculable. |
| Driver Target | Monthly Driver Target settings | Revenue, costs and net profit do not mathematically depend on target. Target amount, target achievement and target-position outputs do. Current service nevertheless rejects the entire Performance result when target read fails. |
| Business Start Date | Business settings; date boundary for Performance lifetime, target proration, fixed-cost allocations and pre-business recovery | Current Performance contract treats it as a hard prerequisite. Do not invent a date. A future design may separately expose explicitly date-bounded raw revenue/operating-cost figures, but those must not be labelled as the current canonical Performance/lifetime result. |
| Completeness/provenance read | Source status and calculation provenance | A failure here should not erase independently calculated amounts if source snapshots are still coherent; affected result status must say completeness could not be verified. |
| Snapshot identity/revision fence | Shared source snapshot identity, per-source snapshot identity, before/after source revisions and authoritative repository fence | This is an integrity dependency, not an optional data category. If consistency cannot be established, do not publish a mixed-snapshot calculation as valid. |

**Current implementation coupling confirmed:** `PerformanceCalculationService.calculate()` groups Driver Target, revenue, operating costs, EMI, Compliance, manual pre-business costs and completeness in one `Promise.all`. It also prepares snapshots and checks shared/source identities. Any read rejection currently aborts the whole result. The operating-cost adapter delegates to the coupled Full-Cost source projection. The EMI and Compliance adapters both call the same canonical allocation report; that report itself reads Business Settings, Compliance overview and Loans in one `Promise.all`, and later reads loan schedule histories and payment lists. Thus EMI and Compliance are logically separable, but not currently independently loadable at the report boundary.

### Finding 37 — zero-revenue day versus non-working day

The user's business rule is now explicit:
- **Non-working day:** the driver starts an Online shift and ends it without creating/attempting a trip. It is not counted as an active driving day.
- **Working zero-revenue day:** the driver creates/proceeds with a pickup/approach and then cancels, and the cancellation fee is zero. It is counted as an active driving day, with zero revenue.

The inspected Full-Cost distance projection and Performance screen currently define an active driving day using an authoritative Online shift plus a submitted completed-ride or cancellation-fee financial closeout tied to that exact shift and operational date. The Performance screen explanatory text currently says “Online shift plus at least one recorded ride.” The revenue adapter accepts a submitted cancellation-fee record with fee amount zero and emits a verified zero-revenue row. The distance projection treats a submitted cancellation-fee closeout as evidence of an active driving day.

- **Fit to rule:** the existing data model can represent the working-zero-revenue case if cancellation of the pickup creates a cancellation-fee obligation and the driver submits the zero fee closeout. A shift with no trip has no such closeout and remains non-working.
- **Open verification:** inspect and test the complete event-to-obligation-to-submission lifecycle on Android/Room and browser to prove that every pickup cancellation, including a zero-fee cancellation, produces the submitted closeout needed by both Performance and Full-Cost. The current inspected service code confirms zero is a valid submitted fee value and that submitted cancellation-fee records are read; this baseline does not claim the end-to-end lifecycle test has been run.
- **Do not infer working time from shift start alone.** Preserve the user's distinction between an online shift with no trip and an attempted pickup that was cancelled.

### Finding 38 — isolation boundary: what must still fail closed

The implementation should isolate *data-source failures*, not relax accounting integrity:
1. A missing/failed category read may mark that category unavailable while unrelated category amounts continue from their own valid source snapshots.
2. If a failed source is required to validate a particular linked record (for example, a trip-linked toll/parking expense), withhold that record rather than guessing whether it is a duplicate.
3. A Work-distance failure withholds distance-dependent Fuel and Maintenance, not date-based expense or fixed-cost categories.
4. A Loan read failure must not turn EMI into a verified zero if loans could not be read; it should mark EMI unavailable while Compliance remains calculable.
5. A Compliance read failure must not turn Compliance into a verified zero if records could not be read; EMI remains calculable.
6. Snapshot mismatch, concurrent mutation, revision conflict, invalid correction chain, duplicate allocation, invalid schedule provenance, unresolved overlap, or failed reconciliation remain fail-closed for the affected component. If the shared snapshot boundary itself cannot prove consistency for the data used in a result, reject that result rather than publishing mixed revisions.
7. A completeness/status read failure should be visible as “completeness could not be checked”; it should not silently erase independently computed amounts or be converted to a clean/complete status.

### Updated decisions and remaining verification

- **Resolved by user:** empty transaction sources are acceptable as zero; no explicit “none” confirmation workflow for expenses, EMI, Compliance or revenue.
- **Resolved by user:** traffic challan recognition date is payment date.
- **Resolved by user:** shift with no trip is non-working; pickup cancellation with zero fee is working zero-revenue.
- **Resolved by user:** isolate source failures according to actual calculation dependencies; retain a drill-down explanation layer as a later presentation feature rather than blocking current totals on headline styling.
- **Still requires code/test verification:** challan persistence/form currently has one date field labelled “Issue date”; confirm the write path can unambiguously store payment date before changing it. Verify zero-fee pickup cancellation event creates and submits a cancellation-fee closeout in both runtimes.
- **Still requires design review:** exact result contract for partial aggregates, category error/status shape, and snapshot strategy that allows independent category reads without accepting inconsistent revisions.


## Evidence baseline 9 — challan payment date and zero-fee pickup cancellation

**Repository revision inspected:** `main` at `51414c51563fb184ac91b298d1f11d565ce145d8`.

### Finding 9 — challan form stores one date, currently labelled as issue date

Inspected:
- `packages/application/src/admin-form-definitions.ts`
- `apps/web/src/ui/AdminTrafficChallanSection.tsx`
- `apps/web/src/business-expense-form-submission.ts`
- `packages/application/src/business-expenses-service.ts`
- `packages/features/business-expenses/calculations.ts`

Confirmed:
- `TRAFFIC_CHALLAN_FORM_V1` has a single required date field named `businessDate`, labelled **Issue date**.
- The form submission reads that same `values.businessDate` and persists it directly as the expense record's `businessDate`. There is no separate issue-date field or payment-date field in the record.
- Daily expense projection excludes unpaid challans. For a paid challan, it recognizes the amount on the stored `businessDate`. The calculation source comment explicitly says that this date must be the actual payment date before the entry enters the daily projection.
- Therefore the storage shape already supports the user's intended rule without a schema migration: the existing date value must be entered and labelled as **Payment date**, and the service/form contract must make that meaning explicit. The current UI label is misleading and creates the exact ambiguity the user identified.
- Do not add an issue-date dependency to expense recognition. If issue date is ever needed for informational/legal display, it should be a separate optional field and must not drive the cost date.

**Classification:** payment date is an essential accounting input for the challan's recognized daily cost. Issue date is not an input to that calculation. Current field naming/presentation is incorrect, while the persisted single-date field can represent payment date.

### Finding 10 — pickup cancellation creates a pending obligation; zero-fee submission is supported

Inspected:
- `packages/domain/src/driver-workflow.ts`
- `packages/application/src/trip-financial-service.ts`
- `packages/application/src/driver-form-definitions.ts`
- `apps/web/src/ui/use-cancellation-fee-workspace.ts`
- `tests/driver-workflow-v2.test.ts`
- `tests/trip-financial-service.test.ts`
- `android/app/src/main/java/in/samtravels/app/DriverWorkflowStore.kt`
- `android/app/src/main/java/in/samtravels/app/DriverCancellationFeeStore.kt`
- `android/app/src/androidTest/java/in/samtravels/app/DriverCancellationFeeStoreTest.kt`

Confirmed in the browser/application path:
- A `cancel_ride` transition from the pickup/approach state returns Work to the active-shift state and creates a pending `cancellation_fee` obligation with the cancellation event and captured trip context.
- The browser Work v2 test asserts that the obligation exists, is pending, and carries the exact cancellation event and trip context.
- The cancellation-fee form accepts zero paise (non-negative integer validation); the browser workspace explicitly tells the driver ₹0 is allowed.
- `TripFinancialService.submitCancellationFee` commits the submitted obligation and a linked financial continuation together using compare-and-set batch semantics. It preserves event linkage and operation idempotency.
- The service test explicitly submits zero, verifies a submitted zero-fee record, verifies replay idempotency, and verifies the linked continuation.
- The Work v2 flow test submits zero and verifies the shift can then end. A pending cancellation obligation blocks shift end until it is submitted.

Confirmed in Android/Room:
- The Room workflow test exercises `trip_create` followed by `cancel_ride`, then asserts that the cancellation-fee obligation is pending and tied to the cancellation event.
- It verifies shift end is blocked while that obligation remains pending.
- It then saves and submits a zero-fee closeout, verifies the submitted amount is exactly zero, verifies the linked continuation references the cancellation event, and then successfully ends the shift.
- The Android test also verifies pending obligation and zero-valued draft recovery across database reopen, and that fee submission plus continuation creation are one Room transaction.

**Classification:** the zero-fee pickup-cancellation lifecycle is represented and covered in both browser and Android/Room test paths. A zero fee is not equivalent to no cancellation: the submitted zero-valued closeout is the evidence that the pickup cancellation was financially reviewed and is a working zero-revenue event.

**Important boundary:** the cancellation event creates a *pending* obligation, not a submitted closeout automatically. Until the driver submits the fee amount (including explicit zero), downstream revenue/active-day calculations must not treat it as a verified zero-revenue closeout. This is intentional fail-closed behaviour.

**Verification limitation:** source and checked-in test assertions were inspected; tests were not executed in this investigation session. The evidence supports implementation and test coverage, not a fresh green CI claim.

## Phased implementation plan for joint review

The plan below is deliberately sequenced to establish trustworthy component contracts before changing calculation orchestration. It does not authorize implementation; application code remains untouched until the user approves this plan.

### Phase 0 — Freeze dependency and result semantics

1. Turn the provisional dependency table into a versioned calculation contract.
2. Define each component state distinctly: `available`, `incomplete`, `unavailable`, `needs_attention`, and `not_applicable` (or an equivalent minimal vocabulary). An empty collection is a valid zero only for source categories the user has explicitly accepted as empty-is-zero.
3. Define partial aggregate semantics: return independently verified component amounts; list unavailable/withheld components and reasons; mark the aggregate incomplete whenever any required component is absent. Never label a partial sum as a complete total.
4. Keep hard integrity gates: source identity, vehicle/shift/trip attribution, correction chain, immutable revision, schedule/effective-date validity, duplicate prevention, daily distance allocation, and snapshot consistency.
5. Keep Business Start Date as a hard prerequisite for calculations whose time allocation mathematically depends on it (canonical EMI/Compliance and current lifetime Performance/target proration). Do not invent a date. Do not let that prerequisite block date-independent components that can be accurately reported outside the canonical lifetime result.

**Acceptance:** a reviewed dependency matrix and status/result contract, including which figures can still be returned for every source failure scenario.

### Phase 1 — Correct source semantics and closeout evidence

1. Change the challan date label/contract to **Payment date** while retaining the existing persisted `businessDate` field as the payment date. No separate issue-date field is required for cost calculation.
2. Preserve unpaid challans as obligations but exclude them from recognized expense totals; on payment, record the payment date as the recognized cost date. Ensure edits/corrections/reversals retain provenance and do not rewrite historical dates silently.
3. Make zero-fee cancellation closeout explicit in both runtimes: pending obligation remains pending until submitted; zero is accepted; submission plus continuation remains atomic/idempotent.
4. Verify the submitted zero-fee closeout is consumed as a working zero-revenue day by both Performance and Full-Cost active-day/distance classification. A shift with no trip remains non-working.
5. Add or strengthen browser/Room parity tests for the complete lifecycle, including cancellation, zero submission, interruption/reopen, retry/replay, and downstream classification.

**Acceptance:** paid challans land on payment date; unpaid challans are excluded; zero-fee pickup cancellation is working zero-revenue only after submitted closeout; no-trip shift is non-working.

### Phase 2 — Establish independent source-read boundaries

1. Replace broad all-or-nothing reads with source-specific read groups aligned to the dependency matrix.
2. Keep each component's complete dependency bundle together. For example, Fuel must not be returned as verified unless its purchase/correction/rate evidence and confirmed allocated Work distance are coherent; Maintenance must retain accrual/rate/distance reconciliation.
3. Separate EMI and Compliance read paths even if they currently share a canonical allocation report. Reuse the canonical allocation logic and its safeguards; do not duplicate/reimplement allocation formulas to gain isolation.
4. Separate revenue, expense categories, fuel, maintenance, fixed costs, active-day classification, and target calculation where their dependencies are independent.
5. Distinguish source-read failure from a valid empty source. A failed read produces unavailable, never zero.
6. If the system cannot establish one coherent revision/snapshot for a component's source bundle, withhold that component. Do not combine a newer source with an older dependent projection.

**Acceptance:** fault-injection tests prove one category's read failure does not erase unrelated independently verified figures, while a failure in a true dependency withholds the dependent figure.

### Phase 3 — Full-Cost and Performance partial calculation composition

1. Refactor Full-Cost to compose available components rather than aborting on every source failure. Preserve its eligible-vehicle and Business Start Date requirements for components that need them.
2. Refactor Performance to compose revenue, each operating-cost component, EMI, Compliance, pre-business recovery, active-day metrics, and Driver Target according to their actual dependencies.
3. A missing Driver Target should withhold target achievement/position only; it should not mathematically erase revenue, costs, or net profit. Business Start Date remains required for canonical lifetime/target proration unless a separately labelled date-bounded result is designed and approved.
4. Preserve the user's chosen expense semantics: paid challans in Full-Cost but not normal operating cost; platform fees and miscellaneous expenses in their defined categories; zero revenue remains a real zero only when the submitted closeout proves it.
5. Do not silently call an incomplete component zero. Aggregate totals must carry their incomplete status and identify omitted components.
6. Keep the Full-Cost headline presentation stable for this pass; make the returned component/provenance data available for the later drill-down UI rather than expanding this phase into a screen redesign.

**Acceptance:** component-level source failures produce accurate partial results and explicit completeness; no unsupported total is presented as complete; no unrelated component is blocked.

### Phase 4 — Provenance, drill-down and regression hardening

1. Expose component-level inputs, source IDs/revisions, effective dates, allocation periods, and withholding reasons in the calculation result contract.
2. Add the later drill-down presentation so the user can see how each figure was built. Do not make the headline styling a prerequisite for calculation correctness.
3. Test corrections, reversals, effective-rate changes, historical schedule/prepayment changes, payment-date challans, toll/parking duplicate handling, missing/failed reads, empty sources, and mixed-revision races.
4. Run domain/service tests, browser IndexedDB integration tests, Android Room instrumentation tests, backup/restore tests, and cross-surface parity tests. Confirm CI green before merge.
5. Keep the PRs small and sequenced: source semantics/closeout contract first, independent source reads second, Full-Cost composition third, Performance composition fourth, then drill-down UI as a separate pass if needed.

**Acceptance:** same authoritative records produce equivalent browser and Android results; all correction/retry/recovery paths preserve provenance; CI is green; no UI redesign or unrelated Admin changes are included.

## Dependency necessity — explicit decision rule

A dependency is **absolutely necessary** only when removing it would prevent the calculation from establishing the correct amount, date, attribution, eligibility, or coherent source revision. A dependency is **not absolutely necessary** merely because the current implementation reads it in the same method or `Promise.all`.

Examples:
- Business Start Date is necessary for date allocation of EMI/Compliance and the canonical lifetime Performance result; it is not necessary to add two unrelated, correctly dated expense entries.
- Confirmed business kilometres and the effective rate are both necessary for verified Fuel cost/km; they are not necessary for platform-fee or challan totals.
- Confirmed business kilometres and the matching immutable accrual/rate are necessary for verified Maintenance accrual; they are not necessary for EMI or revenue.
- Submitted trip financial closeout is necessary to prove a pickup cancellation is a working zero-revenue day; an online shift alone is insufficient.
- Payment date is necessary for a paid challan's daily cost placement; issue date is not.
- A coherent snapshot/revision boundary is necessary wherever records and projections must reconcile. This is not an optional convenience dependency and must not be weakened to gain availability.

## Investigation outcome and implementation gate

- The two targeted checks are complete at source/test-inspection level.
- The challan field can retain its existing storage shape; its label and documented meaning must change to payment date.
- Zero-fee pickup cancellation is supported through pending obligation → explicit zero submission → atomic continuation, with browser and Room test coverage.
- No application code was changed and no tests were executed during this investigation.
- **Historical gate superseded:** the user subsequently approved the revised phased plan and explicitly authorized implementation. The current binding gate is the approved contract and companion implementation guardrails.

## User-approved architecture and first-use decisions

The following decisions were reviewed and explicitly approved by the user after the evidence baselines above. They are now design requirements for the implementation plan, not merely recommendations.

### A. Dependency-aware calculation pipeline

1. Each independently meaningful calculation component declares its required source records, upstream calculation dependencies, period/effective-date rules, integrity checks, and snapshot/revision requirements.
2. A component validates its own complete dependency bundle, calculates only when those inputs are sufficient, and returns a structured result containing its amount (when established), status, period, provenance/source revisions, and any calculation-specific reason it is incomplete or unavailable.
3. Downstream calculations consume component results through an explicit dependency graph. A changed source invalidates/recalculates only the components that depend on it and their downstream consumers. It must not force unrelated revenue, expense, or fixed-cost calculations to be repeated or withheld.
4. Source reads may be isolated only where the dependency graph proves independence. Every component's own related evidence must still be read and validated as a coherent bundle. Snapshot/revision consistency, attribution, correction chains, duplicate prevention, effective-date rules, and reconciliation remain fail-closed safeguards.
5. Partial amounts may be returned for independently verified components. Any subtotal or aggregate that omits a required component must be visibly marked incomplete and must identify the omitted component. A partial subtotal must never be described as complete profit, loss, breakeven, or target.

### B. Calculation-specific diagnostics only — explicit scope boundary

The user does **not** want a general missing-data tracker, expense-entry monitor, event monitor, or data-entry error reporting system.

The app's detection and explanation scope is limited to evidence and dependencies that affect a calculation already being performed or presented:
- A required source read fails.
- A required calculation input, effective rate, allocation, or source record is unavailable.
- A calculation's correction/reconciliation chain or attribution is invalid.
- The component cannot establish a coherent source revision/snapshot.
- A dependent result is consequently incomplete or unavailable.

The app is not expected to detect expenses or events that were never entered and for which it has no independent evidence. Do not create new driver entry obligations, generic alerts, or workflows to confirm empty categories.

When a calculation shown to the driver is incomplete/unavailable, explain only that calculation's consequence in plain language. Admin-facing diagnostics may show the technical dependency and affected outputs. Do not flood the driver with unrelated historical calculation issues. A calculation failure must not block normal Work or trip operation unless an existing operational integrity rule independently requires it.

### C. First-use and progressive calculation readiness

The app must be useful from the first operational day without pretending that all lifetime costs are already known.

1. Valid empty transaction collections for the user-approved categories remain valid zero (including revenue, platform fees, paid challans, miscellaneous expenses, EMI and Compliance where no applicable records exist). A failed read is never an empty collection.
2. Independently supportable revenue and entered expense components can be calculated as soon as their own records and date rules permit.
3. Fuel purchase records remain valid expense evidence. A verified fuel cost-per-kilometre/consumption result is not available until the qualifying full-tank interval and its required distance/purchase evidence are established.
4. Maintenance rate configuration alone does not create an accrual. Daily Maintenance accrual begins only from confirmed, fully allocated business kilometres and the rate effective on that operational date.
5. EMI and Compliance can be calculated from their own applicable records and Business Start Date allocation rules. If there is no applicable loan or Compliance record, the user-approved empty-source rule applies; if a required setting/source cannot be read or validated, the affected component is not a verified zero.
6. Operating breakeven may be calculated from its verified required operating-cost components. Full-Cost breakeven requires all of its defined cost components. Neither may silently omit an unavailable required component.
7. Profit/loss requires revenue and the required costs for the same reporting period and coherent source snapshot. Verified revenue and verified cost components may still be shown separately; any difference computed while a required component is missing is provisional/incomplete, not actual profit/loss.
8. Driver Target is a fixed Admin-set rupee uplift above breakeven, not a percentage and not an expense. Revenue does not depend on the target. Target achievement requires verified revenue, a complete applicable breakeven/target threshold, the target setting, and a valid working-day/period basis. Missing target data must not block revenue, cost, breakeven, or profit/loss.
9. First-use states should distinguish at least: `available` (including a verified zero), `building` (evidence is legitimately accumulating, such as the first full-tank interval), `incomplete` (some inputs exist but a required dependency is unavailable/invalid), and `unavailable` (the calculation cannot currently be established). `not_applicable` may be used where a component genuinely does not apply. Do not use a generic error state for normal startup accumulation.
10. A first-use provisional difference may be displayed only with explicit incomplete/provisional status. Do not publish a complete Full-Cost breakeven, complete profit/loss, or Driver Target achievement until its required inputs are established. Normal Work and trip operations continue.

### D. Retrospective fuel-cost backfill — approved requirement

The user explicitly requires that business kilometres driven before the fuel rate becomes calculable must not be permanently excluded from fuel costing.

1. When the qualifying full-tank interval becomes complete and its fuel quantity, purchase, odometer, and confirmed business-distance evidence validates, the app must automatically establish the supported fuel consumption/cost rate using the existing fuel calculation contract.
2. The app must then retrospectively calculate fuel cost for all eligible, confirmed business kilometres within the evidence-supported interval, including earlier operational dates when the rate was still in the `building` state.
3. Allocate the backfilled cost to the correct historical operational dates and business-distance records. Recalculate only affected downstream results: Fuel component, relevant operating/Full-Cost breakeven, period profit/loss, and Driver Target/achievement where applicable.
4. The driver must not need to edit old shifts, re-enter odometer readings, or manually trigger a recalculation.
5. The newly established rate must not be indiscriminately applied to dates outside the interval supported by its evidence. Distance before the first valid interval baseline, or distance outside a valid measured interval, remains unverified unless another valid rate interval supports it. Do not fabricate fuel consumption for those dates.
6. Partial refills remain valid fuel expense records, but are excluded from the full-tank mileage/rate measurement as already agreed. The implementation must preserve the existing purchase-versus-consumption accounting contract: a purchase must not be counted once as a purchase expense and again as a second consumption expense. Purchase evidence and consumption allocation must reconcile, with no double counting.
7. Backfill must be deterministic, idempotent, correction-aware, and safe under retries, out-of-order source arrival, app restart, offline/online synchronization, and browser/Room execution. A correction to an input interval must invalidate and recompute only the affected interval and dependent results, preserving prior provenance/history.
8. A backfilled result must retain the rate/evidence interval, contributing fuel purchase IDs and revisions, confirmed daily distance IDs/revisions, operational dates, calculation version, and the reason it was previously `building` and is now available. Historical results must be reproducible.

**Fuel backfill acceptance:** with a valid first-to-second qualifying full-tank interval, every eligible confirmed business kilometre inside that interval receives its correct historical fuel-cost allocation automatically when the interval becomes valid; no eligible kilometre is omitted, no unsupported outside-interval kilometre is costed, no partial refill contaminates the mileage rate, and no fuel cost is double-counted. Browser and Android/Room produce equivalent results after retry/reopen/offline recovery.

## Implementation plan — revised after user review

The original phased plan remains the baseline, with the following refinements and additional acceptance criteria. The user explicitly approved this plan and authorized implementation; the current phase and verification status are tracked in the companion traceability ledger.

### Phase 0 — Freeze the calculation contract and dependency graph

Add to the original Phase 0:
1. Define the component result contract and status vocabulary: `available`, `building`, `incomplete`, `unavailable`, and where needed `not_applicable`.
2. Define component-level source provenance, source revisions, reporting period, effective date, withholding reason, and downstream invalidation rules.
3. Define which aggregates can show a provisional difference and the exact rule preventing it from being represented as complete.
4. Freeze the calculation dependency graph for Revenue, expense categories, Fuel, Maintenance, EMI, Compliance, active-day classification, Operating breakeven, Full-Cost breakeven, Profit/Loss, Driver Target and target achievement.
5. Explicitly exclude general missing-entry/event tracking and generic data-entry alerts.

**Additional acceptance:** each source failure, legitimate empty source, first-use/building state, and invalid-integrity case maps to the exact components withheld and components still calculable.

### Phase 1 — Correct source semantics and closeout evidence

Retain the existing Phase 1 requirements for challan payment date and zero-fee cancellation closeout. Preserve the user's distinction between a valid empty collection and a failed source read. Do not introduce generic missing-entry obligations.

### Phase 2 — Independent source boundaries and historical rate maturation

Add:
1. Keep Fuel purchase evidence, full-tank interval evidence, confirmed Work distance, rate derivation and historical daily allocation within a coherent Fuel dependency bundle.
2. Represent the period before the first valid rate as `building`, not as verified zero fuel cost.
3. On the first valid full-tank interval, trigger deterministic automatic backfill of eligible historical confirmed business kilometres within that interval.
4. Persist or otherwise reproducibly derive the rate interval and daily allocations with provenance and idempotency. The chosen storage strategy must not create a second authoritative source or double-count purchase and consumption views.
5. Reconcile corrections, reversals, out-of-order fuel records, odometer corrections, distance reallocation, retries, and browser/Room offline recovery. Recompute only the affected interval and its downstream consumers.
6. Preserve Maintenance's separate rule: only confirmed daily allocated kilometres accrue Maintenance at the rate effective on that operational date. Do not use Fuel readiness as a Maintenance dependency.

**Additional acceptance:** before the interval is complete, Fuel is `building`; once complete, eligible earlier dates in that measured interval are automatically backfilled; dates outside the evidence-supported interval remain withheld; Maintenance and unrelated expense/revenue calculations are not blocked by Fuel readiness.

### Phase 3 — Full-Cost composition

Retain the original Full-Cost composition requirements, with these additions:
1. First-use results can expose verified component amounts while Fuel is `building` and/or Maintenance is awaiting confirmed kilometres.
2. Operating breakeven and Full-Cost breakeven apply their separately agreed cost definitions and completeness rules. Traffic challans remain included in Full-Cost and excluded from normal operating breakeven.
3. Any backfilled Fuel allocation invalidates and recalculates affected breakeven periods, without rewriting unrelated source records or mixing source revisions.

**Additional acceptance:** no complete breakeven is shown while a required cost component is still building/incomplete; once Fuel backfill completes, the affected historical breakeven periods are recalculated and provenance is inspectable.

Additional source-failure acceptance for Full-Cost composition:
- Settle dated business-expense, trip-financial, Work record/snapshot, Fuel, Maintenance, correction-reference and historical trip-backfill reads independently.
- Preserve vehicle identity and Business Start Date allocation as shared prerequisites; a failure in either must fail closed rather than be replaced with an empty/default result.
- A failed trip-financial read withholds trip-dependent miscellaneous cost and active-working-day classification, but does not erase independently confirmed Work distance or other cost components.
- A failed Work snapshot/read withholds confirmed distance and active-day readiness while independent dated/fixed cost components remain inspectable.
- A failed component must retain its source failure reason and must not render a numeric amount as verified. Rendered Performance Full-Cost readiness must continue to show successful independent components.
- These rules do not authorize Fuel historical backfill; that work remains deferred until the cross-cutting acceptance gaps are closed.

Additional Full-Cost source dependency rules:
- EMI and Compliance allocation reads are independent and must retain separate readiness/failure reasons. Both successful reports must agree on the shared Business Start Date source identity and revision.
- Expense correction-reference failures are component-scoped: platform fee, paid challan, miscellaneous expense, or Fuel. A failed base expense-entry/daily-output read withholds all dated expense categories.
- Confirmed Work distance is required by both Fuel and Maintenance. Their own source readiness remains independent: Fuel rate-history failure does not withhold Maintenance, and Maintenance accrual failure does not withhold Fuel.
- Trip-financial reads are required for active-working-day classification and trip-linked miscellaneous expense projection, not for confirmed Work distance or unrelated dated/fixed costs.
- The coherent repository snapshot, vehicle identity, operating configuration and Business Start Date allocation remain shared fail-closed prerequisites. A failed shared prerequisite must not be converted to an empty/zero source.
- Rendered Full-Cost readiness must show component-specific reasons, preserve numeric values only for independently verified components, and withhold numeric fallbacks for failed components.

### Phase 4 — Performance composition: profit/loss and Driver Target

Retain the original Performance composition requirements, with these additions:
1. Revenue and verified costs remain independently available when the other side is incomplete.
2. A revenue-minus-cost difference with any required source missing is labelled provisional/incomplete and is never represented as actual profit/loss.
3. Driver Target remains a fixed rupee uplift above complete applicable breakeven, not a cost or percentage. Revenue and profit/loss do not depend on the target setting.
4. Target achievement is withheld until revenue, target setting, complete breakeven/threshold and valid working-day/period basis are available.
5. Historical Fuel backfill recalculates affected historical profit/loss and target outputs deterministically.

**Additional acceptance:** a missing Driver Target does not block Revenue, costs, breakeven or profit/loss; incomplete breakeven prevents a complete target threshold/achievement; fuel backfill updates the affected historical outputs without user re-entry.

### Phase 5 — Calculation-specific status and diagnostics

1. Show calculation status to the driver only when a calculation presented to them is `building`, incomplete or unavailable; use plain language and explain the affected calculation, not technical source internals.
2. Provide Admin diagnostics identifying the failed dependency, affected component/downstream outputs, source revisions and reason.
3. Retain calculation-specific provenance/history sufficient to reproduce prior results and explain later backfills/corrections.
4. Do not build a general missing-data tracker, expense-entry monitor, event monitor, or generic data-entry error alert system. Do not flood the driver with unrelated historical calculation issues.
5. Do not block normal Work or trip operation solely because a financial calculation is incomplete.

**Acceptance:** only calculation-dependent status is surfaced; no generic data-entry monitoring or unrelated alerts are introduced; driver-facing wording is actionable and non-technical.

### Phase 6 — Regression, parity and rollout

Add explicit tests for:
- First use with no operating history, valid empty collections, and configured/unconfigured Business Start Date or target settings.
- First odometer baseline, first confirmed business-distance day, and pending/unallocated distance.
- Fuel with zero qualifying full-tank fills, one fill, the second qualifying fill, partial refills between fills, and evidence arriving out of order.
- Automatic historical backfill of all eligible confirmed business kilometres in the measured interval, including earlier dates, with no unsupported dates or double counting.
- Idempotent retry, app restart/reopen, offline-to-online recovery, corrected/reversed fuel purchases, corrected odometer/distance allocation, and historical recalculation provenance.
- Maintenance accrual independent of Fuel readiness.
- Partial versus complete operating breakeven, Full-Cost breakeven, profit/loss, Driver Target and target achievement.
- Source-read fault injection proving independent components survive unrelated failures and true dependencies fail closed.
- Browser IndexedDB, Android Room instrumentation, backup/restore and cross-surface parity.

**Acceptance:** all supported first-use and backfill cases produce deterministic equivalent browser and Android/Room results; corrections/retries preserve provenance; CI is green before merge.

## Updated implementation gate and presentation acceptance

The user has explicitly approved the dependency-aware architecture, calculation-only diagnostics scope, progressive first-use behaviour, retrospective Fuel backfill requirement, revised phased plan, and strengthened end-to-end presentation requirements. Implementation is authorized.

Every calculation change must be verified in each affected existing user-facing screen. Acceptance includes correct amount/sign, period and effective date, component breakdown, completeness state, appropriate explanation, historical recalculation, absence of stale/contradictory values, and browser–Android/Room parity. Backend implementation without affected-screen verification is not complete. This does not authorize unrelated UI redesign.

The binding scope, traceability, phase discipline, testing, PR, and definition-of-done rules are in [CALCULATION_IMPLEMENTATION_GUARDRAILS.md](./CALCULATION_IMPLEMENTATION_GUARDRAILS.md).


## Binding implementation guardrails and user-facing acceptance

The companion [Calculation Implementation Guardrails](./CALCULATION_IMPLEMENTATION_GUARDRAILS.md) is part of this contract. It is mandatory for every implementation PR. The implementation traceability ledger must map each approved requirement to code, tests, affected screen(s), and verification evidence, with separate implemented/tested/UI-verified states.

### Explicit user-facing screen acceptance

The implementation must inspect and verify the actual existing screens, not assume service changes automatically appear:

- **Work:** fuel entry remains available before shift start; financial calculation incompleteness does not block normal work; only relevant calculation status is shown.
- **Fuel entry:** amount paid, price per kg, calculated quantity, full/partial selection, offline-first persistence and draft recovery follow the approved Fuel contract.
- **Admin Traffic Challan:** date is labelled and interpreted as Payment date; paid cost appears in the correct operational period.
- **Maintenance history:** daily accruals reflect confirmed allocated business km and the effective daily rate, independently of Fuel readiness.
- **Full-Cost Breakeven:** component breakdown, completeness, withheld components and historical Fuel backfill are reflected accurately; partial results are never represented as complete.
- **Performance:** revenue, operating costs, Full-Cost costs, breakeven, provisional/complete P&L, Driver Target and target achievement reflect their true dependencies and update after historical backfill.
- **Admin calculation diagnostics:** technical dependency, affected outputs and reasons are available without introducing generic missing-entry/event monitoring.

For every affected screen, verify displayed values, period/date, breakdown, status, explanation, historical updates, and browser/Android parity. If a screen is unaffected, record the reason in the traceability ledger.


## Approved Fuel historical maturation contract (PR #116)

A completed full-to-full Fuel interval is measured consumption evidence, not merely a prospective rate checkpoint. Once the closing full refill is committed, the interval may mature historical confirmed Work business kilometres that fall inside its odometer range.

- The opening full-tank checkpoint is a baseline and its purchase spend is excluded. Partial purchases after it and the closing full refill are included in interval spend.
- For each fully allocated Work shift contribution, intersect its odometer segment with each completed Fuel interval's odometer segment. Attribute the positive intersection to the shift's immutable 04:00 operational date. Do not use elapsed-time proration.
- Validate the linked shift start/end event IDs, timestamps, odometer readings and business-kilometre delta. Missing, contradictory, duplicate, regressing, unallocated or unreconciled evidence is withheld with an explicit incomplete/needs-attention reason.
- Personal kilometres between shifts are never eligible business kilometres. Do not allocate them to Fuel.
- A daily Fuel amount is verified only if every confirmed business kilometre for that operational date is covered exactly once by measured interval evidence or an independently valid prospective rate. Never present a partial daily Fuel allocation as complete.
- Rebuild the derived projection from the corrected Fuel purchase and Work snapshots on every read/retry. Retain source purchase revisions, correction references, Work daily-record revision and shift-event provenance. Do not persist a second authoritative daily Fuel allocation.
- Fuel projection failures affect Fuel readiness only. They must not block Maintenance, which continues to consume the independently confirmed Work daily distance and its own effective Maintenance rate.
- Browser–Room parity, rendered Full-Cost/Performance acceptance and encrypted backup/restore remain release gates. Derived Fuel allocation is recomputed after restore from preserved authoritative source facts.

Implementation status is tracked in [Calculation Implementation Traceability](./CALCULATION_IMPLEMENTATION_TRACEABILITY.md) and [Fuel Historical Maturation Plan](./FUEL_HISTORICAL_MATURATION_IMPLEMENTATION_PLAN.md). The PR remains draft until exact-head CI and all acceptance gates pass.


### Phase 3 implementation decision — Addendum K (2026-12-06)

The product owner explicitly retained the dependency plan's two-output rule. Breakeven Contract v2.1 Addendum K now normatively defines separate Operating Breakeven (excludes traffic challans) and Full-Cost Breakeven (includes paid traffic challans); Driver Target remains based on Full-Cost. This versioned amendment supersedes the older single-output restriction in Section 6 and Addendum B. The outputs must share one source snapshot and provenance, with independent completeness: a challan-source failure withholds Full-Cost but does not block an otherwise complete Operating result. Verified component subtotals remain visible but are never represented as complete totals.

## 2026-12-11 — Current disposition of historical Fuel deferral

The earlier statements in this investigation that Fuel historical maturation/backfill remained deferred are historical and superseded. PR #116, which implemented Fuel historical maturation and automatic backfill, was merged on 2026-12-07. Its exact final head `ecfecff777976fe739cba70587102d7b018bd3e7` passed all six required CI jobs in run #47582143758. Automated Fuel historical maturation/backfill acceptance is complete on that recorded head. Physical phone/OEM acceptance remains a separate deferred gate.

This status correction does not change the other source-dependency findings in this investigation, and it does not imply that the separate C-01/C-02/C-03 shared recovery and Driver Target conformance gaps are closed.

## Current merged-state clarification — 2026-12-09

This addendum supersedes the two stale status statements in the historical plan above that (a) say Fuel historical backfill remains deferred and (b) say PR #116 remains draft until acceptance. The Fuel historical maturation contract later in this same document was implemented and merged in PR #116 at 3f014e616b816356d6fc975d671e2c4c9e4714ec; PR head 9f9a7c368d5b42ab9727aa94054c19b2f6598a3c passed all six required jobs in run #47583590255. The statement in the earlier source-failure section is retained as a historical pre-authorization scope snapshot only. Historical Fuel backfill is now implemented; it is not currently deferred.

The separate two-output Phase 3 work was implemented and merged in PR #117 at e0bee203d85483ceeb1149ced7e4c4b68d9e9e29; all six required jobs passed on PR head dcaccf1869be291da523bd6ba2743deda666c2f0 in run #47600180096. Performance composition/readiness follow-up was implemented and merged in PR #118 at 7cefdfca6c988145bdead2ee8585d3474626fc01; all six required jobs passed on PR head 2f27b19276a44119595bbd7610a3fbeb3769f90c in run #47685812342.

Current calculation conformance is not thereby closed. The canonical whole-product register still records the Driver Target later-month proration mismatch (WPR-0088) and Passbook pacing review (WPR-0090). Current Fuel GPS retry parity (WPR-0074) and Fuel location-status presentation (WPR-0100) are distinct from historical Fuel maturation and remain open.
