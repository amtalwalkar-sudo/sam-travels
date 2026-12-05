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
