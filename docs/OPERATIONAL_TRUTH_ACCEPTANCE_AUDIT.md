# PR #107 Operational Truth Acceptance Audit

**Audited head:** eee93d175baecd8014e5a236cff454b9fede4143  
**PR:** #107 — Operational Truth: Work distance, trip facts, and offline conflict recovery  
**Disposition at audit time:** Local single-installation engine implementation was covered by shared contracts and cross-platform tests. PR #107 was subsequently merged; the final post-merge main CI run #5533 passed. Physical-device acceptance remains separately deferred and is not implied by CI.

This audit supersedes the earlier audit at c3549a04cba9dfa211b3262109aa98288a02a3eb. It distinguishes local operational guarantees from multi-device synchronization, which this PR does not implement.

## 1. Work/Shift distance engine

**Status: Implemented; browser/Room parity and restore validation are covered.**

Evidence:
- TypeScript and Kotlin consume `contracts/work-distance-rules-v1.json`.
- The versioned operational-truth fixture covers transition and conflict decisions on both platforms.
- Shift-start odometer gaps are personal kilometres; shift-end distance is derived from confirmed odometer readings.
- 04:00 Asia/Kolkata rotation is deferred during an active trip; a confirmed rotation uses one boundary odometer reading for both shifts.
- Crossing-boundary kilometres remain unallocated until confirmation and are excluded from confirmed daily totals and Maintenance accrual.
- Daily projections retain source event IDs and are validated against immutable shift events during backup/restore.
- Maintenance accrual is connected to the confirmed daily-distance flow and is idempotent by operational day/rate snapshot.

Required regression coverage includes active-trip deferral, duplicate completion, personal-gap allocation, pending-distance exclusion, and source-linked restore/rebuild.

## 2. Trip lifecycle and attribution engine

**Status: Implemented; shared lifecycle parity and source-history rebuild are covered.**

Evidence:
- Browser and Android consume the same versioned operational transition fixture.
- New trips snapshot shift, driver, assignment, vehicle, and operational date at creation.
- Lifecycle history is rebuilt from immutable, revision-ordered source events; malformed, overlapping, unmatched, and contradictory events remain needs-attention rather than being guessed away.
- Later driver/vehicle selection changes do not rewrite the trip's creation-time context.
- Backup validation and source-link fixtures verify that financial obligations reconcile to the exact trip and terminal event.

Legacy events without sufficient attribution remain unresolved; no missing context is fabricated.

## 3. Trip financial facts and correction engine

**Status: Implemented; TypeScript/Kotlin conformance and backup/correction coverage are present.**

Evidence:
- Both platforms consume `contracts/trip-financial-facts-v1.json` for completed-trip values, cancellation fees, and safe integer-paise boundaries.
- Both platforms consume `contracts/trip-financial-source-link-v1.json` for completed and cancelled terminal-event linkage, trip identity, attribution mismatch, and unresolved legacy cases.
- Completed facts link to the matching `end_ride`; cancellation-fee obligations link to the matching cancellation event.
- Submission uses stable operation identity; identity reuse with a different payload fails closed.
- Corrections are append-only, revision-linked, reasoned records. Browser backup/restore tests retain the original submission and correction projection; Android restore validation checks source linkage and correction integrity.
- Reporting consumes validated submitted facts, not drafts or unresolved source links.

## 4. Offline command, conflict, and recovery engine

**Status: Local single-installation guarantees implemented; cross-platform durability and replay coverage present.**

Evidence:
- Intents are persisted before GPS acquisition. Event, state, intent status, and outbox writes use the platform's atomic transaction boundary.
- Recovery preserves the original transition/GPS evidence window and fails stale or expired intents closed.
- Outbox delivery is at-least-once. The Work coordinator wires the durable consumer receipt into the Log Book integration; downstream effects must remain idempotent across a crash before receipt commit.
- Duplicate event IDs and command/idempotency identity reuse are rejected or treated as exact replay; stale and competing commands are not resolved by last-write-wins.
- Rejected-command conflict evidence is append-only and survives browser backup/restore and Room backup replacement/database reopen. The regression tests also assert that restoring evidence does not add source events or alter the accepted state projection.
- Transaction fault-injection tests cover event, state, intent, and outbox write failures and restart recovery.

**Multi-device boundary:** IndexedDB and Room can serialize only within their own local stores. This PR has no shared synchronization authority and does not claim global ordering or automatic reconciliation between independently writable devices. Cross-device synchronization requires a separately designed authority/protocol and its own acceptance suite.

## PIN-free Admin decision

The approved single-driver/single-admin/single-vehicle deployment is PIN-free end to end. Role and person attribution remain; Admin activation and correction authority do not use a PIN. Startup removes the obsolete Admin PIN credential. The device OS lock is the current access boundary; a future multi-user deployment requires a separately approved authentication design.

## Final acceptance gates

- The four local engines have shared contracts, TypeScript/Kotlin conformance coverage, and the backup/recovery evidence described above.
- PR #107 merged at `ce251a053caf4e7dc1489612bdb7a7d52e2b0140`; post-merge main CI run [#5533](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46310297796) completed successfully. This verifies only the jobs executed by that run.
- Physical-device testing (especially GPS, 04:00 active-trip deferral, process death/restart, and Room restore) remains a separate manual acceptance gate. Automated CI must not be reported as physical-device verification.
- PR #107 is merged. Physical-device/OEM testing remains a separate manual acceptance item and must not be reported as passed by CI.
