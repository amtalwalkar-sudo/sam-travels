# PR #107 Operational Truth Acceptance Audit

**Audited head:** c3549a04cba9dfa211b3262109aa98288a02a3eb  
**PR:** #107 — Operational Truth: Work distance, trip facts, and offline conflict recovery  
**Disposition:** Not yet acceptance-complete. Keep draft and unmerged.

This audit separates implemented behavior from remaining acceptance evidence. A green CI run is necessary but does not by itself satisfy every contract item.

## 1. Operational distance and Work/Shift engine

**Status: Implemented in the current branch; retain regression coverage.**

Evidence in the branch:
- Versioned TypeScript and Kotlin distance rules consume the same `contracts/work-distance-rules-v1.json` fixtures.
- Browser and Room validate shift-start odometer gaps and shift-end business distance through the shared rule contracts.
- Daily projections distinguish allocated business kilometres from unallocated boundary distance.
- Backup validation reconciles marked v2 projections against source shift events while preserving legacy backups.
- The contract documents the 04:00 Asia/Kolkata boundary, personal inter-shift gaps, and active-trip deferral.

Acceptance checks to keep explicit:
- Boundary rotation is deferred while a trip is active.
- Pending boundary kilometres never enter confirmed totals or Maintenance accrual.
- A confirmed rotation closes and opens shifts at the same odometer reading.
- Duplicate completion/replay cannot add a second daily contribution.
- Restore/rebuild yields the same source-linked daily projection.

## 2. Trip lifecycle and financial facts

**Status: Core implementation exists; cross-platform source-reconciliation evidence is incomplete.**

Evidence in the branch:
- The shared operational-truth fixture covers v2 trip transition acceptance/rejection and Kotlin consumes the same transition rows.
- Trip creation snapshots shift, driver, assignment, vehicle, and operational date in `tripContext`.
- Browser and Room create completed-trip or cancellation-fee obligations as part of the terminal-event transaction.
- Existing services support submitted financial facts, stable operation IDs, CAS/revision conflict handling, and append-only corrections.
- Existing history projection preserves unmatched and overlapping lifecycle events as needs-attention rather than silently dropping them.

Remaining acceptance work:
1. Add shared, language-neutral financial-fact fixtures consumed by TypeScript and Kotlin tests.
2. Prove completed financial facts link to the exact trip and matching `end_ride` event; cancellation fees link to the exact cancellation event.
3. Prove v2 trip attribution is immutable from creation through financial submission, correction, backup, and restore.
4. Cover retry/replay, conflicting operation identity, invalid source links, and broken/stale correction chains on both platforms.
5. Verify rebuilt history and submitted-financial projections exclude unresolved or mismatched source facts.

Do not fabricate context for legacy records. Preserve them as unresolved legacy history where the source evidence is absent.

## 3. Offline synchronization, conflict resolution, and recovery

**Status: Local durability and fail-closed classification exist; conflict evidence retention and cross-replica authority remain gaps/boundaries.**

Evidence in the branch:
- Both platforms classify exact replay, identity reuse, stale revision, competing revision, and accept outcomes.
- Intents are persisted before GPS acquisition.
- Event, state, intent status, and outbox writes are committed within the platform transaction.
- The outbox is at-least-once with durable acknowledgement; consumers must deduplicate by event ID.
- Startup/retry recovery respects the original GPS evidence window and fails stale or expired intents closed.
- The contract explicitly prohibits last-write-wins.

Remaining acceptance work:
1. **Implemented on this branch; CI verification pending:** rejected stale/competing/identity-conflict commands are now persisted as append-only conflict evidence in browser records and Room before the enqueue error is returned.
2. Browser and Room tests now verify competing-command evidence survives database restart. Still add backup/restore reconciliation coverage and prove conflict evidence cannot mutate source events or projections.
3. Prove consumer-side event-ID deduplication for the Work-to-Log Book delivery path, including crash-after-consumer-success/before-ack redelivery.
4. Exercise interrupted completion and outbox replay/recovery on both platforms against the same fixtures.
5. Define the explicit resolution record/provenance contract for human or deterministic conflict resolution before any unresolved fact can re-enter financial projections.

**Multi-device boundary:** Local IndexedDB and Room transactions cannot establish a global order between independently writable installations. No server/shared synchronization authority is present in this PR's implementation. The safe current behavior is to reject stale/competing revisions and fail closed. Do not claim global multi-device synchronization until a shared authority/protocol is implemented and tested.

## Exit criteria for PR #107

- All three sections above have implementation evidence and required cross-platform tests.
- Conflict evidence is durable and restorable.
- Financial facts are proven to reconcile to immutable terminal events and immutable trip attribution.
- Outbox consumer idempotency is demonstrated, not merely assumed in comments.
- Required CI gates pass on the final PR head.
- Physical-device testing remains a separate acceptance gate and must not be reported as covered by CI.

PR #107 remains draft and unmerged until these exit criteria are met.
