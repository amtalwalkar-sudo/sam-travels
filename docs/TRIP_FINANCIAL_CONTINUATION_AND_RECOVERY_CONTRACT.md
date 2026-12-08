# Trip-financial continuation and recovery contract

## Purpose

A submitted Cancellation Fee or completed-trip Fare closes that trip's financial obligation and returns Work to the ready stage (`shift_active`). The swipe bar must show **Going to pickup**. The driver must manually swipe that action to create the next trip and enter `going_to_pickup`.

Submitting either financial form must never create, queue, retry, or resume a `trip_create`. It must not change the Work projection or fabricate a Work event. This is a deliberate driver-controlled transition, not an automatic continuation.

## Durable financial hand-off

The financial obligation and its continuation/audit record are persisted atomically in Browser/IndexedDB and Android/Room. The record preserves its source obligation, source Work event, trip identity, idempotency identity, and submission provenance. Replaying a successful form submission must not duplicate the financial record or continuation record.

A pending continuation record means the financial hand-off was saved. It is not permission to create the next trip. New code must not interpret a pending record as an instruction to dispatch `trip_create`.

## Manual next-trip transition

- After Fare submission or Cancellation Fee submission, Work remains `shift_active`.
- A pending completed-trip Fare blocks creation of another trip, but it does not by itself block the driver's manual End Shift/Offline action. The Fare obligation remains durable and must be submitted before a new trip can be created.
- A pending Cancellation Fee blocks both creation of another trip and manual End Shift/Offline. The cancelled trip must have its mandatory fee obligation submitted (₹0 is valid) before either action is accepted.
- The only next-trip creation path is the driver's explicit **Going to pickup** swipe.
- The swipe dispatches one normal workflow-version-2 `trip_create` with a fresh transition timestamp and fresh event-scoped GPS evidence.
- The committed event and state projection move Work to `going_to_pickup`.
- Duplicate gestures, replay, process death, or Browser/Room races must not create duplicate trips.
- A pending GPS/permission/storage failure leaves Work in `shift_active`; it never creates a synthetic trip.
- A completed-trip Fare obligation must be resolved before a new `trip_create`; it does not block manual `shift_end`. A cancellation-fee obligation must be resolved before either `trip_create` or `shift_end`. These are distinct gates and must not be collapsed into a generic “pending financial form blocks all actions” rule.

## Backward-compatible recovery

An older app version may have committed a continuation-linked `trip_create` but crashed before acknowledging its continuation record. Recovery may acknowledge that already-committed event after validating its event type, version, and identity. It must not resume an uncommitted old continuation attempt or create a new trip automatically.

Uncommitted legacy continuation attempts remain durable for diagnosis/reconciliation. They are not automatically retried. A manual driver swipe is required to start a new trip under the current contract.

## Restore validation

Backups must validate continuation identity and source obligation/event linkage. A completed legacy continuation must reference its matching committed workflow-version-2 `trip_create`. Pending financial hand-off records are valid and remain pending after restore; restore never synthesizes a Work event.

Cross-platform canonical comparison normalizes runtime-local envelope source and creation/update timestamps for continuation records while preserving their business identity, source links, status, event IDs, and all other semantic fields.

## Regression coverage

Cover both Fare and Cancellation Fee submission, explicit return to `shift_active`, absence of an automatically queued `trip_create`, manual swipe as the only next-trip path, idempotent form replay, legacy already-committed acknowledgement, interrupted/uncommitted legacy attempts, unavailable GPS, and Browser/Room backup/restore parity. Explicitly prove that pending Fare blocks `trip_create` but permits manual `shift_end`, while pending Cancellation Fee blocks both; test zero-valued submissions as valid completed obligations.
