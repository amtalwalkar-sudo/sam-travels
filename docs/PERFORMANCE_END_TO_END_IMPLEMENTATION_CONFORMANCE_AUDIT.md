# Performance End-to-End Implementation Conformance Audit

**Repository:** `amtalwalkar-sudo/sam-travels`  
**Audit baseline:** `main` after PR #93, merge commit `e755879cc24cef4ac254e1afc986bb0acb360616`  
**Audit date:** 2026-11-17  
**Purpose:** Record what is implemented, distinguish automated evidence from product completeness, identify contract conflicts and remaining acceptance work.  
**Disposition:** **Partially implemented; not approved as end-to-end complete.**

This is an implementation audit, not a new accounting-policy approval. The product rules remain owned by the existing versioned Performance/Breakeven and source-feature contracts, except where a later explicit product-owner decision is recorded. This document does not silently amend those rules.

## 1. Executive finding

PR #93 adds a substantial Performance calculation and presentation implementation. It includes a versioned pure calculation core, application read-model ports, source adapters, a Performance screen, Admin configuration, backup participation, shared browser/Room fixtures, and automated web/Android regression coverage.

The merge-time CI run reported Architecture, Web, Android, and Integrated regression checks successful. Production geocoder verification was skipped by workflow configuration. Those results establish that the checked automation passed on the PR head; they do not prove every product requirement, all production source-data states, final visual approval, or physical-device acceptance.

**The Performance screen must not be described as fully ready end to end yet.** The outstanding items below are material product-contract and acceptance gaps, not a claim that PR #93 failed to build.

## 2. Implemented in PR #93

The following implementation is present in the merged repository:

### 2.1 Calculation and orchestration

- Platform-neutral, versioned calculation core: `packages/domain/src/performance-calculation-v1.ts`.
- Application orchestration with independent read-model ports for business start date, target, revenue, operating costs, EMI, Compliance, manual pre-business costs, and completeness: `packages/application/src/performance-calculation-service.ts`.
- Separate EMI and Compliance inputs; the orchestration rejects cost-kind leakage between these ports.
- Source references/revisions and completeness states are carried into the calculation result.
- Integer-paise arithmetic, date validation, deterministic recovery allocation, period totals, lifetime totals, and target-position output are implemented in the domain calculation.
- Source adapters connect trip financial obligations, full-cost operating-cost projections, and the existing business-start-date allocation outputs.

### 2.2 Cost and revenue source categories

The PR wires the following source categories into the Performance calculation:

- Submitted completed-trip gross fares and submitted cancellation fees.
- Consumption-based fuel cost derived from the effective fuel cost/km history and confirmed business kilometres.
- Confirmed daily business-kilometre maintenance accruals.
- Paid platform fees, paid traffic challans, miscellaneous business expenses, and driver-paid trip toll/parking.
- Separately supplied EMI and Compliance daily allocations.
- Manual, EMI-origin and Compliance-origin pre-business recovery inputs.

The full-cost source adapter includes duplicate/ambiguous trip toll and parking handling and source completeness reporting. This audit records that the adapters exist; it does not replace the owning feature contracts or claim every historical record has been migrated or independently reconciled on a production dataset.

### 2.3 Settings, presentation and persistence

- Admin monthly Driver Target configuration.
- Multiple separately identified pre-business cost entries with amount and note.
- Performance dashboard with period presets/custom dates, revenue/cost/net KPIs, monthly target display, lifetime position, daily details, monthly roll-up, pre-business recovery detail, category breakdown, and source provenance/completeness.
- Browser and Android backup participants for Performance settings/records.
- Shared browser/Room parity fixture and automated tests.
- Rendered-PWA browser acceptance script for the Performance screen.

Relevant implementation paths include:

- `packages/features/performance/presentation/PerformanceScreen.tsx`
- `packages/features/performance/presentation/performance-screen-model.ts`
- `packages/features/performance/runtime.ts`
- `apps/web/src/ui/AdminPerformanceSettingsSection.tsx`
- `packages/application/src/performance-calculation-runtime.ts`
- `scripts/performance-screen-browser-acceptance.mjs`

## 3. Requirements not yet demonstrated as complete

### 3.1 Driver Target passbook completeness — outstanding

The current screen has a monthly roll-up labelled “Monthly Driver Passbook”, showing monthly revenue, costs, net, the configured target, and target position.

That is useful progress reporting, but it does not demonstrate the full passbook behaviour specified in the product contract. The contract requires the driver to see:

- Expected cumulative progress by the selected date.
- Actual eligible earnings above full-cost breakeven.
- Cumulative ahead/behind position and how an earlier shortfall is recovered later.
- Remaining amount required to reach the target.
- Progress over time, with the correct partial-period pacing.

The current UI's monthly net-minus-target comparison is not, by itself, proof of cumulative pacing, remaining-to-target, or carry-forward shortfall/recovery behaviour. Add calculation fixtures and visible presentation for those outcomes before calling the passbook complete.

### 3.2 Business-kilometre reporting — outstanding

The screen displays confirmed business kilometres and selected-period fuel cost per business kilometre. The approved contract also calls for historical daily/weekly/monthly distance summaries, active-driving-day counts, averages using actual active driving days, and historical kilometre trends.

Those additional reporting outputs are not demonstrated by the current screen implementation. Do not derive active days from distance alone: the approved business-day rule requires an Online shift and at least one ride assigned to that shift. Personal kilometres remain excluded.

### 3.3 Fixed monthly Driver Target — owner policy decided; runtime conformance outstanding

The owner-approved rule is recorded in `docs/BREAKEVEN_AND_DRIVER_TARGET_CALCULATION_CONTRACT.md` v2.0, Addendum J:

- Driver Target is a fixed monthly surplus amount above Full Cost Breakeven and does not vary with business/operating days, trips or days off.
- Only the first calendar month is prorated when the Business Start Date falls mid-month. Count calendar days from and including the Business Start Date through month-end, divided by all calendar days in that month.
- Every later calendar month uses the full configured monthly target.
- Lifetime target accumulation sums the prorated first month and full subsequent months.

The current implementation's full monthly display for selected partial-month filters is not, by itself, proof of conformance. Verify that the first business-start month is prorated exactly once, later months remain full, and passbook/lifetime totals reconcile without business-day-based adjustment.

### 3.4 Pre-business recovery — policy approved; implementation conformance remains to be proven

The owner-approved rule is a two-stage aggregate-pool calculation. First, collect the full amount of every eligible source amount whose authoritative business/effective date is before the Business Start Date into one pre-business cost pool. Do not prorate any qualifying source amount by validity days or remaining schedule days. Second, divide the aggregate pool into 18 equal monthly instalments beginning on the Business Start Date, then spread each monthly instalment evenly across the days in its Business-Start-Date-anchored recovery month for daily Full Cost Breakeven. Amounts dated on or after the Business Start Date stay out of this pool and follow their normal source-category rules. Source validity/schedule end dates do not cap the pool recovery period. Record creation/edit timestamps do not determine classification.

The source-date mapping is Compliance `validFrom` (include the full record amount), each EMI's scheduled due date (include the full scheduled EMI amount), and the explicit business/effective date for manual dated costs. Aggregate all qualifying amounts across categories into one pool. Preserve source records and per-amount provenance, and ensure each amount is recognized exactly once.

The current implementation is not yet conformant to the clarified contract in three important details:
- `allocatePreBusinessRecoveryV1` distributes source amounts evenly by day across the entire 18-month interval. It must instead receive the single aggregate pre-business pool, create 18 equal monthly instalments, then distribute each instalment across the days in its own Business-Start-Date-anchored recovery month.
- `PerformanceFixedCostAllocationAdapterV1` proportionally splits a Compliance amount by the pre-/post-Business-Start-Date share of its validity days. It must include the full amount of every eligible Compliance record whose `validFrom` is before the Business Start Date in the aggregate pool.
- EMI and manual-cost adapters must contribute the full qualifying source amounts to the same aggregate pool. Do not create separate 18-month schedules per source or category.

Do not treat this documentation update as proof that the runtime has been corrected. These are explicit implementation changes and regression gates for the consolidated architecture implementation PR.

Add/retain explicit regression cases for:
- An amount dated immediately before, exactly on, and immediately after the Business Start Date.
- Multiple pre-business amounts across Compliance, EMI and manual costs, proving they are summed into one pool before the 18-month plan is created.
- A source validity/schedule end before the Business Start Date, proving the full pre-business amount still enters the aggregate pool.
- A source validity/schedule end inside the 18-month recovery interval, proving it does not truncate recovery.
- A mid-month Business Start Date and the exact first/final recovery-month boundaries.
- Leap-year dates and month-end anniversary handling.
- Integer-paise residual distribution and exact reconciliation from source-level pool ledger to aggregate pool, 18 monthly instalments and daily allocations.
- Separate source provenance and no duplicate recovery of the same source.
- Compliance renewals and individual EMI due dates classified independently.
- Browser/Room parity, correction, retry and restore behaviour.

### 3.5 Final Performance UX — intentionally deferred

The v1.9 product contract's Addendum F describes the temporary sanity-check surface and explicitly defers the intended final Performance redesign until calculation and wiring validation is complete. PR #93 adds a substantial dashboard surface, but CI/browser acceptance does not itself amend that product presentation decision or constitute owner sign-off of the final screen composition.

The final visual redesign is intentionally deferred to a separate presentation milestone. The current screen remains the surface for calculation validation; do not treat final visual approval as a prerequisite for the calculation/domain foundation or the consolidated architecture implementation. No unrelated Admin redesign is implied.

### 3.6 Source conformance and real-device acceptance — outstanding gates

The older `docs/BREAKEVEN_SOURCE_RECONCILIATION_AUDIT.md` records a pre-PR #93 baseline and says Performance runtime implementation was blocked pending source read-model re-audit. PR #93 subsequently added the Performance adapters and tests, but the old audit is not rewritten by that merge. A post-PR #93 conformance pass must verify that each adapter consumes current authoritative owner outputs, including historical corrections, effective dates, unresolved distance, overlap withholding, loan schedule changes/closure, and toll/parking reversals.

The repository's physical phone acceptance is also a separate release gate and was not established by the merge-time CI result. Keep it deferred to the agreed end-of-work device-testing stage; do not report it as passed.

## 4. Required completion gates

The Performance workstream may be called end-to-end complete only when all applicable gates below are closed with evidence:

1. **Approved target policy conformance:** the fixed monthly Driver Target and first-calendar-month-only startup proration are resolved in Breakeven Contract v2.0 Addendum J. Verify runtime monthly display, passbook pacing and lifetime totals against that rule. Final visual UX approval remains a separate, intentionally deferred presentation milestone.
2. **Passbook:** implement and test expected cumulative pacing, ahead/behind, remaining target, shortfall carry-forward and later recovery, including mid-month start and partial selected periods.
3. **Distance summary:** implement and test active-driving-day counts and daily/weekly/monthly averages and trends, excluding personal distance and using the authoritative business-day definition.
4. **Recovery:** prove exact 18-month allocation and all boundary/provenance cases listed above.
5. **Source conformance:** update the pre-PR #93 source reconciliation audit with post-merge evidence and close every blocking finding against current source contracts.
6. **Cross-platform:** keep the same calculation fixtures and outcomes across browser and Android Room; include correction, retry, restore and incomplete-source cases.
7. **Presentation acceptance:** verify every displayed figure and explanation against the governing formula and obtain product-owner acceptance of the intended screen.
8. **CI and device acceptance:** rerun required Architecture, Web, Android and Integrated regression checks on the final implementation head. Complete the separately deferred physical-phone acceptance before release sign-off.

## 5. Explicit non-goals

- No multi-driver or multi-vehicle expansion.
- No operating-breakeven metric; the approved breakeven output is full-cost breakeven only.
- No speculative refunds, payout reconciliation, or new expense ledger.
- Predictive breakeven remains deferred until its forecast horizon and minimum-history/completeness rules are separately approved. Do not present estimates as actual results.
- No unrelated Admin restructuring.

## 6. Evidence and authority

- PR #93: [fix: align Performance calculations with contract v1.0](https://github.com/amtalwalkar-sudo/sam-travels/pull/93).
- Merge commit: `e755879cc24cef4ac254e1afc986bb0acb360616`.
- Product rules: `docs/BREAKEVEN_AND_DRIVER_TARGET_CALCULATION_CONTRACT.md` and its approved addenda.
- Source ownership: the Compliance, Business Start Date Cost Allocation, Finance Loan, Fuel/Business Expense, Work/Shift Odometer and Trip Snapshot contracts linked from the product contract.
- This audit supersedes the *implementation-status conclusion only* of the pre-PR #93 `docs/BREAKEVEN_SOURCE_RECONCILIATION_AUDIT.md`. It does not erase that historical evidence or assert that every old finding has been closed.

**Final status: calculation foundation and substantial dashboard implementation merged; Performance end-to-end product acceptance remains open.**


## PR #97 architecture-wiring addendum — 2026-11-17

This addendum updates the implementation evidence without changing the product-policy authority or claiming that the Performance workstream is fully accepted.

### Cross-source snapshot coherence status

PR #97 adds `PerformanceCalculationSnapshotBoundaryV1`, wired to the same application `RecordRepository` used by the Performance source adapters. The service captures the shared record revision vector before source preparation and after all read-model consumption, rejects detected drift, and includes the repository fingerprint plus source revision provenance in the result. A regression mutates a shared record during calculation and asserts rejection.

**Finding status: materially addressed with a bounded optimistic fence; strict transactional snapshot isolation is not implemented.** This is stronger than the earlier per-adapter/source-identity checks, but it is not an MVCC or serializable transaction. The guarantee and limitation are recorded in `docs/PR_97_ARCHITECTURE_CONFORMANCE.md`. The remaining source-conformance audit still needs to verify every authoritative owner output and correction/effective-date path; this addendum does not close that broader gate.

### Canonical fixed-cost recovery correction

The current Performance service now consumes canonical daily EMI and Compliance allocations, including their pre-business carry-forward rows, and only manual pre-business entries enter the generic recovery schedule. The former separate EMI/Compliance pre-business recovery inputs were removed to avoid counting the same carry-forward twice. Focused adapter/service tests and the shared Android Performance fixture were updated for this ownership rule.

### Driver Target implementation evidence

The current calculation implementation uses calendar-day proration for the selected date range and carries the target settings revision into provenance. Unit fixtures and rendered-PWA Performance acceptance cover the current implementation. The governing product contract and the earlier target-semantics ambiguity remain the policy authority; this architecture addendum does not approve a new target rule or close the separate passbook/lifetime acceptance requirements.

### Evidence boundary

Exact-head CI for PR #97 head `7a11dd7221381d058b991346bb8d40cd1a625061` passed Architecture, Web, Android and Integrated regression (run #44052752021). Subsequent documentation-only changes require their own exact-head CI confirmation. Physical-device acceptance remains deferred. The outstanding passbook, distance-summary, product-owner UX and production-data source-reconciliation gates in this audit remain open.

## 9. Product-owner addendum implementation follow-up — 2026-11-17

The product owner confirmed:
- Driver Target Passbook must compare cumulative actual surplus against cumulative calendar-day-prorated target, carry earlier shortfalls forward, and show ahead/behind plus remaining target.
- An active driving day requires an Online Work shift and at least one ride recorded against that exact shift and operational date.
- Historical Maintenance expense corrections must preserve history and be reflected in any Performance projection that consumes the corrected source.

Implementation added on PR #97:
- PerformanceCalculationResultV1.passbook now contains a daily cumulative projection from Business Start Date through the selected end date: expected cumulative target, actual daily surplus, actual cumulative surplus, ahead/behind position and remaining target.
- The Passbook aggregate reconciles to the same calculation's lifetime profit and lifetime target; remaining target is never negative.
- Performance screen now has a dedicated Driver Passbook view, separate from the monthly roll-up. Rendered-PWA acceptance asserts the cumulative target and remaining-balance presentation.
- Full-cost daily activity now exposes active-driving-day qualification, count and average confirmed business kilometres per active driving day.
- Qualification uses submitted completed-ride or cancellation-fee closeout records carrying immutable Work trip context (shiftId, vehicleId, operationalDate). Work only captures that context when a shift is active, so the context proves the Online-shift side without waiting for the shift to end. Where the matching finalized Work daily-distance projection is not yet available, the day remains counted but the distance source is marked incomplete; the average must be treated as provisional.
- The Performance screen exposes active-day count and average business kilometres per active day. Browser acceptance checks both metrics.
- Business Expenses backup validation now validates historical correction records, contiguous chain revisions, target revisions, projected source values and correction-chain heads. A browser backup/restore regression corrects a fuel amount, exports/restores the records and verifies the original remains immutable while the corrected projection is reproducible.
- Maintenance backup validation now validates its append-only expense correction chains and chain heads. An IndexedDB records round-trip regression verifies the corrected projection and original source survive restoration.

### Boundaries still requiring closure (historical snapshot; superseded by section 13.6)

- The original snapshot recorded the code and regressions as awaiting exact-head CI. This status was superseded when Architecture, Web, Android and Integrated gates passed on the exact PR head in workflow run #44095766482.
- The Maintenance expense correction UI targets visit/repair expense records, while the frozen Performance cost contract currently includes Maintenance accrual as confirmed business kilometres × effective per-km rate. It does not explicitly include visit/repair amounts as a second Performance cost. The correction chain is now backup-validated and reprojectable, but whether those visit/repair amounts themselves enter Full-cost breakeven remains a separate accounting decision; no second maintenance cost has been silently added.
- Physical Android device acceptance remains separate from automated Room/emulator verification.


### Effective-date and correction provenance refinement — 2026-11-17

- ComplianceAnalysisService now exposes immutable correction-chain references separately from the original Compliance record revision. Business Start Date allocation reports carry those references, and allocation provenance fingerprints them. Performance fixed-cost daily rows include the Compliance correction references, so a corrected validity date or premium is visible in downstream provenance after the owner service recalculates the canonical daily rows.
- EMI daily source references now preserve scheduleVersion in addition to the source record revision. The Performance source-revision fingerprint includes scheduleVersion and rejects conflicting versions for the same source identity.
- Existing owner-path regressions continue to cover Compliance renewal date/amount restatement, EMI prepayment schedule history, settlement cutoff and competing stale-prepayment preview rejection. The new provenance assertions verify Compliance correction IDs and EMI schedule version survive into Performance.
- Exact-head CI is still pending; these changes are not yet verified.

## 13. PR #97 implementation completion follow-up — 2026-11-17

This section supersedes the earlier open implementation findings in sections 3.1–3.4 and the PR #97 follow-up notes above.

### 13.1 Driver Target Passbook — implemented

- A dedicated read-only Passbook view now projects every operational date from the actual Business Start Date through the selected end date.
- Each row exposes prorated expected cumulative target, eligible daily surplus, actual cumulative surplus, ahead/behind position, remaining target and source IDs/revisions.
- Aggregate Passbook totals reconcile to Performance lifetime profit and lifetime target. Earlier shortfalls carry forward; later surplus recovers them; remaining target is clamped at zero.
- Unit tests assert daily cumulative arithmetic, target proration, source provenance and shortfall recovery. Rendered-PWA acceptance checks the cumulative figures and source-reference disclosure.

### 13.2 Active-driving-day and distance history — implemented

- Active day requires an authoritative Online Work shift and a submitted completed-ride or cancellation-fee closeout tied to that exact shift and Asia/Kolkata operational date.
- The 04:00 boundary uses immutable trip-creation context. A missing, legacy or wrong-shift context does not become an active day. If the matching finalized distance row is not available, the active day remains counted but its distance is explicitly incomplete/review-required.
- Confirmed allocated business kilometres are the numerator; personal kilometres are excluded; zero-kilometre active days remain in the denominator. Daily, ISO-week and calendar-month totals/averages are exposed.
- Domain/service tests cover shift-only, ride-only/legacy, wrong-shift, matching-shift, 04:00 crossing, cancellation, zero-kilometre active day and unallocated boundary distance. Browser and Android Room-backed shared-fixture checks cover the same expected count and average.

### 13.3 Target semantics and recovery boundaries — reconciled

The approved `docs/PERFORMANCE_PASSBOOK_AND_ACTIVE_DRIVING_DAY_ADDENDUM_V1.md` resolves the partial-period target ambiguity: the configured monthly surplus target is prorated by actual calendar days from Business Start Date for cumulative Passbook progress and by included calendar days for a selected-period view. The old full-month display interpretation is superseded. Recovery tests now cover mid-month starts, month-end clamping, leap day, the exclusive 18-month anniversary and exact source-total reconciliation.

### 13.4 Source correction and restore — verified at implementation level

Business Expenses and Maintenance correction chains remain append-only. Their backup participants validate original target identity/revision, contiguous correction chain and head, and corrected projection. Browser and Android tests restore the records, reproject corrected values/provenance, and assert that original Work odometer/daily-distance and Maintenance accrual snapshots remain unchanged. Compliance correction references and EMI scheduleVersion are carried into Performance fixed-cost provenance; corrected Business Expense effective dates and fuel rates are carried into Full-cost provenance.

### 13.5 Remaining separate acceptance gates

- Record-by-record reconciliation against a deployed production dataset is not evidenced by repository fixtures.
- Physical Android phone acceptance remains deferred to the agreed final phone-testing stage.
- Final visual composition approval remains separate; the current rendered-PWA screen is the implementation/validation surface and this PR does not claim an unrelated Performance redesign.
- Maintenance visit/repair expense amounts remain outside Performance costs; only confirmed business-kilometre Maintenance accrual is included under the current accounting contract.

### 13.6 Exact-head CI

The final exact PR head `0f198be0d796a67521ea5d6763bac3d949f33718` passed Architecture, Web, Android and Integrated regression in [workflow run #44095766482](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44095766482). Android emulator-backed Room/workflow/backup reliability and the debug-signed phone-test APK publication passed. Production geocoder verification was skipped by workflow configuration; physical-device acceptance remains deferred.

### 13.7 Subsequent documentation-head verification

The documentation reconciliation at PR head `29e21174f682e8de1ef3a605f5b8cdc6fdd9d800` passed Architecture, Web, Android and Integrated regression in [workflow run #44098341486](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44098341486). Android Room/workflow/backup reliability and debug-signed phone-test APK publication passed. Production geocoder verification was skipped; physical-device acceptance remains deferred. The verified commit was documentation-only and did not change the implementation already tested on the code-bearing head above.


## 14. Post-merge verification and release boundaries — 2026-11-17

PR #97 has merged as `a15acb791a2e452a3bb84e271ab7b0e27c73500c`; PR #96's documentation merge leaves `main` at `b54181330e4e89d1f25b2e1e56a40b8264f19014` at the start of this final-quality pass.

- Main commit `a15acb7` passed Architecture, Web, Android, Production geocoder verification and Integrated regression in [run #44107617073](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44107617073).
- The later documentation-only main commit `b541813` passed Architecture and Web but failed Android in [run #44110381218](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44110381218). The reported failure was the Maintenance correction driver-form assertion; Integrated regression failed downstream and production geocoder was skipped because Android failed. Release APK publication steps were also skipped. The test's success-status wait did not ensure the post-save refresh had cleared the correction button's busy/disabled state. Draft PR #98 adds that readiness wait and extracts reusable WebView helpers; exact PR head `3df3a20babc9078eaa19696bedc6bc2f7a756096` passed Architecture, Web, Android and Integrated regression in [run #44114268889](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/44114268889). Production geocoder and release artifacts remain post-merge main-push checks.
- The merged implementation's Passbook and active-driving-day distance calculation/parity work remains covered by the owner-path fixtures and browser/Room acceptance described in section 13. This does not amount to final visual-composition approval.
- A deployed production-data record-by-record reconciliation is not represented by repository fixtures and remains open until an authorized production dataset is audited. The correction/effective-date evidence matrix is recorded in [Breakeven Source Reconciliation Audit](BREAKEVEN_SOURCE_RECONCILIATION_AUDIT.md).
- The shared snapshot check is an optimistic revision-drift fence, not strict transactional/MVCC isolation.
- Live Dropbox account/OAuth acceptance and real backup/restore remain separate owner-run gates. Physical Android phone/OEM acceptance remains explicitly deferred. Neither is implied by CI or emulator results.
- Final production geocoder and release APK verification must be confirmed by the successful main-branch workflow after the quality correction is merged.

## 15. Phase 4 — Performance P&L and Driver Target composition closeout — 2026-12-07

This addendum records the Phase 4 implementation and automated acceptance evidence on the Phase 4 draft PR. It updates implementation status only; the approved calculation and source-owner contracts remain authoritative.

### 15.1 Calculation composition and independent readiness

- Revenue, Fuel, Maintenance, dated operating costs, EMI, Compliance and manual pre-business recovery retain independent source-readiness results and provenance.
- Unverified Revenue or cost rows are not promoted to complete verified subtotals. Verified rows remain independently inspectable; the affected component is explicitly incomplete and its subtotal value is withheld.
- Actual period/lifetime P&L is published only when the Performance calculation's required Revenue and cost sources are complete. A failed or incomplete component withholds the dependent actual P&L value rather than presenting a partial sum as final.
- A missing Driver Target setting does not block independently verified Revenue, costs or actual P&L.
- Driver Target achievement is published only after configured target, verified Revenue, complete Full-Cost, active-working-day evidence, source revision coherence and daily/period/lifetime reconciliation all pass. Period and lifetime Full-Cost results are checked independently; mixed source revisions and mismatched daily costs withhold achievement.
- The existing approved calendar-day target allocation remains unchanged: the first Business-Start-Date month is prorated by included calendar days, later included months use the configured monthly amount; active-working-day count is evidence/classification, not a target-proration factor.

### 15.2 Historical correction and presentation evidence

- Historical Fuel correction integration verifies deterministic recalculation of the affected historical Performance P&L and target position, preserves unaffected dates, keeps Maintenance accrual unchanged, and carries the corrected Fuel revision into provenance.
- The incomplete-Full-Cost integration regression verifies independently verified Revenue/Fuel/EMI/Compliance and actual P&L remain available while period and lifetime Driver Target achievement are withheld with the Full-Cost reason.
- Rendered-PWA acceptance exercises the Performance dashboard, source-readiness and Full-Cost component panels, formula explanations, date-range controls, daily/monthly/passbook/distance/recovery views, and visible withheld-value behavior for incomplete component rows.
- The shared browser/Android Room parity fixture, correction/restore regressions and Android Room-backed workflow/backup checks remain part of the required automated gate set.

### 15.3 Exact-head evidence and disposition

- Phase 4 implementation head `aab373c4e184ebc58a200b669c4310003b4942d0` passed all six required CI gates in [workflow run #47683502805](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47683502805): Web/rendered PWA, Architecture, Android Room/workflow, production geocoder, cross-platform encrypted backup restore, and integrated regression.
- The draft PR remains unmerged. PR #116 remains untouched and draft; PR #117 remains draft and unmerged.
- Physical phone/OEM acceptance remains deferred to the agreed final stage. Record-by-record reconciliation against a deployed production dataset remains a separate production-data audit; neither is claimed as passed by automated CI.

**Phase 4 implementation and automated acceptance: complete on the recorded head.** This does not constitute final release sign-off, physical-device acceptance, or production-dataset reconciliation.

## 2026-12-11 — Current policy supersession note

This note preserves the historical implementation observations above while recording the latest owner-approved policy. Earlier statements that only manual pre-business entries use a separate generic recovery schedule, or that a selected-period Passbook target is prorated by the included calendar days, are superseded.

Eligible manual pre-business costs now join the same aggregate 18-month pool as qualifying pre-start EMI and Compliance amounts. They require an explicit valid business/effective date strictly before the Business Start Date. Undated or invalid entries are review-required and excluded until explicitly reviewed. Performance remains the source-record owner; the Business Start Date allocation capability owns the shared schedule. The same canonical recovery rows feed both breakeven outputs; paid traffic challans remain their only intentional category difference.

Driver Target continues to use the fixed monthly surplus rule in Addendum J: first Business-Start-Date month only is prorated; later months carry the full monthly obligation, including when a selected period intersects only part of a month. The daily Passbook guide is now explicitly gradual calendar-day pacing: first-month prorated target is spread from Business Start Date to month-end; later full monthly targets are spread over every calendar day. Days off and partial viewing ranges do not reset or reduce cumulative pacing.

Repository status is also corrected: PR #116 (Fuel historical maturation) and PR #117 (two-output Phase 3 composition) were merged on 2026-12-07 after their recorded six-gate exact-head runs. Their older draft/unmerged statements in this historical audit are superseded. Physical-phone/OEM acceptance remains separately deferred.

These decisions do not claim the new shared recovery or target-pacing implementation is complete. The remaining implementation and end-to-end verification obligations are recorded in the current calculation gap register and traceability addendum.

## Current merged implementation and Driver Target conformance reconciliation — 2026-12-09

The Phase 4 implementation and six-gate result in §15 are historical evidence for the recorded PR #118 head. The old draft/unmerged statements in §15.3 are no longer current: PR #116, #117 and #118 are merged.

| Workstream | Current merged state and exact-head evidence |
|---|---|
| Fuel historical maturation / interval-to-daily-kilometre projection | PR #116 merged at `3f014e616b816356d6fc975d671e2c4c9e4714ec`; exact head passed all six gates in run #47583590255 |
| Separate Operating and Full-Cost Breakeven outputs | PR #117 merged at `e0bee203d85483ceeb1149ced7e4c4b68d9e9e29`; exact head passed all six gates in run #47600180096 |
| Performance P&L/source-readiness and Phase 4 composition | PR #118 merged at `7cefdfca6c988145bdead2ee8585d3474626fc01`; exact head `2f27b19276a44119595bbd7610a3fbeb3769f90c` passed all six gates in run #47685812342 |

**Important scope qualification:** the six-gate pass proves the code/tests present on the recorded PR #118 head; it does not override later owner-contract reconciliation. The canonical register now records WPR-0088 as a confirmed implementation/test mismatch: `calculatePerformanceV1` and `applyPerformanceFullCostDriverTargetV1` prorate every partial selected calendar month, while Breakeven Addendum J permits proration only for the initial Business Start Date month and requires the full target for every later month even when the selected report range intersects only part of it. Existing tests still assert the conflicting later-month proration. This requires an authorized implementation correction; do not mark fixed monthly Driver Target conformance complete.

WPR-0090 separately retains a Passbook daily-pacing reconciliation against Addendum J, and WPR-0089 retains rendered status/reason combinations for withheld Driver Target. These are tracked in the Whole-Product Register and Calculation Implementation Traceability. This addendum records the discrepancy; it changes no formula, code or test.

PR #126 remains a separate open draft documentation/evidence audit. Physical phone/OEM, deployed production-data reconciliation and owner visual approval remain separate acceptance gates. No Phase 5 or implementation authorization is inferred by this addendum.
