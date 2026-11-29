# Source-to-Consumer Wiring Audit (implemented in PR #106)

**Repository baseline:** PR #100 contract baseline, followed by the implementation delivered in PR #106; this file was added as the source-to-consumer audit artifact in PR #106.  
**Scope:** Source ownership, canonical projections, application composition and downstream Performance consumption.  
**Status:** Historical implementation audit. The demonstrated canonical EMI/Compliance consumer-wiring gap was corrected in PR #106 and merged into main. This document's original source inspection is not a live audit of later commits.  
**Policy authority:** The Central Financial Calculation and Aggregation Contract (PR #100), the Business Start Date Cost Allocation Contract, the Breakeven and Driver Target Calculation Contract v2.0, and the relevant source-feature contracts. This audit does not amend business policy.

## 1. Audit method and boundary

The audit followed each contribution from its owning records/service through its canonical projection, application adapter and consumer. Existing feature-owned calculations were treated as authoritative. A code change was made only where the actual call path contradicted the owner contract.

This is not a general code-quality review or a proposal to consolidate source calculations into a new engine. No presentation redesign, persistence schema, or new financial policy is in scope.

## 2. Source-to-consumer map

| Source | Authoritative calculation/projection | Downstream path | Existing evidence reviewed |
|---|---|---|---|
| Work/Shift daily business kilometres | `buildFullCostWorkDistanceProjectionV1` accepts only canonical, fully allocated daily-business-km records and verifies identity, totals, allocation status and shift linkage | `FullCostBreakevenService` activity projection; Performance receives it through `PerformanceOperatingCostAdapterV1` | `tests/full-cost-breakeven-service.test.ts`, Work distance and Performance distance tests |
| Fuel purchases and weighted rate | `BusinessExpensesService` / Business Expenses domain derive full-to-full intervals and rate history; rate is effective after interval completion | Full-Cost Breakeven applies effective rate to confirmed business km; Performance consumes the resulting daily fuel contribution | `tests/business-expenses-calculations.test.ts`, `tests/full-cost-breakeven-service.test.ts` |
| Maintenance rate and daily accrual | `MaintenanceService` owns effective-dated rate history and immutable daily accruals; Full-Cost Breakeven reconciles accruals to the exact daily-distance record/revision and effective rate | Full-Cost Breakeven daily activity; Performance operating-cost adapter | `tests/maintenance-service.test.ts`, `tests/full-cost-breakeven-service.test.ts` |
| Compliance and scheduled EMI | `BusinessStartDateCostAllocationService` composes source records and Finance schedule history through the canonical Business Start Date allocation domain, including the aggregate pre-business pool and its daily rows | Full-Cost Breakeven consumes canonical daily rows; Performance fixed-cost adapter must pass those same rows through | `tests/business-start-date-cost-allocation-service.test.ts`, `tests/performance-fixed-cost-allocation-adapter.test.ts` |
| Paid platform fees, challans and miscellaneous expenses | `BusinessExpensesService` exposes corrected source records and daily expense outputs; Full-Cost Breakeven checks source links, payment/category mapping and duplicate trip-linked expenses | Full-Cost Breakeven dated costs; Performance operating-cost adapter maps the approved categories | `tests/business-expenses-calculations.test.ts`, `tests/full-cost-breakeven-service.test.ts`, `tests/performance-operating-cost-adapter.test.ts` |
| Trip revenue and cancellation fees | `TripFinancialService` submitted financial records with immutable trip context; optional historical backfills have a separate reader/correction projection | `PerformanceTripRevenueAdapterV1` emits daily gross fare/cancellation revenue with source and correction references | `tests/performance-trip-revenue-adapter.test.ts`, `tests/performance-calculation-service.test.ts` |
| Cross-source Performance result | Existing Performance application service coordinates public read models, source identities, the shared record-repository revision fence and provenance | Platform-neutral Performance domain calculation and passbook; existing presentation consumes the result | `tests/performance-calculation-service.test.ts`, `tests/performance-room-parity.test.ts`, Android `PerformanceCalculationRoomParityTest` |

## 3. Demonstrated gap: pre-business EMI and Compliance were reallocated downstream

### Evidence before the fix

The Business Start Date allocation service already returns canonical daily rows for qualifying pre-business EMI and Compliance sources, allocated from the Business Start Date through the approved 18-month recovery plan.

The Performance fixed-cost adapter nevertheless had two conflicting behaviours:

1. `listDailyEmiAllocations` and `listDailyComplianceAllocations` filtered out any allocated source whose original `sourcePeriod.from` preceded the Business Start Date. This discarded the canonical daily recovery rows.
2. `listPreBusinessRecoveryEntries` returned the original full EMI/Compliance source amounts to `PerformanceCalculationServiceV1`. That service combined them with manual entries and sent them to the Performance domain's separate 18-month recovery allocator.

As a result, the consumer did not use the owning Business Start Date allocation rows for these sources. It reconstructed a second downstream schedule from source totals. Even where the arithmetic happened to resemble the canonical schedule, it was a competing allocation path and could diverge in paise residuals, effective schedule revisions or future corrections.

This contradicted the Central Financial Calculation and Aggregation Contract and the Business Start Date Cost Allocation Contract: source-owned canonical allocations must be consumed verbatim, not recalculated by a consumer.

### Correction in PR #106

- Removed the EMI/Compliance pre-business-total read method from the Performance read-model contract and adapter.
- Removed the source-period filter that excluded pre-business sources from canonical daily EMI/Compliance queries.
- Performance now receives the existing canonical daily rows for both pre-business recovery and ordinary post-start allocations.
- Performance's generic 18-month recovery calculation now receives only Admin-entered manual pre-business entries. It no longer receives EMI or Compliance totals.
- No source formula, pool policy, persistence format or UI was changed.

### Regression coverage added/updated

- Fixed-cost adapter tests assert that canonical pre-business EMI and Compliance daily rows are included, retain schedule/source/correction provenance, and are not filtered merely because the source's original effective period predates the Business Start Date.
- Performance orchestration tests assert that those canonical rows appear in their daily EMI/Compliance categories, while the Performance recovery ledger contains manual entries only.
- Existing overlap-withholding, missing-daily-row completeness, source-revision and cross-platform calculation/backup fixtures remain in place.

## 4. Existing mechanisms retained; no rewrite justified

The audit found established paths that were retained:

- Work distance is accepted only from finalized daily-business-kilometre records. Unallocated boundary distance is withheld and reported incomplete; active-driving-day classification uses immutable trip/shift context.
- Fuel purchase spend is used to derive full-to-full consumption rates; Full-Cost Breakeven applies the effective rate to confirmed business kilometres rather than adding pump spend again.
- Maintenance accruals are checked against the canonical distance record/revision, the effective operational-date rate and the separate personal-distance amount. Maintenance visit/repair spend is not added as a duplicate daily accrual.
- Paid expense categories are sourced from corrected business-expense records and dated outputs. Unpaid challans do not become recognized costs; ambiguous legacy toll/parking and invalid duplicate links are withheld with completeness issues.
- Trip revenue uses submitted financial records and immutable operational context; driver-paid toll/parking and historical backfill paths retain their existing duplicate and correction safeguards.
- Performance already uses source identity checks and the shared record-repository revision fence. That fence remains an optimistic drift detector, not a serializable/MVCC database snapshot.
- Existing Browser/Room parity, backup/restore and regression fixtures are retained; this PR does not introduce another storage or calculation implementation.

## 5. Evidence limits and remaining gates

This audit establishes repository-level source wiring and regression behaviour, not reconciliation against every live production record or physical-device acceptance. The PR's required Architecture, Web, Android and Integrated CI results must be checked on the final PR head. Production-data reconciliation, live Dropbox account acceptance, physical Android/OEM acceptance and other previously deferred owner gates retain their separately recorded status; this PR does not claim they passed.

**Disposition:** The demonstrated canonical EMI/Compliance consumer-wiring gap is corrected. Other inspected source paths are retained because the current code and tests support their stated responsibilities; no broader rewrite is justified by this audit.


## 6. Current-status note

This audit was originally referred to as the next implementation workstream before GitHub assigned its actual implementation PR number. The canonical EMI/Compliance pass-through correction was delivered by **PR #106**, merged at `1ba0cac8227d6549f8ba19454e1cc9a2b04e92fc`. The later Work/Shift, trip lifecycle, offline conflict and recovery work was delivered by **PR #107**, merged at `ce251a053caf4e7dc1489612bdb7a7d52e2b0140`. For the current normative engine inventory and acceptance criteria, use [Central Engines and End-to-End Data Flow Contract](CENTRAL_ENGINES_AND_END_TO_END_DATA_FLOW_CONTRACT.md). This audit retains its original evidence scope and does not claim to cover all later changes.
