# Fuel Operational-Day Accounting Amendment

**Status:** Owner-approved accounting rules, implementation amendment.
**Applies to:** Fuel Entry, full-tank interval calculations, historical Full-Cost Fuel allocation, and prospective Fuel cost-rate history.
**Boundary:** This amendment does not make Fuel Entry part of Driver Work, shifts, or trips.

## 1. Three independent concepts

1. **Fuel Entry is timestamp-based.** Preserve the immutable UTC purchase instant and the Asia/Kolkata calendar date derived from it.
2. **Fuel measurement is interval-based.** Full-tank checkpoints delimit a measurement interval; intervening partial purchases and the closing full refill contribute spend and quantity. The opening baseline purchase does not.
3. **Daily cost allocation is operational-day-based.** Use the Work operational date with its 04:00 Asia/Kolkata boundary. Do not rewrite the source purchase calendar date to achieve this.

A purchase may occur before, during, or after a shift, during an active trip, while Offline, or on a non-working day. Fuel has no shift/trip ownership and must not gate Driver Work. Integration is limited to explicit odometer evidence and downstream calculations.

## 2. Normal historical interval allocation

For every completed full-to-full interval:

- Allocate its measured cost only to eligible confirmed business kilometres after the opening full-tank checkpoint and through the closing checkpoint.
- Never allocate that interval's cost to kilometres driven before its opening checkpoint.
- Intersect the interval's odometer range with confirmed Work odometer segments.
- Distribute cost across the operational days containing eligible kilometres in proportion to those kilometres. Do not charge the whole interval to its closing day.
- Do not create a daily cost for a non-working day with no eligible business kilometres.
- Preserve source purchase revisions, Work daily-distance records, shift-event provenance, and correction lineage.
- Withhold unsupported allocations when distance evidence is incomplete, overlapping, or ambiguous.

The existing interval-to-daily-distance projection is the canonical approach and must be preserved.

## 3. First-use bootstrap exception

The first completed full-tank interval establishes the initial average Fuel cost per kilometre. For first-time app use only, apply that initial average to eligible confirmed business kilometres driven before the first recorded Fuel purchase, within the supported odometer-history boundary.

This is a one-time bootstrap exception:
- It must not be applied to later intervals.
- Bootstrap kilometres must not overlap the first ordinary interval's post-opening kilometres.
- Only complete, allocated Work distance segments with valid timestamps and odometer evidence may be included.
- A shift segment crossing the first-purchase instant cannot be split unless authoritative intra-shift odometer/time evidence exists.
- If the first completed interval or the pre-baseline distance evidence is unavailable, withhold the bootstrap allocation rather than inventing a rate or distance.
- Keep the baseline purchase and first interval sources in allocation provenance.

## 4. Prospective rate effectiveness

The prospective weighted-average Fuel rate is rebuilt from completed intervals. Its completion date for effectiveness is the operational date derived from the closing checkpoint's actual timestamp, not the purchase calendar date.

The rate becomes effective from the next operational date after interval completion. This remains true if that next operational date is a non-working day; do not delay effectiveness until the driver next works. When eligible business kilometres resume, the already-effective rate applies.

Historical interval allocations and prospective rate application must remain disjoint so that the same kilometres are never charged twice.

## 5. Non-working days

Fuel purchases and full-tank checkpoints remain valid on non-working days. An interval may span any number of working and non-working days. Non-working days with no eligible business kilometres receive no daily allocation, but do not pause measurement or delay prospective rate effectiveness.

## 6. Acceptance requirements

Tests must prove:
- calendar date and 04:00 operational date remain distinct around midnight and the exact 04:00 boundary;
- prospective rates take effect on the next operational date, including when interval completion is before 04:00;
- same-operational-day completions across calendar midnight are grouped consistently;
- normal interval allocation covers only post-opening kilometres;
- interval costs are distributed across eligible operational days;
- first-use bootstrap covers supported pre-first-purchase kilometres exactly once;
- bootstrap and normal interval allocations do not overlap;
- incomplete intervals and unsupported odometer evidence do not produce fabricated costs;
- non-working days receive no artificial daily cost and do not delay rate effectiveness;
- corrections rebuild affected dates and preserve provenance;
- Fuel source failures remain isolated from Driver Work and Maintenance.

## 7. Acceptance evidence map

The automated acceptance suite is organized as follows:

- Operational-date boundaries, midnight grouping, and non-working-day rate effectiveness: `tests/fuel-operational-day-rate-history.test.ts`.
- Multi-day proportional allocation, no-work-day omission, and no duplicate odometer coverage across consecutive intervals: `tests/fuel-historical-allocation-acceptance.test.ts`.
- First-use bootstrap, source provenance, and withholding when the first interval is incomplete: `tests/fuel-first-use-bootstrap-allocation.test.ts`.
- Corrected Fuel purchase revision rebuilding affected Full-Cost dates without changing Maintenance: `tests/full-cost-breakeven-fuel-service-integration.test.ts`.
- Browser–Room shared historical projection fixture: `tests/full-cost-breakeven-fuel-room-parity.test.ts` and `android/app/src/androidTest/assets/fuel-historical-projection-v1.json`.
- Offline persistence/reopen and correction-preserving encrypted backup/restore: `tests/business-expenses-offline.test.ts` and `tests/business-expenses-backup.test.ts`.
- Shared semantic backup calculation parity after restore: `tests/semantic-backup-lifecycle-fixture-calculations.test.ts` and `tests/semantic-backup-lifecycle-fixture.test.ts`.

These files define the intended evidence coverage; a test passing locally or in an earlier run does not replace verification on the final PR head. The slice remains open until the current final-head CI and required cross-platform jobs complete successfully.
