# Trip-financial continuation and recovery contract

## Purpose

A submitted Cancellation Fee or completed-trip Fare closes that trip's financial obligation; it does not itself change the current Work projection. If a shift is still active and all other gates are clear, Work remains in the ready stage (`shift_active`) and the swipe bar shows **Going to pickup**. If the driver has already ended the shift while Fare is pending, Work remains Offline (`idle`) after Fare submission; do not reopen the ended shift or show Going to pickup. The next shift requires a separate manual Start shift. In either case, the driver must manually swipe Going to pickup to create the next trip.

Submitting either financial form must never create, queue, retry, or resume a `trip_create`. It must not change the Work projection or fabricate a Work event. This is a deliberate driver-controlled transition, not an automatic continuation.

## Durable financial hand-off

The financial obligation and its continuation/audit record are persisted atomically in Browser/IndexedDB and Android/Room. The record preserves its source obligation, source Work event, trip identity, idempotency identity, and submission provenance. Replaying a successful form submission must not duplicate the financial record or continuation record.

A pending continuation record means the financial hand-off was saved. It is not permission to create the next trip. New code must not interpret a pending record as an instruction to dispatch `trip_create`.

## Manual next-trip transition

- Financial submission never changes the current driver workflow projection. With an active shift, the driver remains `shift_active` (subject to a pending 04:00 boundary or other business gate). If the shift was ended while Fare remained pending, submission leaves Work `idle`; it must not resurrect the ended shift.
- A pending completed-trip Fare blocks creation of another trip, but it does not by itself block manual End Shift/Offline. The Fare obligation remains durable after shift end and must be submitted before a new trip can be created. Submitting it after shift end closes only the financial obligation; it does not reopen that shift.
- A pending Cancellation Fee blocks both creation of another trip and manual End Shift/Offline. The cancelled trip must have its mandatory fee obligation submitted (₹0 is valid) before either action is accepted.
- The only next-trip creation path is the driver's explicit **Going to pickup** swipe.
- The swipe dispatches one normal workflow-version-2 `trip_create` with a fresh transition timestamp and fresh event-scoped GPS evidence.
- The committed event and state projection move Work to `going_to_pickup`.
- Duplicate gestures, replay, process death, or Browser/Room races must not create duplicate trips.
- A GPS/permission/evidence-sidecar failure does not roll back the committed business state and never creates a synthetic trip. A business transaction failure leaves the prior business state unchanged and its intent recoverable.
- A completed-trip Fare obligation must be resolved before a new `trip_create`; it does not block manual `shift_end`. A cancellation-fee obligation must be resolved before either `trip_create` or `shift_end`. These are distinct gates and must not be collapsed into a generic “pending financial form blocks all actions” rule.

## Backward-compatible recovery

An older app version may have committed a continuation-linked `trip_create` but crashed before acknowledging its continuation record. Recovery may acknowledge that already-committed event after validating its event type, version, and identity. It must not resume an uncommitted old continuation attempt or create a new trip automatically.

Uncommitted legacy continuation attempts remain durable for diagnosis/reconciliation. They are not automatically retried. A manual driver swipe is required to start a new trip under the current contract.

## Restore validation

Backups must validate continuation identity and source obligation/event linkage. A completed legacy continuation must reference its matching committed workflow-version-2 `trip_create`. Pending financial hand-off records are valid and remain pending after restore; restore never synthesizes a Work event.

Cross-platform canonical comparison normalizes runtime-local envelope source and creation/update timestamps for continuation records while preserving their business identity, source links, status, event IDs, and all other semantic fields.

## Regression coverage

Cover both Fare and Cancellation Fee submission, no synthetic `trip_create`, manual swipe as the only next-trip path, idempotent form replay, legacy acknowledgement, interrupted attempts, GPS-sidecar failure, and Browser/Room backup/restore parity. Prove pending Fare blocks `trip_create` but permits manual `shift_end`; after Fare is submitted with the shift still active, the state remains `shift_active`; after Fare is submitted following shift end, the state remains `idle` and the ended shift is not reopened. Prove pending Cancellation Fee blocks both `trip_create` and `shift_end`; test zero-valued submissions as valid completed obligations.
