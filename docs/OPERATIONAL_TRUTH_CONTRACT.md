# Operational Truth Contract

**Version:** 1  
**Status:** Target contract for the Operational Truth implementation PR  
**Scope:** Work/Shift distance, Trip lifecycle and financial facts, and offline synchronization/conflict recovery  
**Platforms:** Browser/PWA and Capacitor/Android (Room)

This document defines the authoritative facts and invariants shared by every surface. Platform-specific repositories and transactions remain native to IndexedDB and Room. A platform implementation is conformant only when it produces the same accepted/rejected outcomes and the same rebuilt projections for the shared contract fixtures.

## 1. Authority model

1. Immutable, validated source events and explicitly submitted financial facts are authoritative. UI drafts, cached projections, GPS routes, map estimates, and derived totals are not.
2. A command is a request to append a fact. It becomes authoritative only after its complete transaction commits.
3. Projections are disposable read models. They must be rebuildable deterministically from their source facts and must never be used to invent missing source facts.
4. Browser and Android may use different databases and transaction APIs, but they must implement the same versioned domain rules and pass the same language-neutral conformance fixtures.
5. No last-write-wins policy is permitted for operational facts, trip state, odometer readings, or submitted trip financials.
6. Invalid, incomplete, contradictory, or unresolvable facts fail closed as needs-attention/conflict. They must not be silently coerced into zero, dropped, or overwritten.
7. All amounts use integer paise; all odometer readings and distance allocations use non-negative whole kilometres unless a later contract version explicitly changes precision.

## 2. Operational distance and Work/Shift engine

### 2.1 Source facts

- Work/Shift owns the authoritative shift start/end and 04:00 Asia/Kolkata rotation readings.
- A v2 shift start requires a confirmed odometer reading. The first shift has no inferred previous reading and no invented personal distance.
- On later starts, if the new reading exceeds the previous confirmed end, the exact gap is personal distance. It is never business distance. A lower reading is rejected.
- Shift business distance is exactly end odometer minus that shift's confirmed start odometer. Client-calculated values are revalidated at commit.
- GPS, trip route length, elapsed time, and map estimates are never substitutes for odometer readings.
- A shift start/end/rotation event, state update, daily contribution, and durable outbox intent must commit atomically in the platform repository.

### 2.2 Operational day and allocation

- The operational day is 04:00–03:59:59 Asia/Kolkata.
- A shift wholly within one operational day is allocated to that day.
- A shift crossing the boundary is pending until the boundary is explicitly confirmed with one odometer reading.
- An active trip defers rotation. The boundary must not interrupt the trip.
- Before confirmation, the crossing contribution remains unallocated and is excluded from confirmed daily totals and every downstream accrual.
- Confirmed rotation closes the outgoing shift and starts the incoming shift at the same odometer reading in one idempotent transaction.
- Inter-shift odometer gap is personal kilometres, not business kilometres.

### 2.3 Projection and consumers

- Daily distance is keyed by vehicle and operational date and retains immutable source-event references for every contribution.
- The confirmed total is the sum of allocated contributions only. Pending/unallocated distance is a separate bucket.
- A day is fully allocated only when every contribution is allocated, source links reconcile, and entry sums equal the published total.
- Rebuild must produce the same contribution identities, allocations, totals, and unresolved states from the same ordered source-event set.
- Maintenance accrual may consume only a fully allocated, source-reconciled daily business-kilometre total and the rate effective for that operational date. It must not consume personal or pending kilometres.

## 3. Trip lifecycle and trip financial facts

### 3.1 Lifecycle authority

- A trip belongs to exactly one active Work shift and snapshots the shift, driver, assignment, vehicle, and operational date at trip creation. Later selection changes must not rewrite that attribution.
- The lifecycle is event-driven. A trip's current status is a projection of its immutable lifecycle events, not a mutable UI flag.
- Supported terminal outcomes are completed and cancelled. Missing starts, duplicate starts, overlapping trips, illegal close events, or contradictory ordering produce needs-attention; they are not repaired by guessing.
- A trip cannot be created or started outside an active shift. A Work shift cannot end or rotate while a trip is active.
- The PWA and Android must agree on lifecycle transition acceptance, event identity, attribution snapshot, and deterministic history rebuild.
- Legacy lifecycle event shapes remain readable. New lifecycle events use the current versioned command/event contract; migrations must not fabricate event IDs, GPS, timestamps, or attribution.

### 3.2 Financial facts

- Trip financial facts are separate, explicitly submitted facts linked to the authoritative trip identity and its terminal lifecycle event.
- A completed trip financial record must reference the matching trip and end-ride event. A cancellation fee obligation must reference the cancellation event and remain pending until submitted or otherwise explicitly resolved.
- Draft financial form values are not facts and must not enter reporting, breakeven, or revenue calculations.
- Submitted fare, toll, toll payer, parking, parking payer, and cancellation-fee values are integer paise and validated before commit.
- A submitted financial record is idempotent by its stable operation identity. Repeating the same operation and payload returns the original result; reusing the identity with a different payload is a conflict.
- Corrections are append-only, attributable, reasoned, revision-linked records. They project over the original submitted fact without overwriting it. A broken or stale correction chain makes the fact unresolved.
- Reporting may consume only submitted, valid, correctly attributed financial facts. Missing legacy trip context remains unresolved; it must not inherit the currently selected driver or vehicle.

### 3.3 Rebuild and reconciliation

- Trip history is rebuilt from ordered immutable lifecycle events.
- Trip financial projections are rebuilt from the original submitted financial record plus its validated correction chain.
- Every financial fact must reconcile to one trip identity and the correct terminal event. Duplicate terminal facts, mismatched trip IDs, or missing source events fail closed.
- Browser and Android conformance tests must cover completed trips, cancellation before start, cancellation after start, duplicate/replayed events, overlapping trips, unmatched terminal events, financial submission retries, and correction-chain failures.

## 4. Offline synchronization, conflicts, and recovery

### 4.1 Durable command/event model

- Persist a command intent before requesting location or attempting an external integration.
- A committed source event is immutable and has a stable event ID, command ID, idempotency key, source revision, transition timestamp, commit timestamp, and actor attribution.
- Replaying the same event ID with the same canonical payload is idempotent. Reusing an event ID, command ID, or idempotency key with a different payload is an identity conflict.
- Integration delivery is at-least-once. Consumers deduplicate by event ID; an outbox acknowledgement is written only after consumer success.
- A crash between consumer success and acknowledgement may redeliver the event. It must never duplicate the consumer's business effect.

### 4.2 Conflict policy

- Expected state/revision is a precondition, not a hint. A stale command is not applied to a newer state.
- Conflicting state transitions are never resolved by timestamp order or last-write-wins.
- Identical event replays collapse to one fact. Different payloads under the same identity are hard conflicts.
- Distinct events that compete for the same prior revision or violate lifecycle/odometer invariants are retained as conflict evidence and require deterministic reconciliation or explicit review; they are not silently discarded.
- Independent facts may be accepted together only when their identities are distinct and their combined projection passes all domain invariants.
- Conflict resolution must identify the affected source events, the chosen resolution, the actor/reason when human action is required, and the resulting projection revision. Resolution is append-only and auditable.
- Until a conflict is resolved, affected projections are marked incomplete/needs-attention and excluded from Maintenance, revenue, and other financial calculations that require confirmed operational truth.

### 4.3 Recovery guarantees

- Startup recovery scans durable intents, committed events, outbox rows, and projections.
- A recorded intent must have exactly one matching source event and outbox identity. A committed event must not be re-applied as a new transition.
- Recoverable pending intents may resume only within the applicable evidence window and while their expected revision/state remains current. Expired or stale intents move to needs-attention; they are not silently rewritten.
- Outbox replay retries only unacknowledged events and remains idempotent.
- Projection rebuild is deterministic and repeatable. A rebuilt projection must match the original projection; a mismatch is a recovery failure.
- Backup/restore preserves source events, pending intents, outbox state, conflict evidence, correction chains, and source-linked projections. Restore validation reconciles them before accepting the restored operational state.

### 4.4 Multi-replica boundary

A local IndexedDB or Room transaction can serialize commands within that repository, but it cannot by itself establish a global order across independently writable installations. True multi-device conflict resolution therefore requires a shared synchronization authority/transport that assigns or validates a canonical event order (or an equivalent deterministic conflict protocol). Until that authority exists, the clients must fail closed on stale/competing revisions; they must not claim that local revision checks constitute cross-device synchronization.

## 5. Compatibility and migration

- Existing persisted records and event schemas remain readable.
- New required fields are introduced through an explicit schema/contract version and validated at the commit/restore boundary.
- No migration may fabricate odometer readings, trip starts/ends, GPS, driver/vehicle attribution, financial submissions, event ordering, or conflict resolutions.
- Legacy records that cannot satisfy the new source-link rules remain visible as unresolved legacy history and are excluded from calculations requiring confirmed facts.
- Storage schemas and platform transaction boundaries remain platform-specific unless a demonstrated invariant cannot be enforced safely without a migration.

## 6. Required conformance and acceptance gates

The same language-neutral fixtures must be consumed by TypeScript and Kotlin tests. At minimum they cover:

1. First shift baseline, personal odometer gap, shift delta, 04:00 boundary deferral, rotation, and pending-versus-confirmed daily totals.
2. Trip create/start/end/cancel transitions, illegal ordering, overlapping trips, attribution snapshots, and deterministic rebuild.
3. Completed-trip financial submission, cancellation-fee obligation/submission, idempotent retry, correction projection, and invalid source linkage.
4. Duplicate command/event replay, identity reuse with a different payload, stale revision, competing transitions, interrupted commit, outbox redelivery, and startup recovery.
5. Backup/restore source-event reconciliation and deterministic projection rebuild.
6. Maintenance and revenue consumers reject incomplete, conflicting, unallocated, or unreconciled source facts.
7. All required architecture, browser, Android, backup/restore, and integrated CI gates pass. Physical-device acceptance remains a separate release gate.

## 7. Implementation status (maintained by the PR)

- Work/Shift distance: existing browser and Room implementations, shared distance-rule fixtures, and source-event restore reconciliation are being consolidated under this contract.
- Trip lifecycle: event-driven history and lifecycle transitions already exist; the remaining work is to make lifecycle invariants and rebuild/reconciliation conformance explicit across both platforms.
- Trip financial facts: submitted obligations, cancellation-fee handling, and append-only correction services already exist; the remaining work is to bind them consistently to lifecycle source events and test parity/recovery.
- Offline recovery: durable intents, revision preconditions, local transactions, and at-least-once outbox replay already exist. This PR adds a deterministic command conflict classifier (exact replay, identity conflict, stale revision, competing revision, accept) and applies it at both browser and Room enqueue boundaries. Global multi-replica ordering/conflict resolution is not yet implemented; clients must fail closed until a shared authority/protocol is added.
