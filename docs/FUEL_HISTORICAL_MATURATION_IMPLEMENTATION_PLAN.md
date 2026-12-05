# Fuel Historical Maturation and Automatic Backfill — Implementation Plan

**Status:** Historical interval-to-daily projection and Full-Cost integration committed; exact-head CI passed on `484dd4d6ffa2d2601e10418e9a597f6af3d71ba2` (run #47568994621, all six required jobs). Rendered screens, expanded correction/reversal coverage, Room parity and backup/restore evidence remain pending.
**Parent:** PR #115 — Calculation readiness contract and implementation guardrails.
**Branch:** `feature/fuel-historical-maturation`
**Repository phase:** Phase 3 (Fuel historical maturation/backfill), following the Phase 2 calculation-readiness and source-isolation closeout in PR #115. The numbered implementation sequence below is local to this plan and does not redefine repository phase numbering. Do not redesign Performance or Admin UI.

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
| Corrections/reversals/retries recompute deterministically with provenance | Derived projection rebuilds from corrected purchase revisions and Work source snapshot | Correction/retry regression added; reversal/odometer/Work correction cases pending | Pending |
| Fuel failure remains isolated from Maintenance and unrelated costs | Fuel projection catches its own calculation failures; Maintenance remains a separate subsequent projection | Existing source-isolation tests plus new integration coverage pending CI | Pending |
| Browser–Android/Room parity and backup/restore | Existing source schemas retained; projection parity work pending | Pending | Pending |
| Rendered Full-Cost/Performance historical values and readiness | Full-Cost service integration committed | Pending | Pending |

Physical phone testing remains deferred to the agreed final stage.
\n\n## Implementation notes (current branch head)\n\n- `projectFuelHistoricalDailyAllocationsV1` derives daily Fuel cost from completed intervals and confirmed Work shift segments. It intersects odometer ranges, validates shift/checkpoint timestamp order, excludes opening-baseline spend and personal gaps, and withholds a date unless every confirmed business kilometre is covered exactly once.\n- Full-Cost consumes the historical projection before the existing prospective rate timeline. Fuel projection exceptions are converted to Fuel-only incomplete readiness so Maintenance processing can continue.\n- Source purchase revisions, correction references, Work daily-record revision and immutable shift event IDs are carried into Full-Cost provenance. No daily allocation is persisted as a second authority.\n- Current automated tests cover exact overlap, partial-day withholding, open intervals, unallocated Work distance, corrected purchase revision/retry determinism and personal-gap exclusion. The complete required CI suite passed on exact head `484dd4d6ffa2d2601e10418e9a597f6af3d71ba2` (run #47568994621).\n- Rendered Full-Cost/Performance verification, Android Room parity, encrypted backup/restore and the remaining correction/reversal cases are still pending.\n