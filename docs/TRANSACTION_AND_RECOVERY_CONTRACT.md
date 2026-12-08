# Transaction and Recovery Contract

## Purpose and guarantees

This contract defines how Sam Travels accepts, persists, completes, publishes, and recovers a local business action when GPS, storage, the WebView, the native overlay, the Android process, or the device is interrupted. Overlay-specific visibility, gestures, minimize/bubble/restore behaviour, and presentation recovery are specified in [DRIVER_OVERLAY_CONTRACT.md](DRIVER_OVERLAY_CONTRACT.md); this document remains authoritative for the shared durable-intent, atomic-completion, idempotency, outbox, and crash-recovery guarantees.

The guarantee is **durable, ordered, idempotent recovery**, not magical exactly-once execution. Delivery and replay may occur more than once; stable identities and transactional deduplication ensure that one accepted business effect is applied at most once. No layer may claim an action is recorded before its authoritative local commit succeeds.

## Command identity and acceptance boundary

Every state-changing user action carries:
- A globally unique command ID and, for a driver transition, a stable event ID/idempotency key.
- A versioned command/event schema and origin surface (`pwa` or `native_overlay`).
- The original transition instant captured at gesture/command receipt, plus the applicable business-date/timezone context.
- The expected prior state and revision, used for ordered validation rather than blind overwrite.

The presentation acknowledges the gesture immediately and shows a pending state without waiting for GPS, storage, a bridge round trip, or network access. This is a **gesture acknowledgement only**.

The durable acceptance boundary is the successful commit of the pending command/intent to the runtime's authoritative database (Room on Android, IndexedDB in browser-only PWA). Enqueue uses background I/O and must be prompt. If this commit fails, show **not safely queued / needs attention**; do not claim the action is saved, recorded, or recoverable. Do not silently discard the failure or require an unbounded wait on the UI thread.

Once durably queued, the command must not be re-enqueued as a new action merely because the user repeats a gesture, a surface reloads, or a notification is redelivered. Resolve retries using the original command/event ID.

## Transaction boundaries

### 1. Durable intent transaction

Validate command shape and identity, then atomically persist:
- The pending command/transition intent and its stable IDs.
- Its immutable original transition timestamp, origin, schema version, and expected state/revision.
- Its lifecycle status and ordering metadata needed by the coordinator.

This transaction establishes recoverable work. It does not by itself mean the business transition is committed; GPS evidence has its own independent lifecycle.

### 2. Completion transaction

After the ordered coordinator validates the command, its expected state/revision, business invariants and required non-GPS inputs, atomically commit in the authoritative database:
- The accepted immutable business transition event, preserving its original transition timestamp.
- The initial event-specific GPS evidence sidecar with `pending` status (or `verified` only if a compliant fix is already available and validated); the sidecar is linked to the same immutable event ID and keeps fix time separate from transition time.
- The resulting authoritative state projection and next revision.
- The terminal business-intent status (`recorded`) and any durable outbox entries required for post-commit publication or follow-up.

GPS acquisition must not delay this business completion transaction. The committed event is a recorded business action, not a claim that GPS has already been verified.

### 2A. Independent GPS evidence transaction

After business completion, acquire the event-specific fix asynchronously within the original evidence window. Validate coordinate range, provider, accuracy and actual fix timestamp against the original transition timestamp and the named, versioned policy. In a separate authoritative transaction, update only the matching evidence sidecar from `pending` to `verified` with the actual fix, or to `failed` with a durable reason. Do not rewrite the immutable business event, transition timestamp, state projection, business revision, or original outbox entry. Evidence-sidecar failure never rolls back the business event and never creates a replacement event.

If a compliant fix is already available before the business completion transaction, it may be validated and stored as `verified` in that same transaction; this is an optimization, not a prerequisite. A command that does not require GPS has no GPS sidecar.

If the completion transaction fails, none of its writes may be exposed as committed. The previously committed pending intent remains available for retry/recovery. Never publish the new revision or mark the transition recorded on a failed/unknown commit.

### 3. Post-commit side effects

Bridge notifications, UI rendering, and other external side effects occur only after the authoritative commit. They are not part of the database transaction. Persist required follow-up work in a durable outbox in the same transaction as the business change; deliver it at least once and mark delivery only after the receiver acknowledges durable handling.

## Shared transaction lifecycle and projection authority

Every state-changing command follows one ordered lifecycle on both IndexedDB and Room:

1. **Validate** the versioned command/event envelope, original timestamp, allowed business transition, required business inputs and current state/revision. GPS evidence is not a precondition for the business transition commit.
2. **Resolve identity and ordering** using stable event ID, command ID, idempotency key, expected prior state and expected revision. An exact replay resolves to its durable prior outcome; reuse of an identity with a different payload is rejected; stale or competing commands do not overwrite newer state.
3. **Commit business data atomically**: immutable source event, initial GPS sidecar status, next state/revision, terminal intent status and durable outbox work share one database transaction. A failure at any write boundary exposes none of those completion writes as committed; the previously durable intent remains retryable.
4. **Verify GPS independently**: update only the sidecar after a compliant fix is durably obtained, or persist its failure reason. This does not mutate the event, business revision or original outbox entry.
5. **Rebuild derived projections** from committed source events and verified evidence where required. Timeline, trip-history, summaries and caches are read models only; they are not accepted as command input, are not a source of truth, and are reconstructible after process/database restart or restore.
6. **Acknowledge durable completion** only after the business transaction succeeds. Notifications and projection refreshes are post-commit effects; replay may repeat delivery but must not repeat the business effect.

Restore uses the same ordering discipline. Validate/decrypt the complete backup before mutation; capture a consistent pre-restore checkpoint; replace all registered participants atomically; read back and compare the committed dataset; and retain the checkpoint until verification is explicitly recorded. If the process stops after replacement but before verification, startup recovery rolls back the unverified restore from the checkpoint. If replacement transaction aborts before commit, the old dataset remains authoritative and no partial replacement is exposed.

Startup recovery is a process boundary, not a repeated read-side action. Browser runtime memoizes successful reconciliation for the current page process and retries after a failed recovery; a page reload starts a new recovery pass. Android uses one process-wide gate shared by the Backup plugin, DriverWorkflow plugin, generic Room record gateway, and native overlay service. No native Room-backed read/write, driver state/intent/event operation, or backup export/restore may pass the gate before checkpoint reconciliation succeeds. A successful restore in the current process is not mistaken for a process-death interruption by another plugin or service; if rollback itself fails, the gate is invalidated and operational access remains blocked until recovery succeeds. Before replacement, native restore also verifies that the snapshot/manifest revision matches the revision inside the authoritative driver-state record.

## Event-scoped GPS and interruption

- Only the six defined driver events request location: shift start, shift end, trip creation/Going to pickup, Start ride, End ride, and Cancel ride. The 04:00 system-derived boundary/confirmed `shift_rotate` does not request GPS. No continuous tracking, periodic polling, or background location listener is permitted between events.
- Each accepted GPS-required event owns one bounded fresh-fix request. Stop that request after success or recoverable timeout/failure.
- Keep the original transition instant immutable. Store the actual GPS fix instant separately.
- If the process/device stops after the business event commits but before a fix is durably verified, preserve the recorded event and its pending GPS sidecar; resume/retry only the sidecar when execution is available. Do not replay the business action. A later fix is evidence of the later fix time and is acceptable only inside the original 30-second evidence window; never backdate it or claim it proves the original location after expiry.
- If a fix was obtained in memory but the GPS-sidecar transaction did not commit, it is not durable evidence. Reacquire and validate a fresh fix while the original evidence window remains open; do not replay the already-committed business event.
- Never substitute stale last-known coordinates, merge fixes between rapid events, or associate one event's fix with another event.
- GPS acquisition and persistence run off the Android main/UI thread. Internet is not required for GNSS acquisition or local recovery.

## Ordered coordination and conflicts

One coordinator serializes state-changing commands against the latest durable state/revision. A command whose expected prior state/revision is stale must be revalidated; it is either accepted as a valid next transition or rejected/marked for attention with a clear reason. Do not use last-write-wins to resolve driver lifecycle conflicts.

For conflicting actions such as End Ride and Cancel Ride, only one valid transition may commit from a given prior state. The losing/stale command remains auditable and receives an explicit rejected/needs-attention outcome; it must not create a second or contradictory business transition.

Rapid distinct gestures retain distinct IDs and order. Duplicate delivery of the same ID is a no-op after the original outcome is known. Cross-surface notifications never initiate GPS; only the one accepted transition owns its event-specific acquisition.

## Outbox, inbox, and idempotent replay

- The outbox is written in the same authoritative transaction as the state change it announces.
- Each outbox message has a stable message ID, event/command reference, schema version, destination/capability, creation revision, and delivery state.
- Receivers maintain an inbox/deduplication record or equivalent idempotency boundary. Applying a message and recording its handled ID must be atomic in the receiver's store.
- Delivery is at-least-once. Retry after timeout or process death using the same message ID. A sender must not infer failure merely because an acknowledgement was lost.
- Notifications are hints, not state. On WebView/overlay attach or resume, query the authoritative latest revision and rebuild from it; deduplicate notifications by event ID/revision.
- Replay is ordered by the coordinator and safe to repeat. Replaying a completed event, inbox message, or outbox delivery must not duplicate a business record, state transition, payment, or revision.

This provides exactly-once **business effects through idempotency and transactions**, not an exactly-once transport guarantee.

## Lifecycle statuses and user feedback

Persist enough status to distinguish at least:
- `received`: gesture/command observed in the current presentation; not yet durable.
- `pending_persistence`: enqueue or completion persistence is in progress.
- `pending_location`: the durable business intent has not yet reached its business-event commit; it must be recovered through the ordered coordinator.
- `recorded`: the business event, state projection/revision, initial evidence-sidecar status and completion status committed durably. This does not imply GPS verification.
- GPS sidecar status is independently `pending`, `verified`, or `failed`; a failed sidecar does not change the business intent from `recorded`.
- `needs_attention`: a business-intent/transaction failure or an evidence-sidecar failure requires the corresponding recovery, permission action or review. The UI must identify which one failed.
- `rejected`: command was stale or invalid and did not change business state.

A status shown after restart must be reconstructed from durable data, not a volatile component flag. Explain separately whether the business action is safely queued/recorded and whether its GPS sidecar is pending/verified/failed. Never imply a pending business intent is a completed business record or a recorded action has verified GPS when its sidecar has not.

## Recovery sequence

On startup, WebView recreation, overlay reattachment, process recreation, or device reboot:
1. Open and validate the authoritative database and schema/migration state before presenting operational state.
2. Load the latest committed projection/revision and restore active shift/trip/approach state from durable transitions.
3. Scan durable pending intents, incomplete completion work, and undelivered outbox entries.
4. Re-submit pending commands to the ordered coordinator using their original IDs and timestamps; deduplicate already completed outcomes.
5. Resume eligible GPS acquisition only for recorded events whose evidence sidecar is still pending and only when the app/runtime can legally execute it. If Android defers execution (including force-stop or OEM restrictions), retain the sidecar and show the deferred/needs-attention reason; do not replay the business event.
6. Retry outbox delivery idempotently. Publish committed revisions only after reading/confirming the durable commit.
7. Reconcile each active surface from the latest durable revision; do not depend on notifications having been received while it was inactive.

Recovery must be non-destructive. Corruption, migration failure, or an unknown transaction outcome must preserve source data and enter an explicit recovery/review path. Never clear/recreate the database merely to make startup succeed.

## Failure-window policy

| Interruption point | Required outcome |
|---|---|
| Gesture acknowledged, before durable enqueue | Not safely queued; do not claim saved. Offer retry/review. |
| Pending business intent committed, before business completion | Recover the same intent and commit it only after current business state/revision and domain guards validate. |
| Business event commits, before GPS starts | Business action remains recorded with a pending evidence sidecar; recover only the sidecar. |
| GPS request interrupted or times out | Keep the business event recorded and mark/retry its evidence sidecar under the bounded original-window policy. |
| Fix obtained, before evidence-sidecar commit | Treat the in-memory fix as non-durable; preserve the recorded event and reacquire a fresh fix only while its original evidence window remains open. |
| Completion transaction commits, before notification | Business event remains recorded; replay outbox/notification without duplicating it. |
| Receiver commits, acknowledgement is lost | Redelivery is deduplicated by inbox/message ID. |
| WebView or overlay closes during work | Durable Room state remains authoritative; reattach by reading latest revision. |
| Database commit fails | Do not publish a committed revision; retain prior durable intent and surface failure. |
| Device is force-stopped or OS defers work | Preserve pending work; resume when the user reopens or Android permits execution. |

## Required failure-injection and acceptance tests

1. Kill the process before enqueue commit; verify the UI never claimed durable acceptance.
2. Fail the enqueue transaction; verify a clear not-safely-queued state and no business record.
3. Kill after intent commit but before GPS; reopen and verify the same event ID and original transition instant resume.
4. Interrupt GPS, revoke permission, return an invalid/stale fix, or time out; verify pending status and no fabricated coordinates.
5. Kill after GPS returns but before its evidence-sidecar transaction commits; verify the business event remains recorded, recovery reacquires evidence only while the original window remains open, and no business event/outbox is duplicated or backdated.
6. Fail each write in the business completion transaction; verify event, initial evidence-sidecar status, projection, revision, intent terminal status and outbox are all committed or none are exposed as committed. Separately fail GPS-sidecar verification writes and verify the business event/state/outbox remain unchanged while evidence stays pending/recoverable.
7. Kill immediately after completion commit but before notification; verify outbox replay updates both surfaces once.
8. Deliver duplicate commands, notifications, and outbox messages; verify no duplicate records, payments, state transitions, or revisions.
9. Race conflicting End Ride and Cancel Ride commands from PWA and overlay; verify one valid transition wins and the other is explicitly rejected/flagged.
10. Recreate WebView/overlay and reboot with pending work; verify authoritative state and pending statuses recover without internet.
11. Verify all GPS/database work is off the UI/main thread and no continuous/periodic location collection exists.
12. Exercise database corruption/migration failure; verify source preservation and a recoverable error path.
13. Inject failure at each event, state/revision, intent-status, and outbox write; verify transaction rollback on IndexedDB and Room.
14. Reopen each platform with a restore checkpoint in `checkpoint` or `restored_unverified`; verify startup recovery restores the pre-restore authoritative dataset and retains the checkpoint.
15. Rebuild Timeline and trip-history read models from authoritative events after restart and restore; verify no derived projection/cache is required to recover business state.

No test or release claim is satisfied by an emulator-only happy path; include deterministic automated transaction/failure-injection tests and physical-device Android validation for platform lifecycle behavior.
