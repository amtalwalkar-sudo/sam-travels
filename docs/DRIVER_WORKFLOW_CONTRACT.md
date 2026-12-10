# Driver Workflow and Business Rules Contract

Status: product workflow decisions approved for documentation; implementation and acceptance are tracked separately.
Scope: the Sam Travels single-driver Work/Shift and Trip/Log Book workflow, including the shared PWA/native Android overlay experience, odometer capture, and trip financial entry.
Authority: this contract owns the driver workflow's product semantics. It supplements, and does not replace, the architecture, feature, transaction/recovery, persistence, Android, GPS/time, security, and UI/UX contracts referenced below.

## 1. Product boundary and governing principles

- Sam Travels is a single-driver digital logbook and business application. The driver manually records shifts and trips. This is not a ride-dispatch, passenger-booking, fleet-management, or multi-driver system. Admin may maintain bounded Driver profiles and Driver-to-Vehicle assignment history as approved setup records; these do not create fleet dispatch or multiple concurrent driver workflows.
- The driver workflow has one domain-owned state machine and one application command pipeline. The PWA and native Android overlay are two presentation surfaces over that same workflow.
- Business rules, validation, calculations, event identity, persistence, and recovery belong to domain/application capabilities. Forms and UI components collect input and render state; they do not own business rules or persistence.
- Core driver operations work offline. Local PWA/overlay synchronization does not use Dropbox or another cloud service.
- Work automatically uses the single configured active Driver and single active Vehicle; no manual driver/vehicle picker or Admin-person setup is part of normal driver operation. Startup/readiness must validate the operating configuration before enabling Start Shift: exactly one active Driver, exactly one active Vehicle and one valid active compatibility assignment. Missing configuration must show the specific setup requirement; duplicate/ambiguous active records must fail closed with a specific recoverable data-integrity message. Never silently choose one record or enable a shift that will fail later at commit.
- Persisted state and immutable event history are authoritative. Screen memory, gesture animations, timers, overlay instances, and WebView instances are disposable.
- All money is stored in integer minor units with explicit currency (initially INR); display formatting must not change stored values.

## 2. Shift lifecycle

### Start shift

- The driver manually switches from Offline to Online to start a shift.
- A shift cannot start until the driver has entered and confirmed the required shift-start odometer reading.
- Shift start records its actual transition timestamp and creates its own event-scoped GPS evidence record under `gps-event-fix-v1`.
- The validated business transition and its event/state/projection/outbox commit are authoritative independently of GPS acquisition. GPS evidence is a separately persisted sidecar with its own `pending`, `verified`, or `failed` status; it is not a prerequisite for committing the business transition.
- The driver UI must distinguish **action recorded** from **location evidence pending/verified/needs attention**. It must never claim GPS verification before the evidence sidecar is durably verified.
- A pending or failed GPS sidecar does not roll back an already committed business event and does not, by itself, block a later business transition. Existing domain guards (active ride, financial obligations, odometer requirements, 04:00 boundary, stale revisions and unresolved business intents) continue to govern which later actions are valid.
- A failed evidence capture remains linked to the original event and retains its original transition timestamp and failure reason. A later fix may be accepted only if it passes the original event-time evidence policy; a fix outside the original 30-second window cannot be relabelled as proof of the original event location.
- Overlay visibility follows the committed Work business state, not whether the independent GPS sidecar has finished.

### Active shift and going Offline

- One logical shift may contain multiple manually created trips.
- The driver may go Offline at any time except while a ride is active (after Start ride and before End ride).
- A trip created in Going to pickup is a real trip. Before a driver manually ends the shift while that trip is still in pickup approach, the driver must select Cancel trip and complete/save the required cancellation-fee entry. The cancellation fee is mandatory, and an explicitly entered fee of ₹0 is valid. A trip must never be silently abandoned, deleted, or treated as completed.
- After a trip is cancelled and its mandatory cancellation-fee entry is saved, the driver remains Online and may create another trip or manually go Offline.
- **04:00 logical-shift boundary:** At 04:00 Asia/Kolkata, the system detects and durably marks the boundary as due. It does not silently close the outgoing shift or create the incoming shift without the driver's required shared odometer confirmation. The driver remains in one continuous Online session; no Offline/Online toggle is required or represented.
- Trips created before 04:00 remain assigned to the previous logical shift; trips created at or after 04:00 belong to the new logical shift. A trip already in progress at 04:00 remains wholly assigned to the shift in which it was created; never split a trip across shifts.
- The due boundary is durable, uniquely identified, idempotent and recoverable if the app is closed, stopped or offline. Once the driver confirms the shared odometer reading, one atomic `shift_rotate` commits the outgoing logical-shift end and incoming logical-shift start. Retries must create exactly one rotation and no duplicate boundary or daily-distance contribution.
- The 04:00 boundary confirmation is one shared odometer reading: it closes the outgoing logical shift and starts the incoming logical shift at the same value. If the driver edits the prefilled reading upwards, the increase since the outgoing shift's start reading is business distance for the outgoing operational day; it is not personal distance. The confirmed value becomes the incoming shift's starting baseline. Keep the confirmation pending until it can be safely presented.
- Do not interrupt an active trip with an odometer pop-up. If no trip is active at 04:00, present the confirmation. If a trip is in pickup approach, wait until it is cancelled and its mandatory Cancellation Fee is saved. If a ride is active, wait until End ride and the Fare form are saved. Then present the odometer confirmation. Until the boundary is confirmed, block new trip creation and manual End Shift; keep the Online session active throughout.
- A manually ended shift records its actual transition timestamp and its own event-scoped GPS evidence. Its required shift-end odometer reading must be entered before it can end.
- A shift-end command must not be committed while an actual ride remains active or while a pickup-approach trip has not been cancelled and its mandatory cancellation-fee entry remains unsaved.
- A pending completed-trip Fare does not block manual End Shift/Offline. The shift-end event preserves the still-pending Fare obligation for later completion.
- A driver must not start a subsequent shift while any required Fare from a previous shift remains outstanding. This is a shift-start prerequisite as well as a next-trip prerequisite. Submitting the final outstanding Fare only makes the driver eligible; it never starts a shift automatically.
- The same outstanding-Fare prerequisite applies to 04:00 rotation: rotation must remain deferred until all required Fare obligations from the outgoing shift are successfully submitted. A boundary rotation must never bypass the manual shift-start financial prerequisite.
- A pending Cancellation Fee blocks both manual End Shift/Offline and creation of another trip. An explicitly submitted fee of ₹0 is a valid closeout.

### Shift duration presentation

- Shift duration is derived from persisted shift-start and shift-end instants and includes time while the app is backgrounded, stopped, or the phone is powered off, subject to the clock-integrity limitations in the GPS/time contract.
- Do not show a prominent continuously running shift timer on the driver-facing Work screen.
- Show the total elapsed shift duration when the driver goes Offline and after the shift has ended.
- This is a presentation decision only. It does not remove durable timestamps, interval calculations, recovery, or reporting of shift duration.

## 3. Trip lifecycle

### Manual trip creation and pickup approach

- The driver manually creates each trip. Never create trips automatically from GPS, motion, elapsed time, or shift state.
- Creating a trip immediately creates the trip record and enters the pickup-approach state `GOING_TO_PICKUP`.
- Trip creation records its own event ID and actual timestamp, and creates its own independent event-scoped GPS evidence sidecar. It starts the pickup-approach duration when the business transition commits; GPS verification is tracked separately.
- Trip creation and Start ride are distinct business events. Do not collapse them into one generic trip-start event.
- Do not require a separate pickup-arrival confirmation or create a pickup-arrival event. The driver can proceed to Start ride or Cancel ride when ready.
- The driver-facing state-aware bottom swipe bar is positioned immediately above the bottom navigation and presents the current action stage. Its state-to-action labels and event mapping are defined by `contracts/driver-swipe-presentation-v1.json`; this mapping is presentation metadata, not a second workflow state machine. The domain/application workflow remains authoritative and validates each command against the latest committed state and revision. The interaction contract defines left-to-right completion, intent travel, one-action-per-gesture, cancellation/reset, pending feedback, and accessibility semantics. PWA and native overlay adapters may use different platform gesture controls but must preserve those semantics:
  1. **Going to pickup** — a trip exists and its approach interval is open.
  2. **Start trip** — the next valid actions are Start ride or Cancel ride; this is an action/presentation stage, not a separate pickup-arrival business event.
  3. **End trip** — a ride is active and End ride is the valid completion action.
- Do not put a map on the Work screen. Keep the screen focused on the current state, required action, and relevant information.

### Start ride

- Start ride is a separate explicit driver action from trip creation.
- It records its own actual timestamp and independent event-scoped GPS evidence sidecar, closes the pickup-approach interval, and starts the ride-duration interval when the business transition commits.
- Once the ride is active, the driver cannot go Offline or end the shift until the ride is ended.
- The ride duration is derived from the persisted Start ride and End ride instants.

### Cancel ride

- Cancel ride is permitted only before Start ride, while the trip is in pickup approach / ready-to-start.
- Cancellation records a distinct cancellation event and actual timestamp, and creates an independent GPS evidence sidecar for the cancellation location.
- Cancellation closes the pickup-approach interval and closes that trip as cancelled. It does not create a replacement trip.
- After cancellation, the shift remains Online and the driver may manually create another trip or go Offline.
- A cancelled trip must not later accrue ride duration unless a new trip is explicitly created.

### End ride

- End ride records its own actual timestamp and independent event-scoped GPS evidence sidecar, closes the ride-duration interval, and ends the active ride when the business transition commits.
- Ending a ride does not end the shift. The driver remains Online.
- After the End ride transition is durably recorded, the required Fare-entry workflow is presented. Ride completion and financial finalization are distinct states; the trip must not be represented as financially finalized while required Fare data is missing.
- Preserve a pending financial-entry state across navigation, app restart, WebView recreation, and recovery. Do not lose the ended ride or ask the driver to recreate it.

## 4. Odometer rules

The additive v2 implementation and daily-distance projection are specified by [Work/Shift Odometer and Daily Business-Kilometre Contract](WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md). That contract supplements the product rules below and defines the persisted command/event/projection shape and acceptance gates.

### Shift-start reading

- Require an odometer reading at every shift start and every shift end.
- On the first-ever shift start, the field is empty. Do not invent, estimate, or prefill a default reading.
- On subsequent shifts, prefill the new shift-start field with the previous confirmed shift-end reading. The driver may edit it.
- The driver must confirm the start reading before the shift can start.
- A normal shift-start reading cannot be lower than the previous confirmed odometer reading. Block it and direct the user to the controlled correction process; never silently accept or rewrite a lower value.
- If the driver raises the prefilled start reading, immediately show the calculated personal kilometres before shift confirmation. The value is provisional until the start reading is confirmed, then it becomes part of the shift record.

### Shift-end reading and distance

- Require a shift-end odometer reading before the shift can end.
- The latest successfully saved/confirmed odometer reading remains visible on the Work screen in every driver state: Offline, shift-start entry, Online, pickup approach, active ride, between trips, and shift-end entry.
- Display only the latest confirmed/saved reading, never an unsaved form value.
- **Personal km** = current shift-start reading minus the previous confirmed shift-end reading. This is shown immediately when an edited start reading makes it calculable; it remains provisional until start confirmation.
- On the first-ever shift, when no previous shift-end reading exists, show personal kilometres as **“Not available (first shift)”**. Do not display zero or ask the driver to estimate/enter a value manually.
- **Business km** = shift-end reading minus shift-start reading for that shift.
- Odometer readings and distance belong to the shift record, not to individual trip fare entries.
- Do not infer distance from GPS or use GPS distance as a substitute for the odometer calculation.

### Controlled corrections

- A lower-than-previous confirmed start reading is not a normal edit. It requires a separate controlled correction path.
- A correction must preserve the original reading and record the corrected reading, correction timestamp, and reason. It must be auditable; never overwrite the original value silently.
- Corrections follow the [Forgiving Data Entry and Historical Correction Contract](FORGIVING_DATA_ENTRY_AND_HISTORICAL_CORRECTION_CONTRACT.md) and the [Transaction and Recovery Contract](TRANSACTION_AND_RECOVERY_CONTRACT.md). The correction path must preserve the original odometer reading and apply the same append-only, attributable, idempotent semantics as other submitted business facts.

## 5. Fare, toll, parking, and trip financial finalization

### Fare

- For a completed ride, Fare is required before the trip can be financially finalized.
- An empty Fare means “not entered” and blocks financial finalization.
- An explicitly entered Fare of ₹0 is valid (for example, a complimentary ride). Zero must not be treated as missing.
- Present the Fare entry after the End ride business event has been durably recorded and the ride-duration interval has been closed. GPS evidence status is independent and must not delay the Fare workflow.
- Keep the ended ride and its pending Fare state durable if the user leaves the form or the app is interrupted.
- A pending Fare does not prevent manual End Shift. If the driver ends the shift before submitting Fare, the Fare obligation remains available while Work is Offline. Submitting it later closes the financial obligation only; it must not reopen the ended shift, synthesize a new shift, or create a trip. A subsequent shift requires the driver's explicit Start shift action.
- If the shift is still active when Fare is submitted, Work remains `shift_active` subject to any pending 04:00 boundary or other valid workflow gate; the driver must still manually swipe Going to pickup to create another trip.

### Toll and parking

- Toll and Parking are separate optional amounts; neither is required when no amount applies.
- Keep Toll and Parking in collapsed/expandable sections rather than permanently displaying all fields.
- For each amount entered, independently require a payer selection: **Driver** or **Customer**.
- If no amount is entered for a category, payer selection is not required.
- The same amount and payer rules apply in the PWA and native overlay.

### Financial meaning

- **Customer charge** = Fare + customer-paid Toll + customer-paid Parking.
- **Driver expenses** = driver-paid Toll + driver-paid Parking.
- **Net Trip Earnings (before fuel)** = Fare − driver-paid Toll − driver-paid Parking.
- Customer-paid Toll/Parking are pass-through amounts. They increase the customer charge but are neither driver income nor driver expenses.
- Fuel and other operating expenses are not subtracted in this trip-level calculation; later Performance calculations may define their own approved rules.
- Cancellation fees are separate financial entries for cancelled trips. A cancellation-fee entry is mandatory after Cancel ride, and an explicitly entered fee of ₹0 is valid. Cancelled-trip financial entry has no Toll or Parking fields. Do not merge a cancellation fee into Fare.

### Examples

| Entry | Customer charge | Driver expenses | Net Trip Earnings (before fuel) |
|---|---:|---:|---:|
| Fare ₹2,520; driver Toll ₹320; driver Parking ₹250 | ₹2,520 | ₹570 | ₹1,950 |
| Fare ₹1,850; customer Toll ₹320 | ₹2,170 | ₹0 | ₹1,850 |
| Fare ₹0; no Toll/Parking | ₹0 | ₹0 | ₹0 |

- Financial values may be changed while the linked obligation is an unsubmitted working draft. Once Fare/Toll/Parking or Cancellation Fee is submitted as a business record, it is immutable and must not be edited or deleted. A post-submission mistake is corrected only through the append-only historical-correction model: preserve the original obligation and Work event; append a correction linked to the exact source record/revision; require an attributable authorised actor and reason; use stable correction identity and chain revision for idempotency/concurrency; and derive the current business view from the original plus its valid correction chain. The existing `TripFinancialCorrectionServiceV1` defines the allowed trip-financial fields and validates the complete corrected Fare/Toll/Parking or Cancellation Fee record. The correction interaction must be a separate correction action, never an ordinary edit of the submitted form. It must show the original/current value, proposed replacement and required reason before submission, then expose the corrected projection and audit history. PWA, Capacitor WebView and native overlay must preserve equivalent semantics. Backup/restore and downstream financial read models must retain correction lineage. Presentation-level acceptance remains a separate gate; do not claim it is complete solely because the domain service exists.

## 6. Shared PWA and native Android overlay workflow

The PWA and native Android overlay are two presentation surfaces over the same driver workflow, not separate applications or state machines. They use the same versioned commands, domain transition policy, validation, calculations, durable records, pending/finalization states, and authoritative repository boundary. On installed Android, Room is authoritative; browser-only PWA operation uses the corresponding IndexedDB adapter.

The overlay's complete product and platform behaviour—including availability and permission, shift-controlled visibility, supported actions, swipe parity, dragging the expanded overlay to minimize, upward-swipe minimization, draggable and left/right dockable bubble, tap-to-restore, financial/cancellation form parity, lifecycle recovery, accessibility, and acceptance tests—is defined only by [DRIVER_OVERLAY_CONTRACT.md](DRIVER_OVERLAY_CONTRACT.md). That document is the single normative authority for overlay-specific behaviour. Do not restate or introduce a competing overlay interaction contract here.

Driver business semantics remain owned by this contract: the PWA controls shift start/end; overlay actions use the same driver commands and use cases; pending financial work remains durable and recoverable; and no overlay presentation action changes business state. The overlay contract supplements these rules without changing shift, trip, odometer, or financial meaning.

## 7. Operational date

- The operational-day and logical-shift boundary is **04:00 Asia/Kolkata local time**, not midnight.
- Persist each event's actual timestamp; never alter or round event time to fit an operational date or shift.
- Assign a trip's operational date and logical-shift ID when the trip is created. Both remain fixed for the lifetime of the trip, even if the trip crosses 04:00.
- Example: a trip created at 03:50 and ended at 04:20 belongs to the previous operational day and previous logical shift. A trip created at 04:00 or later belongs to the new operational day and new logical shift.
- At 04:00, mark the logical-shift boundary due while retaining one continuous Online session. Commit the old shift end and new shift identity only through the driver's confirmed `shift_rotate` action with the shared odometer reading; do not synthesize an Offline/Online cycle.
- An active trip at the boundary remains assigned to its creation shift. Defer the new shift's odometer confirmation until the current trip workflow is safely resolved: after cancellation and save of the mandatory cancellation-fee entry, or after Fare save for a completed ride. If no trip is active, show the confirmation at the boundary.
- Prefill the 04:00 boundary confirmation with the last confirmed odometer reading. This is the shared outgoing-end/incoming-start reading: any upward edit is included in the outgoing shift's business-kilometre delta and is not classified as personal kilometres. Do not show the prompt while the driver is in an active ride. Personal kilometres are calculated separately at a subsequent manually initiated shift start, from the previous confirmed shift-end reading to the new shift-start reading.
- Store UTC instants and the relevant local date/time-zone context; use the existing `Asia/Kolkata` timezone contract for boundary interpretation.

## 8. Timing, GPS, and durability integration

- Every driver transition creates a distinct event-scoped GPS evidence sidecar for shift start, shift end, trip creation/Going to pickup, Start ride, End ride, and Cancel ride. A trip-creation fix must never be reused as Start ride evidence.
- New Driver-event evidence uses the immutable policy identifier `gps-event-fix-v2`: horizontal accuracy no worse than 50 metres and an actual fix timestamp no more than 120 seconds from the original immutable transition timestamp. The policy validates the fix's actual timestamp; it is not a promise that every environment can obtain a compliant fix.
- Historical Driver sidecars tagged `gps-event-fix-v1` retain their original 30-second window and are never relabelled. Fuel purchase evidence remains a separate 30-second policy. Recovery, retry scheduling, reactivation, verification and UI eligibility must use the sidecar's stored policy version rather than infer a policy from the event type.
- New Driver-event capture is bounded to 12 provider acquisition attempts within the same original 120-second window. The attempt count is durable across worker/process recovery; a thirteenth provider request is not permitted. Execution deferrals before a provider request do not consume an attempt.
- Business event/state/projection/outbox commitment and GPS sidecar acquisition/verification are separate durable operations. GPS acquisition failure must not erase, roll back, or duplicate a committed business action. UI and diagnostics must report business-event status and evidence status separately.
- A retry may verify evidence only while the original event-time window remains valid. After expiry, preserve the failure/needs-attention status and original timestamps; do not use a later fix as proof of the original event location.
- Keep non-blocking gestures, durable intents, atomic business transitions, idempotency, ordered business commands, independent evidence recovery and outbox rules.
- Persist state interval boundaries and derive pickup approach, ride, and shift durations from their persisted instants. Cancellation closes the approach interval; End ride closes the ride interval.
- The Work screen must not display a prominent live shift timer, but duration calculations and historical reporting remain required. See the shift-duration presentation decision in Section 2.
- No continuous GPS tracking is permitted between these user-triggered events.

## 9. Decisions and explicitly open product work

The following driver-workflow decisions are resolved and normative:
1. A pending completed-trip Fare blocks creation of another trip, but does **not** by itself block manually ending the shift. The driver may go Offline with the Fare obligation still pending; the obligation remains durable and must be completed before another trip can be created.
2. A pending Cancellation Fee blocks both creation of another trip and manual End Shift. An explicitly submitted fee of ₹0 is valid and closes the obligation.
3. Submitted trip-financial records use append-only corrections; ordinary in-place edits are prohibited. The domain correction service and shared correction model exist. The correction presentation and cross-surface acceptance evidence remain separately tracked.
4. GPS evidence is independent of business-event commitment. Pending/failed GPS evidence does not undo a recorded transition or independently block a later valid business action; evidence status must remain visible and truthful.

The following product questions remain open and must not be guessed:
- Historical odometer corrections are append-only and belong in the Timeline section/screen. Preserve each original reading and source event; append the corrected reading, actor, timestamp, reason and recalculation lineage. Recalculate all affected derived shift distances and daily totals deterministically without rewriting historical source events.
- A configurable odometer-difference warning is required at 400 km above the previous confirmed reading. The warning is advisory only: it must not prevent a legitimate reading from being saved. The 400 km threshold is configuration, not a hard limit; persist the warning and its acknowledgement with the relevant validation/audit record.
- The final visual interaction details for trip-financial correction (placement, navigation and confirmation layout). The required semantic flow and data-integrity rules are defined above; presentation acceptance is still required.

Historical odometer correction and the 400 km advisory warning are approved product rules. Their Timeline presentation and end-to-end acceptance must be completed within Driver Workflow; no unrelated screen redesign is implied.

## 10. Contract ownership and acceptance

- This contract owns the driver workflow's product rules and state semantics, including automatic 04:00 logical-shift rotation and deferred odometer confirmation.
- `DRIVER_OVERLAY_CONTRACT.md` is the single authority for overlay-specific behaviour and duties. `ANDROID_NATIVE_CONTRACT.md` owns cross-cutting Android/Room/bridge/platform guarantees; this document owns driver business semantics and points to the overlay contract for presentation and lifecycle behaviour.
- `LOCATION_AND_STATE_TIMING_CONTRACT.md` owns GPS evidence, timestamp integrity, duration derivation, and timer recovery; this document identifies the distinct driver events that require that evidence.
- `FEATURE_MODULE_CONTRACT.md` owns feature boundaries, public entry points, calculation ownership, forms as adapters, and add-on isolation.
- `TRANSACTION_AND_RECOVERY_CONTRACT.md`, persistence, backup, security, and lifecycle contracts remain authoritative for their existing guarantees.
- The UI/UX and application shell presentation contract owns presentation architecture and visual/component standards; it does not override these business rules.
- Approval of this contract documents product requirements only. It does not claim that every listed behavior is implemented, tested, or accepted on a physical phone.


## 3A. Versioned trip lifecycle implementation contract

New PWA and Android commands use workflowVersion: 2 and the distinct sequence:

- shift_start captures the immutable Work-selected Driver, active assignment and Vehicle context.
- trip_create creates the trip immediately and enters going_to_pickup; it copies the active shift ID, Driver, assignment, Vehicle and operational date into the trip snapshot.
- start_ride is a separate action from going_to_pickup and enters trip_active.
- end_ride closes a ride and returns to shift_active.
- cancel_ride closes a pickup-stage trip and returns to shift_active.
- A new trip requires a new trip_create. No pickup-arrival event is introduced.

The work:selected-driver reference is Work-owned. Driver profile, assignment history and Vehicle remain Admin/Vehicle-owned. Selection is locked for the full active shift. Browser IndexedDB and Android Room validate and commit the same snapshots atomically with the event, state, intent and outbox.

Existing v1 trip_start, trip_end and ride_cancel events and pending intents remain readable with their original semantics. They are never reinterpreted as v2 events; missing historical snapshots are never invented. The detailed field contract, transaction boundary and parity tests are defined in WORK_DRIVER_TRIP_SNAPSHOT_INTEGRATION_CONTRACT.md.


## 11. Driver workflow acceptance sequence and release boundary

The Driver workflow is being closed in controlled stages. The current automated implementation head `1bfa92278f6c1472c470d9ac2053e0e127b05efb` passed all six required CI jobs and the separate Android Driver GPS acceptance workflow on 2026-12-10. These are automated Browser/Android-emulator, Room, backup/restore and integration results; they are not physical-device acceptance.

Physical Android phone/OEM acceptance is intentionally deferred until WP-08 and all related pull requests are completed and merged. Do not use the present automated green result to start phone acceptance early, and do not treat the deferral as a product requirement being waived. After the merge boundary, run the documented Driver workflow checklist on the target physical device and record device/OEM, app build, OS version, test conditions, outcomes and defects.

After physical-device acceptance, perform a dedicated Driver-screen UI polish pass against the approved Driver workflow, overlay and mobile UX contracts. UI polish must not change business rules, persistence ownership, GPS policy or acceptance semantics without an explicit contract update and regression coverage. Only after the Driver-screen pass should work move to other screens, using their owning documentation and acceptance matrices as the implementation authority.

Until those later stages are complete, WP-07 remains open for release/physical acceptance even though its current automated gates are green. Keep WP-08 sequencing and PR merge authorization governed by the project roadmap; this contract does not itself authorize a merge.