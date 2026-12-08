# Fuel Historical Maturation and Automatic Backfill — Implementation Plan

**Status:** Historical interval-to-daily-kilometre projection, Full-Cost integration, correction/reversal/retry coverage, rendered readiness verification, browser encrypted backup/restore recomputation, and shared browser–Android Room parity are implemented and verified. Exact-head CI run #47582143758 passed all six required jobs on `ecfecff777976fe739cba70587102d7b018bd3e7`. Phase 2's automated acceptance gates are closed. Physical phone testing remains deferred to the agreed final stage; PR #116 remains draft and unmerged pending explicit project closeout.
**Parent:** PR #115 — Calculation readiness contract and implementation guardrails.
**Branch:** `feature/fuel-historical-maturation`
**Repository phase:** Phase 2 (Fuel historical maturation/backfill), completing the independent source-boundary foundation in PR #115. Phase 2 remains open until every acceptance gate in this plan passes. Phase 3 must not begin before this closeout. Do not redesign Performance or Admin UI.

## Approved behavior to preserve

- Fuel purchases remain immutable source facts; full-tank checkpoints and full-to-full consumption intervals are derived.
- The opening full-tank baseline is excluded from interval spend. Every partial purchase after the opening checkpoint and the full refill that closes the interval contribute quantity and spend.
- A single full-tank checkpoint is only a baseline. No mileage or cost/km is published until a valid later full-tank checkpoint closes a positive odometer interval.
- Before a valid interval is complete, Fuel readiness is `building`/incomplete, never verified zero.
- Each completed interval must deterministically mature eligible historical confirmed business kilometres in that measured interval. Fuel purchase spend must not be added again as a separate daily breakeven expense.
- Daily fuel allocation is based on confirmed, fully allocated Work business kilometres and the interval's measured cost/km. Personal kilometres are not allocated to business.
- Corrections, reversals, out-of-order records, odometer corrections, distance reallocation and retries must recompute only affected intervals and downstream outputs, retaining provenance.
- Fuel readiness must not block Maintenance accruals or unrelated expenses/revenue. Maintenance continues to use confirmed daily allocated business kilometres and its own effective rate.
- Do not create a second authoritative source for Fuel purchases, interval rates or daily costs. Prefer a reproducible derived projection with source IDs/revisions and correction references.
- Preserve the shared repository snapshot/revision fences, browser–Android/Room parity, offline recovery, and backup/restore validation.

## Implementation sequence

1. Map the existing full-to-full interval calculation, rate-history projection, confirmed Work daily-distance projection, correction-chain reads, and Full-Cost dependency boundaries.
2. Define a platform-neutral historical allocation projection that consumes a coherent Fuel + Work snapshot, derives interval allocations without mutating purchase records, and emits daily cost/provenance plus explicit building/incomplete/unavailable reasons.
3. Integrate the projection into Full-Cost without changing Fuel purchase expense reporting or Maintenance dependencies.
4. Add deterministic regression coverage for first checkpoint, incomplete interval, first completed interval/backfill, multiple intervals, partial refills, out-of-order/duplicate/regressing checkpoints, correction/reversal, odometer and Work-distance correction, idempotent recomputation, unsupported dates, and source-read failures.
5. Verify rendered Full-Cost and Performance surfaces show matured historical dates, correct amounts/effective periods, provenance and withheld states; verify browser–Room parity and encrypted backup/restore.
6. Update the calculation dependency contract and traceability ledger with implemented/tested/UI-verified states. Keep this PR draft and unmerged until exact-head CI and acceptance pass.

## Boundary-day allocation — resolved from authoritative Work evidence

The Work daily-distance projection is not merely an aggregate daily total. Each v2 contribution carries the immutable shift-start/end event IDs, shift timestamps, start/end odometer readings, exact business-kilometre delta and allocation status. Fuel checkpoints carry their own immutable timestamp and odometer reading.

Use these facts to intersect each fully allocated shift's odometer segment with the full-to-full Fuel interval's odometer segment. Attribute only the exact overlap to that shift's existing 04:00 operational date. This supports a checkpoint occurring part-way through an operational day without elapsed-time proration.

For a shift segment `[shiftStartOdometer, shiftEndOdometer]` and a Fuel interval `[openingCheckpointOdometer, closingCheckpointOdometer]`, the candidate business kilometres in the interval are the positive intersection length. Validate timestamp/odometer ordering and source-event linkage before accepting it. If the checkpoint/shift evidence is missing, contradictory, regressing, duplicated, or cannot be reconciled, withhold the affected allocation and expose a specific incomplete/needs-attention reason. Never infer a split from elapsed time.

A shift contribution awaiting 04:00 boundary confirmation is not eligible. Personal odometer gaps between shifts are not business kilometres and are never allocated to Fuel. Daily output remains complete only when all of that day's confirmed business kilometres have a supported interval/prospective rate; do not show a partial daily fuel amount as verified.

## Acceptance matrix

| Requirement | Implementation | Tests | UI verification |
|---|---|---|---|
| First checkpoint establishes baseline only | Existing interval calculation; projection added | Added through incomplete-interval regression; CI passed on exact head `484dd4d6ffa2d2601e10418e9a597f6af3d71ba2` (run #47568994621) | Pending |
| Open interval remains building/incomplete, not zero | Existing interval status consumed by projection | Added through incomplete-interval regression; CI passed on exact head `484dd4d6ffa2d2601e10418e9a597f6af3d71ba2` (run #47568994621) | Pending |
| First completed interval backfills eligible confirmed business km | `full-cost-breakeven-fuel-historical-allocation.ts`; integrated in Fuel projection | Exact-overlap regression added; CI passed on exact head `484dd4d6ffa2d2601e10418e9a597f6af3d71ba2` (run #47568994621) | Pending |
| Partial refills and closing full refill included; opening baseline excluded | Existing interval calculation consumed by historical projection | Spend/baseline provenance regression added; CI passed on exact head `484dd4d6ffa2d2601e10418e9a597f6af3d71ba2` (run #47568994621) | Pending |
| Dates outside measured evidence interval remain withheld | Historical allocation returns explicit incomplete reason when daily km is not fully covered | Unsupported/open-interval regressions added; CI passed on exact head `484dd4d6ffa2d2601e10418e9a597f6af3d71ba2` (run #47568994621) | Pending |
| Corrections/reversals/retries recompute deterministically with provenance | Derived projection rebuilds from corrected purchase revisions and Work source snapshot | Multiple intervals, corrected closing checkpoint, reversed closing checkpoint, Work-distance correction, regressing checkpoint and retry determinism in `tests/full-cost-breakeven-fuel-historical-allocation.test.ts` | Automated tests added; exact-head run #475764 passed these regressions |
| Fuel failure remains isolated from Maintenance and unrelated costs | Fuel projection catches its own calculation failures; Maintenance remains a separate subsequent projection | `tests/full-cost-breakeven-fuel-service-integration.test.ts` plus source-isolation suite | Passed exact-head run #475764 |
| Browser–Android/Room parity and backup/restore | Canonical shared fixture `android/app/src/androidTest/assets/fuel-historical-projection-v1.json`; Android Room round-trip and TS projection tests consume the same source envelopes; Room fixture includes the referenced Vehicle prerequisite | `FuelHistoricalRoomParityTest.kt`; `full-cost-breakeven-fuel-room-parity.test.ts`; encrypted browser restore recomputation in `business-expenses-backup.test.ts` | Passed exact-head run #47582143758 on `ecfecff`; Android Room round-trip/restore and encrypted cross-platform restore green |
| Rendered Full-Cost/Performance historical values and readiness | Full-Cost historical projection feeds the rendered Performance Full-Cost readiness panel | `tests/full-cost-breakeven-readiness-panel.test.tsx` verifies matured amount, Fuel/Work source refs and withheld states | Passed exact-head run #475764 |

Physical phone testing remains deferred to the agreed final stage.

## Verification update — 2026-12-06

- Exact-head CI run #47576446433 passed all six required jobs on `6b68596e8ce20277833f2ea8d5979283f97fb73a`: web (including rendered PWA acceptance), architecture, Android, production geocoder verification, cross-platform encrypted backup/restore and integrated regression.
- Expanded historical projection regressions passed on that head: multiple consecutive intervals; corrected closing-checkpoint odometer; reversed closing checkpoint; corrected Work distance; regressing checkpoint rejection; retry determinism; and the existing partial/open interval and personal-gap cases.
- Rendered Full-Cost readiness test passed, asserting the matured historical Fuel amount and exact purchase/Work provenance. The Full-Cost service integration test also verifies Maintenance remains independent of Fuel readiness.
- Encrypted browser backup/restore test passed: after decrypting and restoring the source snapshot, the historical allocation is recomputed from restored Fuel purchases and Work daily-distance facts with the same amount and purchase revisions.
- Added a canonical shared fixture at `android/app/src/androidTest/assets/fuel-historical-projection-v1.json`. Both the TypeScript browser projection regression and new Android Room test consume these exact Fuel purchase and Work daily-distance envelopes. The Room test also exports, clears, restores and re-reads the persisted records before checking source revisions and shift-event provenance.
- The shared-fixture Room parity regression was added at commit `30168c632a69483affb2dde4bacdcb732e4c5250`. Its CI result is not yet available; do not mark Room parity or Phase 2 complete until that exact head passes all six required jobs.
- Physical phone testing remains deferred to the agreed final stage.


## Final Phase 2 verification — 2026-12-06

- Exact-head CI run #47582143758 passed all six required jobs on `ecfecff777976fe739cba70587102d7b018bd3e7`: architecture, web/rendered browser acceptance, Android Room, cross-platform encrypted backup restore, production geocoder verification, and integrated regression gate.
- The shared canonical Fuel + Work fixture passed in both the TypeScript projection test and Android Room parity test. The Room test now includes the valid Vehicle-owned record referenced by each Fuel purchase, exports the snapshot, clears Room, restores it, and verifies the same source envelopes/provenance.
- The prior Android failure `business_expense_vehicle_not_found` was caused by an incomplete test backup graph. The test setup was corrected; production relationship validation was not relaxed.
- Historical correction/reversal/retry, interval maturation, exact odometer overlap, personal-gap exclusion, Maintenance independence, rendered Full-Cost readiness and encrypted browser restore recomputation remain covered by the automated suite.
- Phase 2 automated acceptance is complete. Physical phone testing remains deferred to the agreed final stage and is not claimed as CI-verified.
- PR #116 remains draft and unmerged. Phase 3 remains paused pending explicit Phase 2 closeout authorization.


## Current repository-state reconciliation — 2026-12-09

This addendum supersedes the historical statements above that PR #116 remains draft/unmerged or that its merge/phase closeout is still pending.

- PR #116 is **closed and merged** at merge commit 3f014e616b816356d6fc975d671e2c4c9e4714ec. Its 16-file change set includes the historical interval-to-daily-kilometre allocation projection, Full-Cost integration, browser/Room parity, backup recomputation and the corresponding tests/fixture.
- PR #116 head 9f9a7c368d5b42ab9727aa94054c19b2f6598a3c passed all six required CI jobs in run #47583590255: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore and Integrated regression.
- The earlier exact implementation/fixture run #47582143758 on ecfecff777976fe739cba70587102d7b018bd3e7 also passed all six jobs and proves the detailed acceptance described in this plan. The later PR-head run validates the submitted PR head.
- The Phase 2 automated Fuel historical maturation acceptance is therefore merged and complete. Physical phone/OEM testing remains a separate deferred manual gate; it does not mean Fuel historical maturation itself is still deferred.
- This does not close distinct Fuel GPS evidence requirements: WPR-0074 still has an Android automatic retry-count mismatch (worker MAX_RETRIES=1 versus the five-retry owner contract), and WPR-0100 records the missing Fuel-screen GPS/geocoding status readback. Those are separate from the historical interval allocation completed by PR #116.
