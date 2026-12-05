# Fuel Historical Maturation and Automatic Backfill — Implementation Plan

**Status:** Phase 2 implementation started; source-evidence mapping complete.
**Parent:** PR #115 — Calculation readiness contract and implementation guardrails.
**Branch:** `feature/fuel-historical-maturation`
**Scope:** Complete the explicitly deferred Phase 2 Fuel historical maturation/backfill slice. Do not redesign Performance or Admin UI.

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
| First checkpoint establishes baseline only | Pending | Pending | Pending |
| Open interval remains building/incomplete, not zero | Pending | Pending | Pending |
| First completed interval backfills eligible confirmed business km | Pending | Pending | Pending |
| Partial refills and closing full refill included; opening baseline excluded | Existing interval calculation; integration pending | Pending | Pending |
| Dates outside measured evidence interval remain withheld | Pending | Pending | Pending |
| Corrections/reversals/retries recompute deterministically with provenance | Pending | Pending | Pending |
| Fuel failure remains isolated from Maintenance and unrelated costs | Existing source isolation; integration pending | Pending | Pending |
| Browser–Android/Room parity and backup/restore | Pending | Pending | Pending |
| Rendered Full-Cost/Performance historical values and readiness | Pending | Pending | Pending |

Physical phone testing remains deferred to the agreed final stage.
