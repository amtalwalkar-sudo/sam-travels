# Trip-financial continuation and recovery contract

## Purpose

A submitted Cancellation Fee or completed-trip Fare is the durable hand-off point for creating the driver's next real Work trip. The financial submission must not itself fabricate a trip, change Work state, or rewrite an earlier Work event. The hand-off is represented by a durable continuation record that Browser/IndexedDB and Android/Room interpret identically.

## Durable record

The record ID is `work:trip-financial-continuation:<tripId>`. Its data is schema version 1 and contains:

- `kind: "trip_financial_continuation"`
- `continuationId`, `tripId`
- `sourceKind`: `cancellation_fee` or `completed_ride_financials`
- `sourceObligationId`, `sourceEventId`
- `status`: `pending`, `attempting`, or `completed`
- `createdAt`, `updatedAt`
- For an attempt: `attemptEventId`, `attemptTransitionAt`
- For completion: `completedEventId`, `completedAt`
- Optional diagnostic `reason`

The continuation identity is stable for the trip. A Work event ID is unique to one attempt and changes only when an earlier attempt cannot be resumed. The source obligation and source event remain immutable references.

## Atomic financial submission

- Browser: the submitted financial obligation and the initial pending continuation are reserved in one IndexedDB `compareAndSetMany` transaction. A collision or revision conflict leaves the obligation unsubmitted.
- Android: the financial obligation, form working copy and initial pending continuation are written in one Room transaction. A failure to reserve the continuation rolls back the financial submission and form-copy status.
- An idempotent replay of a successful submission returns the same submitted obligation and continuation. It must not create a second continuation or a second trip.

## Work transition

A continuation may dispatch only while the current Work projection is `shift_active` and contains a valid current shift context. It creates a workflow-version-2 `trip_create` command. The normal Work completion contract resolves the current trip context and requires fresh, accepted GPS evidence.

The Work projection becomes `going_to_pickup` only after `trip_create` is committed. GPS, permission, missing-context, stale-revision or storage failures leave the Work state unchanged. No synthetic trip or backdated GPS evidence is permitted.

## Commit and acknowledgement boundary

The immutable Work event, updated Work projection, recorded intent and outbox entry are committed with the continuation acknowledgement in the same platform transaction:

- Dexie transaction: records + driver state + intent + event + outbox.
- Room transaction: records + driver state + intent + event + outbox.

The continuation becomes `completed` only when the matching attempt event is a committed `trip_create`. This makes a crash between Work event commit and acknowledgement a replay/reconciliation case, not a second-trip case.

## Recovery rules

1. A pending continuation with no attempt creates a new attempt only when Work is `shift_active`.
2. An attempt with a still-pending intent and a valid 30-second GPS evidence window resumes using the same event ID and original transition timestamp.
3. An attempt whose intent is missing, or whose GPS window has expired, is retired for recovery and replaced by a fresh event ID and fresh transition timestamp. The old GPS timestamp/fix is never reused.
4. If the matching `trip_create` event already exists, recovery acknowledges that event; it does not queue another trip.
5. If GPS/provider/permission is unavailable, the intent remains durable in `needs_attention` and the continuation remains uncompleted. It is user-retryable and must not spin in an automatic retry loop.
6. If Work is not `shift_active`, the continuation waits. Recovery never interrupts an active pickup/ride or creates overlapping trips.
7. Browser startup/focus recovery and native overlay startup/recovery use the same continuation schema, source linkage, event identity and GPS-window rules.

## Restore validation

A backup must reject a continuation whose identity does not match its trip, whose submitted source obligation/event does not match, or whose completed event is not the matching committed `trip_create`. Pending and attempting continuations remain recoverable after restore; no Work event is synthesized during restore.

## Regression coverage

The implementation is exercised for both Cancellation Fee and Fare submission, atomic reservation failure, duplicate/replayed recovery, process interruption before Work queueing, interruption after queueing, stale GPS-window replacement, commit/acknowledgement idempotency, unavailable GPS, non-`shift_active` waiting, and Browser/Room backup-reference parity.
