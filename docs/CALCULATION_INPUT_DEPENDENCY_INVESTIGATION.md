# Calculation Input Dependency Investigation

## Purpose

Establish which inputs are genuinely essential to each business calculation, how calculations behave when source data is absent or unavailable, and how results should mature while the business is first collecting data.

This is an investigation record, not an implementation contract. Findings below describe code inspected on the referenced revision. Proposed behaviours are explicitly labelled as recommendations or open decisions. No implementation changes are authorized by this document.

## Working principles

1. Calculate each independently supportable result without waiting for unrelated source categories.
2. Never turn unknown, missing, pending, invalid, or failed-to-read data into a verified zero.
3. Preserve authoritative source ownership, provenance, date effectiveness, reconciliation, and accounting safeguards.
4. Distinguish a confirmed absence of a cost from a cost category that has not yet been entered or reviewed.
5. Report partial results with explicit completeness and unavailable reasons; do not present partial results as complete.
6. A source failure should block only calculations that genuinely require that source, not unrelated calculations.
7. During startup, allow data collection and supported calculations to proceed progressively. Do not invent odometer distance, fuel rates, or accruals.

## Investigation status

- Baseline investigation: in progress.
- Implementation: not started.
- Execution plan: deliberately deferred until investigations are complete and findings/decisions have been reviewed.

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

## Next investigation — Work odometer startup and fuel interval lifecycle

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
| INV-04 | Expense-category completeness and explicit empty confirmation | Open | Requires source and UI/caller verification |
| INV-05 | Cross-calculation source failure isolation | Open | Requires full dependency graph and failure-path tests |
| INV-06 | Remaining fixed-cost, revenue, target and other calculation dependencies | Open | Scope to be established from actual call graph |

## Rules for maintaining this document

- Add each investigation's evidence, file paths, relevant functions, tests, and observed outcomes to this document.
- Label findings as **confirmed**, **partially confirmed**, **not verified**, or **open**.
- Separate current implementation behaviour from desired behaviour and decisions awaiting user approval.
- Do not promote a recommendation into an implementation requirement without review.
- Do not change application code as part of the investigation-only work.
- When all relevant investigations are complete, prepare a phased execution plan with scope, dependencies, migration/data safety, tests, acceptance criteria, and rollout order. Review that plan before implementation begins.

## Explicit non-goals until investigation is complete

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
