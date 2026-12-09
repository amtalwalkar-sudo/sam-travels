# Driver Workflow Contract Reconciliation Log

**Purpose:** Durable working record for the driver-workflow contract reconciliation. This document exists to prevent decisions, discovered gaps, and verification status from being lost between implementation sessions.
**Branch:** `fix/driver-workflow-independent-gps` (PR #126; draft and unmerged).
**Audit starting code SHA:** `5b346b0a65d969d99d044a536af8d489af5b3345`.
**Current status:** The three initially identified contract conflicts, plus the 04:00 rotation contradiction and the cross-layer GPS transaction contradictions found during follow-on review, have been reconciled in the normative documents listed below. This is a documentation/contract checkpoint, not a declaration that the complete driver workflow is implemented or accepted.

## 1. Reconciled decisions

### 1.1 Business transition versus GPS evidence

**Decision:** A valid driver business action is committed through its authoritative local business transaction independently of GPS acquisition. Its GPS evidence is a separate durable sidecar linked by the same immutable event ID.

- Business event, state projection, relevant business projections and outbox are committed atomically according to the owning transaction contract.
- The evidence sidecar has its own `pending`, `verified`, or `failed` status. The sidecar is authoritative for current evidence status. The immutable event may retain the status snapshot observed when the event was committed; consumers must not treat that snapshot as the current sidecar status.
- The UI distinguishes gesture received, business action recorded, and GPS evidence pending/verified/failed. It must never label location verified before the sidecar is durably verified.
- GPS acquisition/evidence persistence failure does not roll back, duplicate, or block a later otherwise-valid business transition. Business rules still block invalid transitions for active rides, financial obligations, odometer requirements, 04:00 rotation, stale revisions and unresolved business intents.
- A failed business transaction is different: it must not advance the state; preserve the intent/needs-attention state and offer recovery.
- `gps-event-fix-v1` remains strict: accuracy <= 50 metres and fix time within 30 seconds of the original transition timestamp. After that original window expires, a later fix cannot be represented as proof of the original event location. Preserve original event/fix timestamps and the failure reason.
- No continuous GPS tracking is introduced.

**Source evidence inspected:** `DriverWorkflowService.dispatchBackground` commits the business event before starting background evidence completion; `DriverWorkflowStore.complete` explicitly commits an accepted command with GPS evidence pending when no fix is supplied; `location-evidence.ts` validates accuracy and timestamps; the Work coordinator publishes GPS to derived consumers only after the sidecar is durable.

**Existing test coverage identified (not rerun as part of this documentation update):**
- `tests/driver-workflow-gps-evidence.test.ts`: action commits while GPS is pending; invalid/missing/failed evidence does not erase the event; recovery does not duplicate event/outbox; derived consumers receive evidence only after sidecar commit.
- `tests/driver-workflow-parity.test.ts`: recovery window expiry and no event replay.
- Android: `DriverWorkflowGpsEvidenceTest.kt`, `DriverLocationCaptureWorkerAcceptanceTest.kt`, `DriverWorkflowProcessRestartTest.kt`, `DriverWorkflowConflictEvidenceTest.kt`.

### 1.2 Pending Fare versus pending Cancellation Fee

**Decision:**
- Pending completed-trip Fare blocks creation of another trip. It does **not** by itself block the driver from manually ending the shift/going Offline. The Fare obligation remains durable after shift end and must be submitted before a new trip can be created.
- Pending Cancellation Fee blocks both creation of another trip and manual End Shift/Offline. An explicitly submitted ₹0 fee is valid and closes the obligation.
- Financial submission never automatically creates the next trip. Only the driver's explicit Going to pickup action creates `trip_create`.

**Source evidence inspected:** `driver-form-workflow-gate.ts` has separate progression and shift-end guards; Android `DriverWorkflowFinancialGuards.kt` applies cancellation-fee prerequisites to shift end and trip-financial prerequisites to trip creation/rotation; `DriverWorkflowFinancialGuards.kt` does not apply the pending-Fare guard to manual shift end.

**Existing test coverage identified (not rerun as part of this documentation update):**
- `tests/driver-form-workflow-gate.test.ts`: pending Fare blocks progression but permits End Shift; pending Cancellation Fee blocks End Shift.
- `tests/driver-workflow-v2.test.ts`: pending Fare prevents a new trip; cancellation-fee obligation prevents shift end; zero fee closes the obligation.
- `tests/trip-financial-continuation-recovery.test.ts`: continuation recovery does not synthesize a new trip.

### 1.3 Submitted trip-financial corrections

**Decision:** Submitted Fare, Toll, Parking and Cancellation Fee records remain immutable. Corrections are append-only, attributable, reasoned, revision-checked and linked to the exact source record. The current financial view is projected from the original plus its valid correction chain; the original Work event and trip context are not rewritten.

- The existing `TripFinancialCorrectionServiceV1` restricts correctable fields to Fare/Toll/Parking amounts and payer fields, or Cancellation Fee amount.
- Correction submissions require a reason and authorised actor; driver corrections are self-only, while Admin corrections require an active Admin role under the shared correction contract.
- Stable correction identity, expected target revision and expected chain revision prevent duplicate/stale competing corrections.
- Corrected values must pass the owning trip-financial validation as a complete set; downstream revenue projections must consume the corrected current view and retain correction provenance.
- The correction interaction is a distinct correction action, not reopening or editing the submitted form. Before submission it must show the original/current value, proposed replacement and required reason; after submission it must expose the corrected projection and audit history.
- The domain/service and focused TypeScript tests exist. This does **not** prove that the correction UI, native overlay parity, role/identity flows, Android persistence, encrypted backup/restore and all downstream consumers have complete acceptance evidence. Those remain open until verified.

**Source evidence inspected:** `packages/application/src/trip-financial-correction-service.ts`, `packages/application/src/historical-correction-service.ts`, `packages/domain/src/historical-correction.ts`, `tests/trip-financial-correction-service.test.ts`, and `docs/FORGIVING_DATA_ENTRY_AND_HISTORICAL_CORRECTION_CONTRACT.md`.

## 2. Normative documents updated in this reconciliation

- `docs/DRIVER_WORKFLOW_CONTRACT.md`: independent GPS sidecar semantics; pending Fare versus Cancellation Fee action gates; correction model and remaining product decisions.
- `docs/LOCATION_AND_STATE_TIMING_CONTRACT.md`: three distinct UI states; business commit versus GPS sidecar lifecycle; recovery/failure semantics; current evidence-status authority.
- `docs/TRIP_FINANCIAL_CONTINUATION_AND_RECOVERY_CONTRACT.md`: precise Fare/Cancellation Fee gates and regression requirements.
- `docs/DRIVER_LOCATION_RELIABILITY_IMPLEMENTATION.md`: implementation plan aligned with independent evidence commitment and the 30-second retry deadline (Android worker bounded to three attempts at approximately 10-second intervals).
- `docs/ANDROID_NATIVE_CONTRACT.md`: native Room transaction now commits the business event plus initial pending evidence sidecar before asynchronous GPS verification; removed its obsolete app-level Internet Access toggle in favour of the Network Access contract.
- `docs/LOCAL_PERSISTENCE_CONTRACT.md`: Browser/Room transaction boundary distinguishes initial evidence-sidecar persistence from later GPS verification.
- `docs/TRANSACTION_AND_RECOVERY_CONTRACT.md`: durable intent, business completion and independent evidence-sidecar transactions; recovery and failure-injection semantics updated.
- `docs/DRIVER_OVERLAY_CONTRACT.md`: overlay visibility follows committed shift business state, not GPS sidecar completion.
- `docs/WORK_DRIVE_MOBILE_UX_IMPLEMENTATION_CONTRACT.md`: covers Fare outstanding after shift end without reopening the ended shift.
- `docs/APPLICATION_WIDE_VISIBLE_CONTROL_INVENTORY_AND_FEEDBACK_MAP.md`: added a PR #126 amendment distinguishing current contract requirements from its historical PR #111 evidence baseline.
- `docs/CONTRACT_INDEX.md`: navigation to this living reconciliation log.

The driver workflow contract remains the owner of driver business semantics. The location contract owns GPS evidence/time semantics. The trip-financial continuation contract owns post-trip hand-off and next-trip rules. The shared historical-correction contract owns cross-feature correction safeguards.

## 3. Product decisions still open — do not guess

1. **Odometer correction impact:** whether correcting a historical odometer fact changes only its target shift or requires deterministic recalculation/review of subsequent shift-distance allocations. Preserve original readings and source lineage either way.
2. **Unusual odometer differences:** whether configurable warnings/review prompts are wanted and what thresholds should apply. Do not invent universal numeric limits; the forgiving-entry policy prefers warnings for unusual but potentially valid values unless a domain hard limit is approved.
3. **Correction presentation details:** final placement/navigation/confirmation layout for the trip-financial correction action. Semantic safeguards are specified; visual acceptance remains open.
4. **Starting a later shift with Fare still pending:** the current implementation allows `shift_start` while a previous completed-trip Fare remains outstanding. The product contract only settles next-trip blocking and manual End Shift; owner confirmation is required before treating later shift start as approved.

## 4. Cross-layer GPS consistency check

The first contract-only edits were not sufficient by themselves. The follow-on review found that the same old GPS-as-a-prerequisite rule also remained in the Android Native, Local Persistence, Transaction/Recovery and Driver Overlay contracts. Those were updated so the ownership chain now agrees:

1. The gesture is acknowledged immediately.
2. The authoritative store durably queues the command intent.
3. The business completion transaction validates business rules and atomically commits the event, state/revision, outbox, terminal intent status and initial GPS evidence sidecar status.
4. GPS acquisition/verification happens asynchronously and updates only the evidence sidecar.
5. Evidence failure never rolls back or duplicates the business event; recovery retries only the sidecar.
6. UI/overlay visibility follows the committed business state and displays evidence status separately.

The event's immutable initial `evidenceStatus` may remain `pending`; the sidecar is authoritative for current `pending/verified/failed` status. This distinction must be preserved by every consumer and presentation surface.

The Android Native contract also contained a stale in-app Internet Access master-toggle requirement. The Network Access contract and the owner's offline-first addendum explicitly reject that toggle. The Android Native contract now follows the shared rule: connectivity is environmental, optional network calls use the shared gateway, and local driver/GPS operations never wait for internet.

## 5. Additional financial continuity gap: Fare submitted after End Shift

The approved rule permits the driver to end a shift while a completed-trip Fare remains pending. That creates a valid state in which the Fare form is submitted after the originating shift has already ended.

**Contract correction:** Financial submission closes the financial obligation; it does not itself mutate the current Work state. If a shift is still active, Work remains `shift_active` (subject to the 04:00 boundary and other gates). If the shift has already ended, Work remains `idle`; submitting Fare must not reopen the ended shift, synthesize another shift, or display Going to pickup. The next shift requires an explicit Start shift.

**Source evidence:** `DriverWorkflowFinancialGuards.kt` and the PWA form gate allow manual End Shift with pending Fare while blocking new trip creation. `TripFinancialService` updates the financial obligation; it does not issue a shift_start or trip_create command. The pending form remains discoverable after the shift ends.

**Code/test status:** The continuation contract and Work/Drive UX contract now specify this conditional state behaviour. A regression test was added to `tests/driver-workflow-v2.test.ts` for End Ride → Fare pending → End Shift → submit Fare while idle, asserting the state/revision/event list remain unchanged and no synthetic trip is created. This test has not yet run on the latest head.

**Still open:** Current code permits a subsequent `shift_start` while a previous Fare remains pending. The product rule has not explicitly decided whether that should be allowed. It remains an owner decision; do not infer approval from implementation.

## 6. Required verification still outstanding

This reconciliation has not rerun tests or CI. Do not treat the document commits as test evidence.

- Verify current sidecar status is surfaced consistently in PWA, Capacitor WebView, Android overlay, Timeline and diagnostics; the immutable event's initial `evidenceStatus` must not masquerade as the latest sidecar status.
- Verify each of the six distinct GPS-required events independently: Shift start, Shift end, Trip creation, Start ride, End ride and Cancel ride.
- Verify GPS permission denied/revoked, location disabled, coarse-only/poor accuracy, timeout, storage failure, offline capture, process death, reboot, retry inside the 30-second window, and expiry after it. Verify no later fix is mislabeled as event-time proof.
- Verify a GPS failure does not block otherwise-valid workflow progression, while a business transaction failure does not advance state.
- Verify Fare-pending End Shift in Browser and Android/Room, including after restart and restore; verify Fare-pending new trip is blocked; verify Cancellation Fee blocks both; verify zero-valued submissions. Add the missing sequence: End Ride → Fare pending → End Shift → submit Fare while idle → assert state remains idle, ended shift remains ended and no trip/shift is synthesized.
- Verify trip-financial correction presentation and role checks on each supported surface; verify correction-chain backup/restore, source immutability, corrected downstream revenue/Performance read models and replay/idempotency.
- Verify historical odometer correction semantics once the open allocation decision is explicitly approved.
- Rerun the required CI gates on the exact final PR head after code/documentation changes. PR #126 must remain draft/unmerged until separately authorised. Physical-device testing remains a separate deferred gate and must not be represented as emulator evidence.

## 7. Additional contract inconsistency found during the follow-on audit: 04:00 rotation

The first source-to-contract pass found that the driver and GPS/time contracts described the 04:00 logical-shift rotation as automatic, while the detailed Work/Shift odometer contract and implementation require explicit driver odometer confirmation.

**Reconciled rule:** 04:00 automatically makes the boundary due; it does not silently commit a new logical shift. The driver confirms one shared odometer reading through the explicit `shift_rotate` action. That action atomically closes the outgoing logical shift at the exact 04:00 boundary instant and starts the incoming logical shift at that same reading. The actual confirmation/commit timestamp is retained separately. The driver remains Online continuously.

- If no trip is active at 04:00, present the confirmation.
- If pickup approach or a ride is active, defer the prompt until the trip is terminal and its required Cancellation Fee or Fare has been submitted.
- Until rotation is committed, block new trip creation and manual End Shift; do not interrupt an active trip or synthesize Offline/Online.
- The boundary instant is system-derived. The rotation is driver-confirmed. Do not fabricate GPS evidence for the boundary/rotation; the six actual driver-triggered shift/trip events retain their own GPS evidence.
- The implementation's `pendingBoundary` gate blocks both new-trip progression and manual shift end. The UI presents a boundary confirmation action.

**Source evidence inspected:** `DriverWorkflowPanel.tsx` displays “04:00 operational-day boundary reached” and the explicit “Confirm odometer and rotate shift” action; `driver-workflow.ts` derives the pending boundary and validates the `shift_rotate` command; `WorkDailyBusinessKilometreStore.kt` rejects rotation during an active trip and commits the outgoing contribution/incoming baseline; `tests/driver-workflow-v2.test.ts` covers exact boundary validation, active-trip deferral, Fare closeout and one-time rotation.

**Additional GPS audit finding and code correction:** Both Browser and Android completion paths were creating a GPS evidence sidecar for every workflow event, and Android overlay scheduled a location worker after every event. This incorrectly included `shift_rotate`. A shared event-type policy now requires GPS only for Shift start, Shift end, Trip creation, Start ride, End ride and Cancel ride (plus legacy aliases for old v1 commands); new `shift_rotate` writes have no GPS field, evidence status, sidecar or location worker. Browser and Room validation enforce this for new commits. Historical `shift_rotate` rows written by older builds remain readable and immutable; they are not deleted or rewritten.

**Code/test changes made:** `packages/domain/src/driver-workflow.ts`, `packages/storage-browser/src/driver-workflow.ts`, `packages/features/logbook/runtime.ts` (the Log Book consumer now accepts non-GPS `shift_rotate` while retaining validation for GPS-required events and historical evidence), Android `DriverTransitionPolicy.kt`, `DriverWorkflowContract.kt`, `DriverWorkflowStore.kt`, `LocationEvidenceStore.kt`, and `DriverOverlayService.kt`; regression coverage added/updated in `tests/driver-workflow-rotation.test.ts`, `tests/work-shift-rotate-logbook-integration.test.ts`, Android `DriverWorkflowV2Test.kt`, `DriverWorkflowCapacitorBridgeTest.kt`, and `DriverWorkflowContractTest.kt`. Tests assert no new GPS sidecar/evidence status is created for 04:00 rotation and preserve legacy read compatibility. These tests have not yet been run on the latest head.

**Normative documents updated:** `DRIVER_WORKFLOW_CONTRACT.md` and `LOCATION_AND_STATE_TIMING_CONTRACT.md`. The detailed odometer/rotation authority remains `WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md`.

## 8. Next audit sequence — after the reconciliations and follow-on findings

Do not declare the driver workflow complete after this checkpoint. Continue a source-to-contract audit in this order and append every finding/decision here before implementation:

1. App launch, authentication/driver identity, selected Driver/Vehicle, readiness and startup recovery.
2. Shift start, odometer, active shift, manual End Shift and 04:00 rotation.
3. Trip creation, pickup approach, Start Ride, End Ride and cancellation.
4. Fare/Toll/Parking/Cancellation Fee forms, payer validation, zero/empty semantics, drafts and continuation.
5. GPS evidence, reverse geocoding, Timeline enrichment and offline/background scheduling.
6. Swipe bar, all visible controls, form lifecycle, overlay minimize/dock/restore and accessibility.
7. Persistence transactions, idempotency, stale revisions, concurrent PWA/overlay actions, process death and reboot.
8. Driver/Vehicle snapshot integrity, operational dates, history, reports, downstream calculations and correction provenance.
9. Backup/restore, migrations, cross-runtime parity, security/privacy and diagnostics.
10. Per-component and per-layer ownership, dependencies, replaceability, tests, documentation and automated architecture guardrails.

For each audit item record: normative rule, owning source path/API, PWA path, Android path, persistence records/transaction, visible status/error/recovery, automated tests, backup/restore participation, documentation reference, and exact-head CI evidence. Mark an item complete only when all applicable evidence is present.

## 9. Additional startup/readiness gap found during source audit

The approved single-car/single-driver contract requires Work to use the sole active Driver and Vehicle automatically, and requires duplicate/ambiguous active records to produce a specific recoverable data-integrity issue. The driver workflow contract now repeats that requirement at the Start Shift boundary.

**Source finding:** `apps/web/src/main.tsx` runs `ensureSingleOperatorSetup`, but it returns silently whenever the count of active Drivers or Vehicles is not exactly one. `WorkApplicationRuntimeV1.initialize` then reads the existing Work-selected Driver record; `useDriverWorkspace` treats any selected Driver ID as `hasWorkDriverSelection`; and `DriverWorkflowPanel` can render an enabled Start Shift action from that boolean. A stale selected Driver record can therefore survive missing/duplicate operating configuration. The final shift-start domain validation may reject an inactive or inconsistent selected record, but the user can still be offered an action before the readiness problem is explained. Duplicate active records are not given the required specific recovery message at startup.

**Required correction and acceptance:**
- Return a typed operating-readiness result from the bootstrap/configuration boundary: ready, missing Driver, missing Vehicle, duplicate active Drivers, duplicate active Vehicles, invalid/multiple active assignment, or stale/inactive selected context.
- Disable Start Shift until readiness is exactly ready; show the specific repair action/message, not the generic “setup incomplete” message for duplicate data.
- Do not silently pick one duplicate, clear history, or rewrite trip/shift snapshots.
- Recheck readiness after Admin operating-configuration changes and on app resume/restart before enabling Start Shift.
- Add Browser and Android/Room tests for zero/one/multiple active Driver/Vehicle records, stale selection, invalid/multiple assignment history, and recovery after the configuration is corrected.

**Status:** Confirmed implementation/readiness gap; not yet implemented or tested. The normative rule exists in `SINGLE_CAR_SINGLE_DRIVER_OWNERSHIP_CONTRACT.md` and is now cross-referenced from `DRIVER_WORKFLOW_CONTRACT.md`.


## 10. Additional GPS event-type implementation gap corrected

The 04:00 contract reconciliation uncovered that the implementation had not followed the six-event GPS boundary: Browser `completeIntent` and Android `DriverWorkflowStore.complete` created a pending evidence sidecar unconditionally, and the native overlay scheduled GPS work unconditionally. This meant a confirmed `shift_rotate` also triggered GPS capture.

**Correction now committed on this branch:**
- Added one explicit GPS-required event policy covering the six current driver event types (with legacy v1 aliases retained for compatibility).
- New `shift_rotate` events commit the odometer/shift transaction and outbox without GPS coordinates, evidence status, evidence sidecar or scheduled location worker.
- Browser and Android new-event validators reject accidental GPS evidence on non-GPS events.
- Historical rotation events containing GPS evidence from older builds remain readable; they are not rewritten or deleted.
- Updated TypeScript and Android unit/instrumentation tests to assert no new rotation GPS evidence and preserve legacy read compatibility.

**Status:** Code and regression tests have been authored. No test or CI result is claimed until the latest commit's required jobs actually run and pass.


## 12. CI root-cause ledger for this reconciliation

The failed CI runs are recorded by cause; do not treat a later commit as fixed until the same gate passes on that exact head.

- **Run 48135210318 / earlier Android compile:** the new Capacitor instrumentation assertion lacked the `org.junit.Assert.assertNull` import. The import was added. No production-code change was needed for that compile error.
- **Run 48136625694, head `8e074121bc3cbd5df9ee0b043abbaf5dcef659a5`:**
  - Architecture failed because `tests/driver-workflow-v2.test.ts` exceeded the 24 KiB file limit and the first extracted helper `DriverWorkflowEvidenceStore.kt` was outside the approved Room gateway list. The rotation and Fare-after-End-Shift tests are now in focused files; initial evidence-sidecar persistence was moved into the already-approved `LocationEvidenceStore.kt` gateway, and the duplicate helper file was deleted.
  - Web regression failed three Log Book integration tests because `logbook.work-driver-events.v1` still required GPS evidence for every event, including `shift_rotate`. `packages/features/logbook/runtime.ts` now validates GPS according to the shared domain event policy, accepts a new rotation without evidence, and remains compatible with historical evidence-bearing rotation rows.
  - The old rotation integration fixture/helper was updated so new `shift_rotate` writes do not supply GPS.
- **Run 48137402402, head `81cf9ca38a355b9b99f968977dc51041237bd747`:** Android GPS acceptance failed before the final gateway/test corrections. Recheck its current job log against the newer head; do not assume the previous failure persists or is fixed without the rerun.
- **Current required CI:** still pending on the current PR head. The exact head SHA and all six required gate conclusions must be recorded here after completion.

## 11. Additional driver-input durability gap: odometer form drafts

The Work/Drive UX and Form Architecture contracts require recoverable working copies for interrupted forms. The Work/Shift Odometer contract now makes this explicit for shift-start, shift-end and 04:00 boundary readings.

**Source finding:** `DriverWorkflowPanel.tsx` stores `shiftStartOdometer`, `shiftEndOdometer` and `boundaryOdometer` in component-local React `useState`; the effect resets them on workflow/odometer projection changes. No record-backed shared-form working-copy identity is used for these three inputs. By contrast, Fare, Toll, Parking and Cancellation Fee drafts are wired through `TripFinancialFormRuntimeV1` / `RecordFormWorkingCopyRepository`.

**Required correction and acceptance:**
- Define versioned form contracts/definitions for shift-start odometer, shift-end odometer and 04:00 boundary odometer confirmation (or explicitly versioned equivalents within the shared form framework).
- Persist working copies through the shared form/persistence architecture, never a feature-local draft store or component-only state.
- Tie shift-start draft identity to the intended Driver/operating context; shift-end draft to the active shift ID/revision; boundary draft to the outgoing shift ID and exact 04:00 boundary identity.
- Restore values after navigation, app background/close, WebView recreation and supported process/device restart. A retained draft is not a confirmed odometer fact and must not update Work state, daily kilometres or the last-confirmed reading.
- Preserve values after validation or transaction failure. Complete/clear the working copy only after the authoritative shift_start, shift_end or shift_rotate transaction commits. Detect stale drafts if the underlying shift/boundary revision changed; never silently apply them to a different shift.
- Add PWA rendered tests for partial entry → navigate/reload/restart → resume same values; failure → retry same operation; successful commit → draft completion; and stale boundary/shift revision. Verify the exact odometer value is applied once and daily/personal/business kilometre calculations remain unchanged except through the authoritative committed event.

**Status:** Confirmed implementation gap; contracts now require durable shared working copies, but the current `DriverWorkflowPanel` local-state implementation has not yet been replaced or acceptance-tested.

## 13. Additional Fuel GPS/geocoding feedback gap

Fuel Entry is adjacent to the shift/trip state machine but is explicitly part of the driver-operated Work/Drive workflow. Its purchase is durably submitted independently of GPS and locality enrichment.

**Source finding:** The Fuel pipeline already captures a non-blocking event-scoped GPS result, persists a separate evidence/enrichment record, retries within its original 30-second window and drains reverse-geocoding work. `AdminPresentationServices` exposes `getFuelLocationCaptureStatus` and `retryFuelLocationCapture`, and `FuelEntryPanel` receives both through its adapter. However, the current `FuelEntryPanel.tsx` never calls either method and displays only the purchase values and calculation readbacks. It also does not display the reverse-geocoded locality. Its `timeline-enrichment-queue-updated` listener refreshes fuel calculation read models, not location/evidence status. The driver therefore cannot see whether the Fuel purchase's GPS evidence or reverse geocoding succeeded, is pending or failed, despite the durable queue existing.

**Contract correction:** `WORK_DRIVE_MOBILE_UX_IMPLEMENTATION_CONTRACT.md` §8.6 now requires each recorded Fuel purchase row to show GPS capture status separately from reverse-geocoding status/locality, and requires any retry to reuse the existing purchase identity only within the original evidence window. Location failure must never imply purchase failure or cause resubmission.

**Required implementation and acceptance:**
- Expose a typed Fuel location readback for each purchase, including capture status/reason, evidence status, reverse-geocoding status and locality when available.
- Wire the existing per-purchase capture-status readback into the Fuel UI. Do not add a driver-facing retry action: automatic retries are owned by the durable queue/worker under Fuel Entry §2.3, and no second Fuel submission is permitted.
- Show pending/unavailable/permission-denied/timeout and geocoding pending/complete/failed states truthfully; never display a later fix as original event-time evidence.
- Test online/offline submission, permission denial, timeout, valid GPS, stale/invalid GPS, reverse-geocode success/not-found/provider failure, restart recovery, retry before/after the 30-second window, and verify the Fuel purchase is committed once and never duplicated by retry.

**Status:** Confirmed presentation/feedback gap; the contract is updated, but Fuel UI readback/retry wiring is not yet implemented or tested.

## 14. Additional Timeline evidence-state gap

The Timeline presentation previously treated every event without an attached GPS coordinate or geocoding record as `GPS evidence not available`. That conflated a non-GPS event with missing evidence and also conflates pending GPS capture with failed capture.

**Corrections now made:** New 04:00 rotation events are titled/categorized as shift rotation, show the confirmed odometer value in event detail, and display `GPS not required` rather than a missing-location warning. The Timeline enrichment queue regression now proves that a new rotation without GPS creates no geocoding record. Historical rotation rows that already contain GPS remain readable/enrichable.

**Still missing:** `TimelineScreen` currently derives its evidence label from the immutable event GPS field and the reverse-geocoding `locations` map. That map represents geocoding, not the current GPS evidence-sidecar state. A GPS-required event whose sidecar is still pending or has failed can therefore be displayed as simply `GPS evidence not available`; the Timeline does not reliably distinguish pending from failed. The Work screen/overlay have separate status handling, but Timeline does not.

**Required correction and acceptance:**
- Extend the Timeline load/read model with the authoritative per-event GPS evidence-sidecar status: pending, verified, failed, or not_required. Do not infer GPS capture state from reverse-geocoding state.
- Keep reverse-geocoding status separate: pending, resolved, not_found, unavailable/retryable.
- Render accurate combinations: GPS pending; GPS verified + place-name pending/resolved/not found/unavailable; GPS failed with reason; GPS not required.
- Test all six GPS-required event types and non-GPS `shift_rotate` through Timeline card and detail, including sidecar updates after the detail is already open and after app reload.

**Status:** Non-GPS rotation labelling and odometer detail are implemented with tests authored; pending-versus-failed GPS sidecar readback in Timeline remains an implementation gap.

## 15. Additional trip-financial history/readback gap

The driver can submit Fare, Toll, Parking and Cancellation Fee, and the application service retains submitted source records. However, the Work panel only renders pending obligations; after submission the form disappears. The Timeline event detail currently sets `fare` to the literal placeholder `Not available from the current public Timeline detail contract`, and the detail model has no per-trip Toll, Parking, payer or net-earnings fields. The Timeline shift summary shows aggregates, not the individual submitted trip record.

**Required contract correction:** `WORK_DRIVE_MOBILE_UX_IMPLEMENTATION_CONTRACT.md` §6.1 now requires readback of submitted trip financials by immutable trip ID/context: Fare, Toll and payer, Parking and payer, Net Trip Earnings before fuel, and Cancellation Fee for cancelled trips. Pending, submitted, and corrected records must be distinct; aggregate shift metrics cannot substitute for per-trip history.

**Source evidence:** `TripFinancialService.submittedTripFinancialRecords()` provides the submitted record read port; `TimelineProjectionService` already consumes financial records for aggregate metrics. The missing part is the per-trip presentation/read model and its wiring to `TimelineEventDetail`.

**Required implementation and acceptance:**
- Join submitted financial obligations to the correct completed/cancelled trip using immutable trip ID and snapshot context, never the currently selected Driver/Vehicle.
- Populate Timeline event detail with Fare, Toll/payer, Parking/payer, Net Trip Earnings before fuel, or Cancellation Fee and obligation status.
- Keep pending form state visible until submitted; after submission show a read-only financial record. Do not lose the record when the shift ends.
- Cover zero Fare/fee, optional Toll/Parking, customer-paid versus driver-paid expenses, correction history, missing legacy context, offline/reload and Browser/Android parity.

**Status:** Confirmed UI/read-model gap; the UX contract is updated, but the Timeline financial detail placeholder remains in code and has not been replaced or acceptance-tested.

## 16. Android overlay/GPS permission coupling — explicit platform limitation

The overlay contract previously described `SYSTEM_ALERT_WINDOW` permission as the overlay prerequisite but did not explain the additional location-permission gate in the implementation.

**Source finding:** `DriverWorkflowPlugin.enableOverlay()` requests the Android location permission before `startOverlay()`. `AndroidManifest.xml` declares `DriverOverlayService` as `foregroundServiceType="location|specialUse"`, and `DriverOverlayService` starts with both foreground-service types on API 34+ (location on earlier supported API levels). This couples overlay startup availability to location permission on Android versions enforcing location-FGS prerequisites.

**Contract clarification:** `DRIVER_OVERLAY_CONTRACT.md` now explicitly separates `SYSTEM_ALERT_WINDOW` from event-location permission, records the current location-FGS coupling, and states that denial may make the overlay unavailable but must never block the PWA or the underlying business transition. GPS evidence failure remains a separate status.

**Still open:** Whether the product should accept this Android platform coupling or fund a separate service strategy that keeps the overlay available without location permission. Do not remove the location gate or change FGS types without API-level analysis and physical-device testing. Verify Android 13 and API 34+ permission denial/revocation paths separately. Physical-device acceptance remains deferred.


## 17. Critical Android GPS evidence-window mismatch — 2026-12-09

A further source/test audit found that the current Android implementation does not satisfy the 30-second gps-event-fix-v1 rule recorded in §1.1 and LOCATION_AND_STATE_TIMING_CONTRACT.md.

- FuelLocationCapturePolicy.kt defines MAX_FIX_AGE_MILLIS = 30_000 but DRIVER_EVENT_WINDOW_MILLIS = 120_000.
- DriverRecoveryPolicy.kt independently defines GPS_EVIDENCE_WINDOW_MILLIS = 120_000 and describes a two-minute event window.
- DriverLocationCaptureWorker.kt uses DRIVER_EVENT_WINDOW_MILLIS for pending/failed sidecar recovery, acquisition deadline, WorkManager deferral/retry and remaining-time calculations. It does use three attempts at 10-second intervals, but the deadline it rechecks is 120 seconds, not 30 seconds. The worker's comments saying 30 seconds do not match the executable constant.
- DriverTransitionPolicy.validateGpsEvidence uses DRIVER_EVENT_WINDOW_MILLIS, so an asynchronous sidecar fix at +119 seconds is accepted.
- DriverTransitionPolicyTest.gpsPolicyAcceptsReliableFixThroughoutTwoMinuteWindow explicitly tests and accepts a +119-second fix. A separate test accepts exactly +30 seconds, so the test suite currently contains both the 30-second boundary and the wider 120-second acceptance.
- DriverWorkflowContract.validateCommand uses MAX_FIX_AGE_MILLIS=30_000 for a GPS fix supplied with the initial command. Consequently direct supplied evidence and later background sidecar verification use different acceptance windows.

**Disposition:** confirmed implementation and test mismatch. The normative owner contract is 30 seconds; the executable Android background sidecar policy is 120 seconds. Fuel's 30-second purchase evidence policy does not change the Driver-event constant. This is not accepted as an approved policy change.

**Narrow correction required:** unify all Driver-event initial/sidecar verification, reactivation, worker deadline, WorkManager deferral and retry checks on the approved 30,000 ms window; retain three bounded attempts at approximately 10-second intervals only within that deadline; replace the two-minute test with exact +30,000 accepted and +30,001/+119,000 rejected cases; prove deferred recovery after expiry cannot reacquire/verify or replay the business event. Do not change business transition rules or weaken evidence.

No code or test changes were made in this audit. The exact finding and path/test evidence are recorded in the canonical whole-product register §12.30 (WPR-0102).


## 18. Current exact-head test disposition for the Fare-after-End-Shift and 04:00 GPS corrections — 2026-12-09

The historical statements in §§5 and 10 that the new Fare-after-End-Shift and no-GPS-on-rotation tests had not yet run are superseded by the following exact evidence:
- On code-bearing PR #126 head 91ab0225ca1fce81d80361938a1152217a4685b8, the Web job in run #48177800941 passed. This includes the browser suite containing tests/driver-workflow-fare-after-shift-end.test.ts and tests/driver-workflow-rotation.test.ts. The Fare-after-End-Shift browser assertion and no-GPS-on-rotation browser assertion therefore ran and passed on that code head.
- The same run's Android job failed only at DriverWorkflowSideRecordAtomicFailureTest.dailyDistanceProjectionFailureRollsBackRoomShiftEndAcrossReopen due to the 04:00 failure-injection target-date mismatch recorded in canonical register §12.19. This does not invalidate the Web assertions above.
- Android DriverWorkflowV2Test.kt has a rotation test proving no GPS sidecar/evidence status is created for shift_rotate, and the dedicated Android GPS acceptance workflow #48177801008 passed. However, the exact Fare-after-End-Shift submission-while-idle sequence is not among the eight inspected DriverTripFinancialStoreTest.kt cases; keep Android sequence acceptance open.
- All commits after 91ab0225ca1fce81d80361938a1152217a4685b8 through the current PR #126 head 01afb457443540f402c9bdb20ad0e76ce251a66a are documentation-only. The current head has a new CI run pending; do not carry the 91ab Web pass or Android failure forward as if they were new runs on the current docs head.

The test correction status does not close the product decision in DG-04 about starting a later shift while an earlier Fare remains pending.


## 19. Documentation-head workflow cancellation and current CI truth — 2026-12-09

This entry supersedes §18's statement that the intermediate documentation-head workflow was pending. Run #48185224714 on intermediate docs-only SHA 4626019cdc7c7e760b9eb462055e143230608cb4 completed with Architecture success, Web/Android/Production geocoder/Cross-platform backup cancelled, and Integrated regression failure. The integrated job failed because its required check results were cancelled; its log shows WEB_RESULT=cancelled, ANDROID_RESULT=cancelled, CROSS_PLATFORM_BACKUP_RESULT=cancelled and GEOCODER_RESULT=cancelled. This is not evidence of a new product-code failure, and it is not a green run.

Current PR #126 head is 54dd32e7975f53e8f5928c8208bb0198957b31cb; commits after code-bearing head 91ab0225ca1fce81d80361938a1152217a4685b8 are documentation-only. The current head has no completed PR workflow run in the fetched commit-run list. The last code-bearing CI result remains run #48177800941: Web and Architecture passed; Android failed at the deterministic 04:00 failure-injection target-date mismatch; integrated regression failed; geocoder and cross-platform restore were skipped. The separate GPS workflow passed, but does not override required CI.

The Android 120-second sidecar window mismatch is an additional confirmed code/test violation recorded in §17 and canonical register §12.30. Both it and the 04:00 test-fixture mismatch remain open. Do not report the current PR head green or use the cancelled run as acceptance evidence.


The follow-on test inspection also found android/app/src/androidTest/java/in/samtravels/app/DriverRecoveryPolicyTest.kt explicitly accepts a pending event at +119 seconds, rejects only at +121 seconds, expects 105,000 ms remaining after 15 seconds, and caps the acquisition deadline at 120,000 ms. This independently confirms the two-minute window is deliberately encoded in the recovery-policy test suite, not only in DriverTransitionPolicyTest. Both test classes conflict with the normative 30-second rule and must be corrected together with both 120,000 ms constants.


## 20. Driver-event GPS attempt-count authority conflict — 2026-12-09

The current Driver Location Reliability Implementation specifies three attempts at approximately 10-second intervals, matching MAX_ATTEMPTS=3 in Android. An earlier user-approved project requirement specifies 12 bounded attempts at 10-second intervals. These statements conflict; neither is silently treated as superseding the other. The canonical register tracks AUTH-11 and requires explicit owner confirmation before changing the attempt count.

The strict original 30-second event-to-fix window and <=50m accuracy are independent of attempt count and remain binding. The 120-second Android policy/test acceptance recorded in §17 is a confirmed violation regardless of the selected attempt count. Do not lengthen the evidence window to accommodate more attempts.


## 21. WP-01…WP-04 reverse crosswalk and assertion-level evidence correction — 2026-12-09

Documentation-only audit of PR #126 head `b9b54972390577f2ecb29c6cac316e6107564787`. The canonical WPR mapping and exact-head CI snapshot are recorded in whole-product register §12.43. This section preserves the existing driver-workflow gap log and makes the checklist-to-atomic mapping explicit.

| Owner checklist | Canonical requirement IDs | Actual evidence inspected | Current disposition |
|---|---|---|---|
| WP-01 — readiness / Driver-Vehicle setup | WPR-0020 | Domain resolver tests cover valid context, missing Driver and locked selection; Android resolver validates Driver/Vehicle/assignment consistency at commit. Browser bootstrap silently returns when active counts are not exactly one; selected-driver boolean does not prove valid full context. | PARTIAL — missing/duplicate/mismatched negative matrix and rendered actionable feedback remain. Internal compatibility assignment must be auto-established, not exposed as a manual setup prerequisite. |
| WP-02 — shift / odometer / recovery | WPR-0152…WPR-0164 (atomic draft-retention leaves); WPR-0024…WPR-0026 (rotation/boundary under atomicity review) | Domain tests prove committed reading chain, rollback rejection, personal/business split and boundary arithmetic. `DriverWorkflowPanel.tsx` stores three odometer drafts in local React state and clears them on projection changes. | OPEN — no assertion proves draft survival across navigation, background, WebView recreation or restart. Do not count generic shared-form recovery as coverage of these three fields. |
| WP-03 — trip creation / pickup approach | WPR-0030; cross-cutting parents WPR-0004 and WPR-0011 | Domain/browser tests prove manual trip creation and immutable trip snapshot. Browser acceptance uses Playwright `.press("End")` for the inspected range interaction. | PARTIAL — keyboard interaction is not pointer/touch gesture evidence. Actual rendered PWA trip-creation swipe remains unproven. |
| WP-04 — Start Ride / active ride / End Ride | WPR-0031, WPR-0033, WPR-0036, WPR-0037, WPR-0102; cross-cutting parents WPR-0004 and WPR-0011 | Native overlay acceptance exercises native swipe; cross-surface Android test calls PWA `queueIntent`/`completeIntent` programmatically then performs native overlay swipe. Process-restart/Room tests assert durable business state and pending intent recovery. | PARTIAL — no rendered PWA touch gesture inside Android WebView. Android sidecar 120-second acceptance (+119-second test) violates the normative 30-second rule. Physical phone/OEM remains manual. |

**Correction to prior gesture evidence descriptions**
- Browser `.press("End")` is keyboard interaction, not a touch/pointer swipe. The existence of pointer handlers in `SwipeActionBar` is not proof they were executed.
- `DriverWorkflowCrossSurfaceEventParityTest` proves a programmatic PWA command path, actual native-overlay swipe, reciprocal refresh and stale-write rejection. It does not prove a rendered PWA swipe inside Android WebView.
- `DriverOverlayWorkflowAcceptanceTest` remains valid native-overlay gesture evidence only. Do not generalize it to PWA controls.
- Android process restart, Room reopen and restore assertions do not establish recovery of the three component-local odometer drafts.

**CI evidence boundary at the audited source head**
- PR #126 was OPEN · DRAFT · UNMERGED at source SHA `b9b54972390577f2ecb29c6cac316e6107564787`.
- Sam Travels CI #48191300710 subsequently completed successfully on that SHA: Architecture, Web, Android, Production geocoder verification, Cross-platform encrypted backup/restore and Integrated regression all passed. This six-gate result is for `b9b5497…` only and must not be carried forward to the documentation-baseline commit.
- Separate Android driver GPS acceptance #48191301353 passed on the same SHA. It does not replace the six configured Sam Travels CI jobs and does not close the 30-second policy violation.
- The subsequent register update is documentation-only. Re-run the required workflow on the final documentation head; only its exact six-job result can establish final-head CI.

**Disposition:** WP-01 PARTIAL; WP-02 OPEN; WP-03 PARTIAL; WP-04 PARTIAL. No production code or tests were changed. No new product rule or WPR ID was introduced. The remaining implementation gaps stay open for a separately authorized implementation phase.

**Documentation freeze:** The three-file correction batch committed with this entry freezes the WP-01…WP-04 documentation baseline. Its new commit requires its own exact-head six-gate CI result; the earlier green result on `b9b5497…` is historical for that source head only. No production implementation is authorized by this documentation freeze.
## 22. Fuel automatic-retry versus presentation boundary — 2026-12-09

Fuel Entry §2.3 is explicit: capture retries are automatic and bounded (maximum five per purchase), resume at eligible lifecycle/network opportunities, do not repeatedly prompt after permission denial, and expose no driver-facing retry button or second Fuel submission. Work Drive Mobile UX §8.6 has been clarified so any retry is internal/background-only and preserves the existing purchase-scoped identity and original 30-second evidence window.

WPR-0100 therefore requires the Fuel row to display per-purchase GPS capture status separately from reverse-geocoding status/locality; it does not require a manual retry action. WPR-0138 owns the automatic retry policy and WPR-0139 owns independent geocoding. The `retryFuelLocationCapture` method exposed through the application adapter is not authorization to add a driver-facing retry button.

Direct rendered-source boundary: `FuelEntryPanel.tsx` does not call `getFuelLocationCaptureStatus`, does not render GPS/locality status, and does not call the retry method. The controlled `fuel-submission-state-browser-acceptance.mjs` test proves purchase submission pending/failure/retry and duplicate-dispatch prevention only; it is not GPS evidence or geocoding feedback acceptance. Keep the missing per-purchase status display as the WPR-0100 gap, and keep the Android one-retry versus five-automatic-retry mismatch separate under WPR-0138/WPR-0074.

## 23. WP-01…WP-04 assertion-level reverse crosswalk — 2026-12-09

This is the completed reverse mapping of the currently identified WP-01…WP-04 production owners and existing tests. It records what each assertion genuinely proves and what it does not. Completing this crosswalk does **not** close the gaps below or freeze the whole-product documentation baseline.

### WP-01 — operating Driver/Vehicle setup and readiness

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| apps/web/src/main.tsx — ensureSingleOperatorSetup | scripts/driver-workflow-browser-acceptance.mjs invokes createSingleOperatorProfile from scripts/single-operator-browser-setup.mjs; helper asserts exactly one active Vehicle, exactly one active Driver, exactly one current Driver–Vehicle assignment, automatic Work selection, no Driver-person link, and no Add Driver/Add Vehicle controls. | The bootstrap returns without a typed result when active Driver or Vehicle counts are not exactly one. The browser setup helper asserts the fixture's positive cardinality; it does not prove rendered missing/duplicate/ambiguous-state feedback. |
| apps/web/src/main.tsx — automatic configuration update listener | scripts/admin-identity-failure-acceptance.mjs → exerciseAutomaticWorkDriverSetupFailure deletes selected/assignment rows, injects an assignment write failure, asserts no partial selection/assignment, asserts no manual Retry automatic Work setup button, then dispatches the update again and asserts automatic recovery to one selection and one current assignment. | This proves injected persistence failure recovery for an otherwise sole pair. It does not test duplicate active Driver/Vehicle or mismatched assignment data. |
| packages/domain/src/work-driver-context.ts — resolveOperatingConfiguration / resolveWorkDriverContext | tests/driver-workflow.test.ts → “resolves one active selected driver, assignment identity and active vehicle” asserts the complete positive context, rejects missing Driver (operating_driver_missing), and rejects a selection locked to another shift. | Source also rejects missing/ambiguous selection, missing/ambiguous Driver, selection mismatch, missing/ambiguous Vehicle, missing/ambiguous assignment, pair mismatch, malformed assignment history and assignment-not-effective. No inspected test directly asserts those individual negative branches. |
| android/app/src/main/java/in/samtravels/app/WorkDriverContextResolver.kt — resolve from one Room snapshot | android/.../DriverWorkflowV2Test.kt → missingWorkSelectionDoesNotPartiallyCommitShiftStart asserts work_driver_not_selected, unchanged idle state/revision, no event and no outbox. v2CapturesShiftAndTripContextAndLocksSelectedDriverUntilShiftEnd asserts a valid Driver/Vehicle/assignment snapshot, immutable shift/trip context and selection lock. | The resolver source checks exact active Driver, Vehicle and assignment cardinality, identity, pairing and effective time. No inspected Android test covers missing/duplicate Vehicle, duplicate Driver/selection, missing/ambiguous assignment, mismatched pair or not-effective assignment. |
| apps/web/src/ui/use-driver-workspace.ts and packages/features/work/presentation/DriverWorkflowPanel.tsx | Workspace sets hasWorkDriverSelection from !!selected?.driverId; refreshWorkDriverSelection repeats only that selected-ID check. Panel shows “Operating setup is incomplete” only when there is no selected ID. Dispatch catches resolver exceptions and puts the exception message in driverMessage. | A selected ID is not proof of a valid full Driver–Vehicle–assignment context. If a selection exists but the pair is duplicate/mismatched, the startup UI does not proactively explain the problem; the resolver fails at action time and the current feedback can be a raw error token rather than actionable recovery guidance. |
| packages/application/src/work-driver-selection-service.ts and driver-assignment-service.ts | tests/work-driver-selection-service.test.ts asserts missing/inactive Driver rejection, shift-lock protection, soft-delete handling and explicit Admin repair rules. tests/driver-assignment-service.test.ts asserts assignment history preservation, one active assignment, rejection of inactive Driver/Vehicle and invalid multiple-active-assignment history. | These are owner-service tests, not a complete resolver matrix. They do not jointly prove one selected Driver + one active Vehicle + exactly one matching effective assignment. |
| Android command schema / Device Readiness | android/.../DriverWorkflowContractTest.kt → validatesExactDriverContextSchemaAndEventPlacement checks required context keys, rejects extra/missing fields and rejects context on the wrong event. DeviceReadinessPolicyTest, DeviceReadinessWebViewAcceptanceTest and tests/device-readiness-prompt-behavior.test.ts cover OS permission policy, rendered readiness prompt and Settings-return refresh/retry feedback. | Command schema and OS permission readiness are separate from resolving the current operating Driver–Vehicle pair. They do not close the missing/duplicate/mismatch matrix. |

**WP-01 residual acceptance matrix:** directly assert missing and duplicate active Driver; missing and duplicate active Vehicle; absent and duplicate selected-driver record; absent and multiple active assignments; assignment-to-different-Driver/Vehicle mismatch; assignment effective after transition time; malformed profile/history; and rendered, actionable feedback for each invalid state without making a compatibility assignment a manual setup prerequisite. Current disposition remains PARTIAL.

### WP-02 — shift-start, shift-end and 04:00 boundary odometer working copies

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/features/work/presentation/DriverWorkflowPanel.tsx | Source declares shiftStartOdometer, shiftEndOdometer and boundaryOdometer with component-local useState; a useEffect clears all three whenever Driver state, last-confirmed odometer or shift-start odometer projection changes. The input values are not bound to the shared-form working-copy repository. | This is direct source evidence that the required durable working copy is not implemented for these fields. Projection refresh can clear an entered value; component unmount/recreation also loses local state. |
| docs/WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md §§2–3 and docs/FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md §6 | Normative requirement: UI readings remain drafts until atomic shift transition; working copy must survive navigation, background/close, WebView recreation and supported process/device recovery; interrupted shift-end must preserve the exact entered reading. | These requirements are stronger than committed odometer/event recovery. |
| scripts/work-trip-entry-acceptance.mjs | Fills shift-start odometer, commits shift start, observes GPS denial/retry without duplicate business event, fills shift-end odometer and verifies committed shift-end facts. | Positive submit/commit and GPS independence only; no draft restoration after navigation, reload or WebView recreation. |
| scripts/driver-workflow-boundary-acceptance.mjs | Asserts boundary odometer prefills last confirmed reading, edits it, confirms rotation, and checks the same reading is committed as outgoing end/incoming start with correct business-kilometre delta. | Positive boundary-rotation path only; no draft recovery after interruption or navigation. Its swipe actions also use keyboard .press("End"), not pointer/touch. |
| tests/driver-workflow-v2.test.ts and android/.../DriverWorkflowV2Test.kt | Assert committed odometer chain, rollback rejection, multiple-shift aggregation, exact 04:00 boundary and shared end/start rotation reading. | They exercise committed facts and calculations, not the three uncommitted UI working copies. |
| android/.../DriverWorkflowProcessRestartTest.kt and android/.../DriverWorkflowStoreTest.kt | Process-restart test verifies a full OS boot-counter increase, Room active-shift state, pending intent recovery and no replay; store tests verify Room reopen and atomic command writes. | These prove business state/intent recovery, not recovery of component-local odometer drafts. tests/record-form-working-copy.test.ts proves generic shared-form behavior but does not mount or exercise DriverWorkflowPanel odometer fields. |

**WP-02 residual acceptance matrix:** prove each of the three fields independently survives screen navigation, background/close, WebView recreation, supported process/device restart and interrupted command/retry; prove projection refresh does not erase a dirty draft; prove one Driver's draft cannot appear for another shift/Driver. No such assertion was found. Current disposition remains OPEN.

### WP-03 — rendered PWA trip-creation / pickup-approach gesture

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/features/work/presentation/SwipeActionBar.tsx | Component has a real pointer path (onPointerDown, horizontal onPointerMove, onPointerUp, minimum travel and completion-percent check) and a separate keyboard path where End sets progress to 100 and completes. | Pointer implementation is source evidence only; no inspected browser test dispatches pointer/touch down-move-up to exercise that path. |
| scripts/driver-workflow-browser-acceptance.mjs | Uses Playwright locator('input[type="range"]...').press("End") for Going to pickup, Start trip and End trip. | .press("End") exercises the keyboard path, not a touch/pointer swipe. |
| scripts/work-trip-entry-acceptance.mjs and scripts/driver-workflow-boundary-acceptance.mjs | Both move the range to its maximum with .press("End"); they assert resulting workflow state and committed event/rotation facts. | Keyboard-only acceptance; not rendered PWA touch evidence, even where the browser context has a mobile viewport/hasTouch setting. |
| tests/driver-swipe-action.test.ts | Asserts the state-to-action mapping (shift_active → trip_create, going_to_pickup → start_ride, trip_active → end_ride). | Pure action mapping; no DOM pointer/touch interaction. |
| android/.../DriverSwipePresentationContractTest.kt | Asserts native contract values (95% completion, 24dp minimum travel) and action labels/event types. | Contract/configuration assertion; not PWA WebView gesture execution. |

**WP-03 residual acceptance:** add a rendered browser test that performs a real pointer drag on the PWA range control and asserts the transition occurs exactly once only after the required direction/travel/completion threshold; include cancellation, pointer-cancel, disabled and insufficient-travel negatives. Current disposition remains PARTIAL.

### WP-04 — Start Ride / active ride / End Ride, Android cross-surface parity and recovery

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| Native overlay gesture/service | android/.../DriverOverlayWorkflowAcceptanceTest.kt → eachNativeOverlayTransitionRecordsImmediatelyWhileGpsEvidenceRunsIndependently finds the Android SeekBar accessibility node and calls swipeAt for trip-create/start-ride/end-ride transitions (cancel uses its button). It asserts immediate state/event/intent/outbox commit, independent pending GPS sidecar, one event-scoped worker and listener cleanup. actualOverlaySwipeCommitsBusinessEventBeforeBackgroundGpsEvidence performs a real native overlay swipe and asserts the event is recorded before GPS returns. | Valid native-overlay gesture evidence only; it is not the PWA gesture path. |
| PWA/Room ↔ native overlay parity | android/.../DriverWorkflowCrossSurfaceEventParityTest.kt → pwaCommittedTripCreationRefreshesOverlayAndOverlayRideStartRefreshesPwa invokes PWA Capacitor.Plugins.DriverWorkflow.queueIntent/completeIntent directly, then performs a native overlay swipeAt for Start trip; asserts Room revision/state parity, PWA refresh and stale PWA write rejection. | Proves programmatic PWA command path + actual native overlay swipe + reciprocal refresh/stale-write protection. It does not perform a rendered PWA touch gesture inside Android WebView. |
| Durable Room/process recovery | android/.../DriverWorkflowProcessRestartTest.kt → prepare/recover tests force-stop and reboot Android, verify boot counter advances, same Room DB reopens, active shift and pending trip intent survive, recovery does not replay event/outbox, and business transition commits once. | Strong persisted business state/intent recovery. It does not restore any odometer input draft or prove PWA touch. |
| Independent GPS sidecar / recovery | android/.../DriverWorkflowGpsEvidenceTest.kt asserts business actions commit and next action proceeds while GPS is pending, later GPS sidecar verification does not replay shift, and foreground resume reactivates failed evidence without duplicating event/outbox. DriverWorkflowNativeGpsBridgeAcceptanceTest.kt asserts six sequential Capacitor captures use six distinct native fixes and remove each listener. DriverLocationCaptureWorkerAcceptanceTest.kt executes the actual WorkManager worker and startup recovery against Room/fake providers. | These prove GPS sidecar and worker boundaries, not gesture interaction. |
| Android GPS timing policy | android/.../DriverTransitionPolicyTest.kt accepts a fix at exactly +30s and also accepts +119s; rejects +120.001s. android/.../DriverRecoveryPolicyTest.kt accepts pending evidence at +119s, rejects only at +121s, and caps the recovery deadline at 120,000ms. DriverLocationCaptureWorker.kt uses the 120,000ms Driver-event window. | Confirmed violation of the normative 30-second event-to-fix window (WPR-0102). The exact +119s acceptance is positive test evidence of the defect, not a successful acceptance case. |
| State mapping | android/.../DriverWorkflowV2Test.kt → nativeSwipeActionFollowsThePersistedWorkflowState asserts only the mapping from persisted state to event type. | State mapping is not proof of actual gesture execution. |

**WP-04 residual acceptance:** rendered PWA touch in Android WebView remains unproven; Android worker/recovery policy and tests must enforce the exact 30-second evidence window; physical target-phone/OEM gesture, permission, background/foreground and overlay behavior remains a manual gate. AUTH-11 attempt-count authority (12×10s earlier owner direction versus current 3 attempts) remains separately unresolved; it does not relax the 30-second evidence window. Current disposition remains PARTIAL.

### Reverse-crosswalk closure and baseline status

- WP-01 maps to Phase A A01/A02 and WPR-0020. WP-02 maps to A02/A03 and WPR-0021…WPR-0023. WP-03 maps to A02/A10, WPR-0030 and cross-cutting parent WPR-0004/WPR-0011. WP-04 maps to A02/A10, WPR-0031/WPR-0033/WPR-0036/WPR-0037/WPR-0102 and the same cross-cutting parent WPR-0004/WPR-0011. Parent rows are not additional leaf requirements.
- The reverse map now names each inspected production owner and each existing assertion path, with explicit “does not prove” boundaries. No filename-only coverage claim is made. The remaining negative, recovery, rendered gesture, draft durability and manual gates are explicitly listed above.
- Section 21's earlier “Documentation freeze” sentence was premature. It described a first-pass crosswalk, not a fully reconciled WP-01…WP-04 baseline. This §23 supersedes that freeze claim. The whole-product documentation baseline remains unfrozen until the remaining matrix rows, atomic leaf requirements and all production-owner/test assertions are reconciled, and the final exact-head six-gate CI passes.
- This section changes documentation only. It does not authorize production implementation or PR merge.


## 24. WP-01…WP-04 remaining production-owner path supplement — 2026-12-09

This supplement closes the remaining source-owner inventory gaps identified while checking the §23 reverse map. These paths are mapped to the assertions that exercise them; the evidence boundaries below remain binding.

### WP-01 identity and command-boundary owners
- packages/application/src/driver-workflow-service.ts validates/dispatches browser workflow commands and owns persisted intent/evidence orchestration; packages/domain/src/work-driver-context.ts owns the browser operating-context resolver; Android DriverWorkflowStore.kt validates and commits the Room command; WorkDriverContextResolver.kt resolves the current Room Driver/Vehicle/assignment snapshot.
- Android DriverWorkflowIdentity.kt separately resolves legacy selected-Driver/assignment/active-Vehicle context and Driver author attribution without requiring a Driver-person link. DriverWorkflowIdentityAttributionTest.kt asserts a committed native event has createdBy.driverId and role=driver without a person link; the live overlay test asserts shift and later overlay events retain the Driver author; soft-deleted/inactive linked Driver tests reject invalid attribution.
- These identity tests prove Driver authorship/no person-link dependency. They do not replace the full new-V2 operating-context negative matrix listed under WP-01.

### WP-02 committed daily-distance projection owners
- Android WorkDailyBusinessKilometreStore.kt and WorkDistanceRules.kt own persisted daily business-kilometre projection and allocation; packages/domain/src/work-distance-rules.ts and work-distance-backup-validation.ts own shared calculations and backup reconciliation.
- WorkDailyBusinessKilometreStoreTest.kt asserts pending operational-boundary distance is excluded from allocated totals, personal distance remains separate, and rotation is rejected during an active trip. WorkDistanceRulesParityTest.kt asserts shared shift-start, shift-end, allocation and daily-total fixtures. tests/work-distance-rules-parity.test.ts asserts the same fixture, immutable event-to-projection reconciliation, missing/mismatched projection rejection and unallocated totals. tests/driver-workflow-rotation.test.ts asserts exact 04:00 rotation, immutable Driver context, one rotation event and correct daily projection.
- These tests prove committed calculation/projection semantics and Browser/Room parity. They do not prove the UI's three uncommitted odometer drafts survive lifecycle interruption; that remains WP-02 OPEN.

### WP-03 action-mapping owner
- packages/features/work/presentation/driver-swipe-action.ts owns state-to-action mapping and is tested by tests/driver-swipe-action.test.ts. The test asserts shift_active → trip_create, going_to_pickup → start_ride and trip_active → end_ride. This is action mapping only; it is not a rendered pointer/touch test. SwipeActionBar.tsx owns the rendered keyboard and pointer interaction paths as recorded in §23.

### WP-04 transaction, bridge, native gesture, sidecar and recovery owners
- Browser workflow orchestration: packages/application/src/driver-workflow-service.ts and packages/domain/src/driver-workflow.ts own command validation, durable intent orchestration, independent GPS recovery and event delivery. tests/driver-workflow-gps-evidence.test.ts and tests/driver-workflow-v2.test.ts exercise the browser service/command lifecycle; they do not simulate PWA pointer/touch.
- Android business transaction and outbox: DriverWorkflowStore.kt, DriverWorkflowOutbox.kt and DriverWorkflowContract.kt own Room command validation, atomic state/event/intent/outbox commit and replay identity. DriverWorkflowStoreTest.kt asserts failure at authoritative write boundaries rolls back, pending intents survive Room reopen and invalid GPS affects only the evidence sidecar. DriverWorkflowProcessRestartTest.kt asserts full process/device restart recovery and no event/outbox replay.
- PWA/native bridge and startup recovery: DriverWorkflowPlugin.kt owns Capacitor queue/complete/state methods and plugin startup recovery; DriverOverlayBootReceiver.kt and OverlayBootRestartPolicy.kt own boot/overlay restart behavior. DriverWorkflowCrossSurfaceEventParityTest.kt exercises the plugin queueIntent/completeIntent path programmatically, then a native overlay swipe and reciprocal refresh/stale-write rejection. This remains programmatic PWA invocation, not a rendered PWA gesture.
- Native overlay surface: DriverOverlayService.kt, DriverOverlayPresentation.kt and DriverOverlayBoundsGestures.kt own native overlay UI and swipe transitions. DriverOverlayWorkflowAcceptanceTest.kt exercises actual native SeekBar swipes with swipeAt and asserts immediate business commit, event/outbox identity, independent pending GPS evidence and worker scheduling. This proves native overlay gesture behavior only.
- GPS evidence and recovery: LocationEvidenceStore.kt, DriverLocationSource.kt, DriverLocationCaptureWorker.kt, DriverRecoveryPolicy.kt and DriverTransitionPolicy.kt own sidecar persistence, native fix capture, WorkManager recovery and timing policy. DriverWorkflowGpsEvidenceTest.kt, DriverWorkflowNativeGpsBridgeAcceptanceTest.kt, DriverLocationCaptureWorkerAcceptanceTest.kt, DriverTransitionPolicyTest.kt and DriverRecoveryPolicyTest.kt exercise these owners. The policy tests accepting +119s are defect evidence for WPR-0102, not proof of 30-second compliance.
- Transition prerequisites: packages/features/work/application/driver-form-workflow-gate.ts and Android DriverWorkflowFinancialGuards.kt own pending Fare/Cancellation Fee action gates. tests/driver-form-workflow-gate.test.ts, tests/driver-workflow-v2.test.ts and Android DriverWorkflowV2Test.kt exercise those business guards. They do not prove pointer/touch interaction or odometer draft persistence.

**Owner-path conclusion:** the WP-01…WP-04 source inventory now includes browser domain/application, browser presentation, Android Room/store/outbox, Capacitor bridge, native overlay, GPS sidecar/worker/recovery, daily-distance projection and financial prerequisite owners. The corresponding tests are classified by the assertions they actually execute. Remaining work is acceptance closure and negative/recovery/pointer coverage, not an unexamined source path within this four-WP slice. This does not complete the wider 19-WP or whole-product owner inventory.


## 25. WP-05…WP-07 assertion-level reverse crosswalk — 2026-12-09

This section maps the cancellation, completed-trip financial and manual shift-end owners to their actual browser/Android assertions. It preserves the distinction between a cancellation-fee obligation and a completed-trip Fare/Toll/Parking obligation.

### WP-05 — cancellation, cancellation fee and continuation

**Canonical mapping:** WPR-0182, WPR-0188, WPR-0194…WPR-0197 and WPR-0206…WPR-0209 (cancellation lifecycle and atomic Cancellation Fee gate/obligation leaves); WPR-0105.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/application/src/trip-financial-service.ts; apps/web/src/ui/use-cancellation-fee-workspace.ts; packages/application/src/trip-financial-form-runtime.ts | tests/trip-financial-service.test.ts asserts explicit zero fee is valid and idempotent; pending cancellation closeout is not exposed as a submitted source; submitted records preserve vehicle/shift attribution, creator and submitting actor; occupied continuation rolls back; negative/conflicting replay rejects; concurrent same-operation replay is idempotent and competing PWA/Android submissions cannot overwrite. | Service/form-runtime assertions are not by themselves proof of rendered UI behavior; browser acceptance scripts below exercise the rendered PWA form. |
| packages/features/work/presentation/DriverWorkflowPanel.tsx; Android DriverCancellationFeePanel.kt and DriverCancellationFeeStore.kt | scripts/driver-workflow-browser-acceptance.mjs and scripts/work-trip-entry-acceptance.mjs fill and submit the cancellation-fee form. DriverCancellationFeeStoreTest.kt asserts pending fee/draft survive Room reopen, cancellation requires a valid fee (including explicit zero) before shift end, fee + continuation commit atomically, and side-record failure rolls back. | Native Room/store tests prove persistence and transaction behavior; rendered native panel interaction is separately covered by overlay presentation tests. |
| Android DriverWorkflowFinancialGuards.kt and DriverWorkflowStore.kt; Android DriverOverlayService.kt / DriverOverlayPresentation.kt | DriverWorkflowStore applies financial guards at both queue and completion boundaries. DriverOverlayServicePresentationTest.kt asserts cancellation-fee form retains its entered value through minimize/restore and submits explicit zero. DriverOverlayServiceRecoveryPresentationTest.kt asserts cancellation-fee draft survives overlay service recreation. | These tests cover the native overlay lifecycle; they do not establish physical OEM/device behavior. |
| Android TripFinancialBackupValidator.kt and cancellation-fee backup path | CancellationFeeBackupRoundTripTest.kt verifies cancellation-fee obligation/draft survives encrypted backup/restore; TripFinancialBackupValidatorTest.kt verifies source-link/continuation consistency and rejects a wrong terminal link. TripFinancialRulesParityTest.kt and tests/trip-financial-rules-parity.test.ts assert the same safe-integer paise boundary. | Backup round-trip and source validation are distinct from live provider/physical-device acceptance. |
| Browser continuation identity/recovery | tests/trip-financial-continuation.test.ts asserts stable continuation identity for either obligation type, native timestamp precision, malformed identity/timestamp rejection and durable attempt identity before acknowledgement. tests/trip-financial-continuation-recovery.test.ts acknowledges an already-committed legacy trip_create without creating another and refuses to resume an uncommitted attempt. | This is recovery/identity evidence; it does not authorize an automatic new trip or a post-commit Shift End Undo. |

**WP-05 boundary:** a cancellation fee is a distinct pending obligation. It blocks manual Shift End and shift rotation until valid submission, while explicit zero is valid. Browser service, Room store, rendered PWA/native form, service recreation and backup paths prove only their named assertions. **WPR-0194 remains open:** the PWA helper and native overlay disable progression, but the Browser and Android repository command guards do not independently reject `trip_create` while a cancellation fee is pending. Physical phone/OEM acceptance remains external.

### WP-06 — completed-trip Fare, Toll, Parking, payer validation and financial recovery

**Canonical mapping:** WPR-0184, WPR-0190…WPR-0193, WPR-0041, WPR-0042, WPR-0098, WPR-0103 and WPR-0210…WPR-0224 (completed-trip lifecycle and financial-fact leaves).

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/application/src/trip-financial-service.ts; apps/web/src/ui/use-completed-trip-financials-workspace.ts; packages/application/src/trip-financial-form-runtime.ts | tests/trip-financial-service.test.ts asserts submitted completed-trip financials preserve immutable trip/vehicle/shift attribution, preserve the obligation creator while recording the submitting actor, require a reservable continuation identity, accept idempotent same-operation replay and reject competing overwrite. | Service/runtime tests do not replace rendered PWA acceptance; the browser scripts below fill the actual form. |
| packages/features/work/presentation/DriverWorkflowPanel.tsx; Android DriverTripFinancialPanel.kt and DriverTripFinancialStore.kt | scripts/driver-workflow-browser-acceptance.mjs and scripts/work-trip-entry-acceptance.mjs exercise rendered Fare/Toll/Parking fields and payer selection. DriverTripFinancialPanelPresentationTest.kt asserts Fare is required, independent payer fields are rendered/validated and explicit zero Fare can be submitted. DriverOverlayServicePresentationTest.kt asserts a pending completed-trip financial obligation blocks the next driver swipe until submitted. | Native presentation tests cover the overlay panel; physical phone/OEM interaction remains separate. |
| Android DriverTripFinancialStore.kt, DriverFinancialAmountPolicy.kt, DriverFinancialContinuationStore.kt and TripFinancialRules.kt | DriverTripFinancialStoreTest.kt asserts completed ride creates a recoverable Fare obligation and draft; zero Fare is valid; payer without amount is rejected; Fare + continuation commit atomically; creator/submitting actor attribution is preserved; obligation/draft survive Room reopen and native backup restore; native overlay and WebView observe the same Room record; stale overlay submission cannot overwrite a newer WebView draft. DriverFinancialAmountPolicyTest.kt and TripFinancialRulesParityTest.kt cover amount rules/parity. | Store tests prove Room transaction and persistence, not every UI state on physical devices. |
| Android TripFinancialBackupValidator.kt and browser backup/source validation | completed-trip-financials-backup-restore.test.ts, trip-financial-backup-source-validation.test.ts, TripFinancialBackupValidatorTest.kt and TripFinancialSourceLinkParityTest.kt assert backup/restore and obligation-to-source/continuation linkage, including rejection of mismatched source links. | Source-link validation does not prove that a third-party geocoder or live provider succeeded. |
| Correction and downstream read-model owners | tests/trip-financial-correction-service.test.ts asserts append-only Fare correction while preserving submitted obligation and Work event; immutable Work/GPS/odometer/trip lineage; self-only Driver authority; complete Fare/Toll/payer validation; production daily-revenue projection/provenance refresh; runtime readback; and stale-revision rejection. tests/trip-financial-downstream-read-models.test.ts asserts submitted Fare is gross revenue and driver-paid Toll/Parking are Full-Cost expenses. | These prove the listed correction and downstream paths, not unlisted reports or every consumer; those consumers remain in the whole-product source-owner crosswalk. |

**WP-06 boundary:** completed-trip Fare/Toll/Parking is a separate obligation from cancellation fee. Pending Fare blocks the next trip and shift rotation until submission, but does not by itself block manual Shift End. Explicit zero Fare is valid; payer-without-amount is invalid. Browser, Android overlay, Room, backup, correction and downstream-read-model assertions are mapped above. The exact Android Room sequence for Shift End with Fare still pending and later Fare submission after End Shift remains open (WPR-0189/WPR-0190/WPR-0193).

### WP-07 — manual Shift End and the distinct pending-Fare rule

**Canonical mapping:** WPR-0158…WPR-0160 (shift-end odometer leaves); WPR-0184, WPR-0186…WPR-0193 (rotation/Fare/End Shift progression leaves); WPR-0105.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/features/work/application/driver-form-workflow-gate.ts | tests/driver-form-workflow-gate.test.ts asserts progression requires current obligation reads and closed forms; either outstanding form blocks next workflow progression; manual End Shift is allowed with a pending completed-ride Fare; manual End Shift is blocked with a pending cancellation fee; unavailable/busy cancellation prerequisites fail closed. | This is browser/domain gate evidence. |
| packages/features/work/presentation/DriverWorkflowPanel.tsx and apps/web/src/ui/use-driver-workspace.ts | Panel derives separate pendingBlocksWorkflow and pendingBlocksShiftEnd states; cancellation fee status participates in the Shift End gate while completed-trip Fare status blocks the next Work action. tests/driver-workflow-fare-after-shift-end.test.ts asserts Work remains offline when Fare is submitted after the Driver has ended the shift. | Browser acceptance proves the distinct rule; do not collapse the two obligations into one generic “pending financial” gate. |
| Android DriverWorkflowFinancialGuards.kt and DriverWorkflowStore.kt | Store applies financial guards at queue and completion. Source allows Shift End with pending completed-trip Fare, blocks Shift End/rotation for pending Cancellation Fee, and blocks next trip/rotation for pending completed-trip Fare. DriverCancellationFeeStoreTest.kt asserts a pending fee blocks Shift End; DriverOverlayServicePresentationTest.kt asserts pending Fare disables the next native swipe. | No direct Android assertion was found that commits Shift End while Fare remains pending. DriverWorkflowV2Test.kt submits Fare before its Shift End case. In addition, the command guard does not reject `trip_create` while a Cancellation Fee is pending (WPR-0194); the overlay readiness gate is presentation evidence, not command-boundary proof. Add only the missing Room regressions for these exact paths. |
| Continuation/recovery boundary | tests/trip-financial-continuation-recovery.test.ts asserts only an already-committed legacy trip_create is acknowledged and an uncommitted attempt is not resumed. Android DriverCancellationFeeStoreTest.kt and DriverTripFinancialStoreTest.kt assert atomic continuation and durable obligation/draft recovery. | Continuation recovery does not authorize a post-commit Undo or reversal of Shift End. |

**WP-07 exact rule:** Cancellation Fee blocks Shift End and rotation; completed-trip Fare/Toll/Parking blocks next trip creation and rotation, but does not block manual Shift End; Work remains offline after Shift End until Fare is submitted. Browser tests prove this distinction. Android guard source implements the Fare exception, but direct Room assertions for Shift End with Fare pending and late Fare submission after Shift End are missing. WPR-0194 is a separate command-boundary gap: pending Cancellation Fee is not rejected by either repository's `trip_create` guard.

### WP-05…WP-07 cross-cutting disposition

- The financial-form working copies use TripFinancialFormRuntime/shared-form persistence and the Room stores; do not confuse them with the component-local odometer drafts documented in WP-02.
- The UI/UX Batch 2 five-second Shift End Undo requirement versus PR #122's no-post-commit-Undo behavior is separately recorded as AUTH-15. The financial continuation tests do not prove a reversible Shift End transaction.
- **Evidence classes retained separately:** automated domain/service/helper assertions; Browser IndexedDB and Android Room command/transaction assertions; rendered PWA browser journeys; rendered native overlay emulator instrumentation; and external/manual physical phone/OEM acceptance. A helper or disabled control is not repository command-boundary proof, and emulator coverage is not physical-device acceptance.
- This crosswalk maps current source/test evidence; it does not close physical-device gates or authorize UI/UX Batches 2–5.


## 26. WP-08…WP-10 assertion-level reverse crosswalk — 2026-12-09

### WP-08 — exact 04:00 operational-date rotation and deferred confirmation

**Canonical mapping:** WPR-0176…WPR-0186 (atomic 04:00 due/rotation leaves); WPR-0106 and WPR-0107.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/domain/src/work-driver-context.ts and work-distance-rules.ts; Android DriverWorkflowStore.kt and WorkDistanceRules.kt | DriverWorkflowV2Test.kt asserts exact India 04:00 operational-date boundary and rejects a non-next boundary instant. tests/driver-workflow-rotation.test.ts asserts one rotation at the exact boundary, preserved Driver/Vehicle/assignment context and no GPS request. tests/work-distance-rules-parity.test.ts and WorkDistanceRulesParityTest.kt assert shared shift-start, shift-end, allocation and daily-total fixtures. | Domain/store tests prove date and command semantics, not a physical clock trigger on an OEM device. |
| Android WorkDailyBusinessKilometreStore.kt; packages/features/work presentation and DriverWorkflowPanel.tsx | WorkDailyBusinessKilometreStoreTest.kt asserts rotation is rejected during an active trip, pending boundary distance is excluded from confirmed daily totals and personal kilometres remain separate. DriverWorkflowV2Test.kt asserts a 04:00 rotation is deferred during an active trip and committed once after the trip closes. | The three odometer/boundary drafts in DriverWorkflowPanel remain component-local and are the separate WP-02 recovery gap. |
| Daily projection and backup owners | WorkDailyBusinessKilometreBackupTest.kt asserts daily work-distance backup reconciles with source events. tests/work-distance-rules-parity.test.ts asserts saved daily projections reconcile with immutable shift-start/end events and malformed or pending entries do not enter confirmed totals. | This proves committed projection/backup reconciliation, not persistence of an uncommitted boundary-odometer draft. |
| Log Book / Maintenance outbox integration | tests/work-shift-rotate-logbook-integration.test.ts asserts real Dexie outbox replay reaches Maintenance and Log Book once after acknowledgement loss and serializes simultaneous production replays. | This proves downstream outbox idempotency; it is not a rendered swipe or native overlay gesture test. |

**WP-08 boundary:** the operational date changes at exactly 04:00 India time; active trips defer rotation; the eventual rotation preserves operating context and daily-distance allocation. Source/test coverage is mapped above. The rendered boundary acceptance script uses keyboard press("End") for its slider interaction, not a real pointer/touch swipe (WP-03). WP-02 still owns the local odometer-draft recovery gap.

**WPR-0185/WPR-0186 command-boundary reconciliation:** `isOperationalBoundaryPending` is used by the PWA workspace to suppress ordinary controls and present the boundary prompt. Browser `validateDriverTransition` checks the exact boundary for `shift_rotate` but does not reject due-boundary `trip_create` or `shift_end`; Android `WorkDailyBusinessKilometreStore.validateTransition` checks odometer validity only, and `DriverWorkflowFinancialGuards` has no boundary condition. Android `DriverOverlayService.refresh` also computes swipe readiness without a due-boundary check. The existing rendered test proves deferred prompt/rotation ordering, not the two blocked-command outcomes. Keep both requirements OPEN until the Browser and Room command owners reject these commands with no intent/event and the rendered PWA/native states are reconciled.

### WP-09 — Driver GPS capture, accuracy, event identity and recovery

**Canonical mapping:** WPR-0036 is parent/crosswalk only; atomic Driver GPS evidence children are WPR-0165…WPR-0175. WPR-0037 retains independent business-event/GPS-sidecar status semantics; WPR-0102 tracks the 30s-versus-120s Android implementation mismatch; AUTH-11 remains the separate attempt-count authority conflict.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/domain/src/location-evidence.ts; Android FuelLocationCapturePolicy.kt (which also defines LocationEvidencePolicy), DriverWorkflowContract.kt, DriverTransitionPolicy.kt and DriverRecoveryPolicy.kt | tests/location-evidence.test.ts asserts acceptance at 50 metres and 30 seconds, rejection outside either boundary, rejection of future/invalid coordinates and pending status until a valid event-bound fix is verified. Android FuelLocationCapturePolicyTest.kt separately asserts Fuel's 30-second rule and that Driver evidence remains eligible throughout the two-minute retry window. DriverTransitionPolicyTest.kt accepts a reliable Driver fix at +119 seconds and rejects after +120 seconds; DriverRecoveryPolicyTest.kt accepts +119 and rejects +121. | This is a confirmed policy mismatch, not an ambiguous test name: the legacy event/Fuel policy is 30 seconds, while the Driver sidecar policy is 120 seconds. The user-approved strict Driver event-to-fix window is 30 seconds. WPR-0102 remains OPEN. |
| Android DriverLocationCaptureWorker.kt, LocationEvidenceStore.kt, DriverWorkflowPlugin.kt and DriverRecoveryPolicy.kt | DriverLocationCaptureWorkerAcceptanceTest.kt executes the actual WorkManager worker against Room and a dual-provider location source; it asserts startup recovery requeues committed failed evidence and a fresh fix commits a sidecar and schedules Timeline drain. DriverWorkflowNativeGpsBridgeAcceptanceTest.kt asserts six sequential Capacitor captures use six independent native fixes. DriverWorkflowGpsEvidenceTest.kt asserts business action commits while GPS remains pending, recovery does not replay the event, and failed/inaccurate GPS fails only the evidence sidecar. | The worker comment says “original 30-second” but its retry path calls LocationEvidencePolicy.isWithinDriverEventWindow, which is the 120-second Driver policy. DriverWorkflowPlugin uses the 120-second remaining window while capping a wake lock at 30 seconds; the wake-lock cap is not the evidence-age rule. |
| Driver capture attempt policy | DriverLocationCaptureWorker.kt sets MAX_ATTEMPTS=3 and ATTEMPT_INTERVAL_MILLIS=10,000. The user-approved prior direction was 12 bounded attempts at 10-second intervals while retaining the strict 30-second event-to-fix window. | AUTH-11 remains unresolved. Do not silently choose three or twelve, and do not extend the 30-second evidence window to accommodate the retry count. |
| Browser/Room independent sidecar and recovery | tests/driver-workflow-gps-evidence.test.ts asserts immediate business-action commit with pending GPS, invalid-fix isolation, restart recovery without duplicate event/outbox, and publication to derived consumers only after the verified sidecar commits. Android DriverWorkflowGpsEvidenceTest.kt asserts the same independent pending/verified/failed lifecycle. | These tests prove transaction separation and recovery; they do not prove physical phone/OEM provider behavior. |

**WP-09 exact policy discrepancy:** Fuel/legacy embedded event validation uses MAX_FIX_AGE_MILLIS=30,000; the Driver sidecar uses DRIVER_EVENT_WINDOW_MILLIS=120,000. The two-minute acceptance is explicitly asserted by FuelLocationCapturePolicyTest, DriverTransitionPolicyTest and DriverRecoveryPolicyTest. The worker comment and user-approved 30-second Driver contract do not match that sidecar policy. Keep AUTH-11 (3 versus 12 attempts) separate from WPR-0102 (30 versus 120 seconds).

### WP-10 — reverse geocoding, durable enrichment queues, retry and address failure

**Canonical mapping:** WPR-0038, WPR-0074, WPR-0100 and WPR-0101.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| packages/features/timeline/application/timeline-enrichment-queue.ts, timeline-enrichment-reconciliation.ts and timeline-reverse-geocoding.ts | tests/timeline-enrichment-queue.test.ts asserts enrichment is stored separately from the immutable source event; a new 04:00 rotation without GPS is not enqueued; offline tasks remain durable and drain after connectivity returns; transient failure records retry time; IndexedDB reopen recovers pending work; cache reuse is bounded; Fuel purchase remains committed while GPS evidence fails/retries. tests/timeline-enrichment-reconciliation.test.ts repairs incomplete or stale source metadata from authoritative event/GPS and uses monotonic envelope timestamps. | Queue/service tests prove durable state and retry semantics, not the live production provider's availability. |
| Android TimelineEnrichmentStore.kt and TimelineEnrichmentWorker.kt | TimelineEnrichmentStoreTest.kt asserts Room event reconciliation is idempotent, verified independent sidecar GPS can be enqueued after event commit, each eligible Work event is enqueued once, incomplete evidence is repaired, retired network-disabled rows reopen as pending, batches are bounded, only fresh cache entries are reused and persisted backoff determines the next wake. Worker persists retry_wait with exponential backoff capped at six hours and schedules the next durable due item. | Android Room/WorkManager tests do not substitute for production Geoapify verification or a physical device's network/provider behavior. |
| Geoapify proxy: services/geocoder/src/index.ts | services/geocoder/index.test.ts asserts valid coordinates return only a locality label; invalid coordinates are rejected before upstream contact; unapproved origins are rejected; per-IP rate limiting is enforced; upstream error bodies/API keys are not disclosed. | Tests mock the upstream provider. Production geocoder verification is a separate CI/provider gate and must be explicitly green on the final head; PR #108's historical run skipped it. |
| Reverse-geocoding adapter and business-expense runtime | tests/timeline-reverse-geocoding.test.ts asserts provider keys are not exposed, the deployed proxy is selected, missing endpoint fails closed, successful/negative cache works, offline/provider errors degrade to unavailable, non-location events are skipped and cancelled requests do not start. tests/business-expense-enrichment-runtime.test.ts asserts connectivity return wakes a persisted one-shot retry deadline without recurring timers or polling. | This proves proxy and scheduling behavior; no claim is made that a real provider response is guaranteed for every coordinate. |
| Fuel evidence queue and UI | packages/features/timeline/application/fuel-location-evidence-queue.ts and fuel-location-evidence-recovery.ts persist a fuel-scoped evidence identity, enforce the 30-second/50-metre Fuel policy, allow up to five explicit retry preparations and recover interrupted capture without duplicating the purchase. tests/fuel-location-evidence.test.ts asserts purchase-time binding, atomic purchase/evidence state, late-fix rejection, WebView/process recovery, imported-history exclusion, missing-placeholder reconciliation, same-identity retry and denied/timeout capture without geocoder work. | Fuel's five retry preparations are explicit/manual; they do not prove five automatic native retries. Android FuelLocationCaptureWorker.kt has MAX_RETRIES=1 and RETRY_DELAY_MILLIS=15,000, versus the five automatic retries required by the Fuel contract (WPR-0074). |
| Fuel presentation and status feedback | apps/web/src/ui/FuelEntryPanel.tsx owns the rendered Fuel form and durable purchase working copy. The current panel does not call getFuelLocationCaptureStatus or retryFuelLocationCapture and does not render the separate GPS capture/reverse-geocoding status or locality label. | WPR-0100/WPR-0101 remain OPEN: a committed purchase can be correct while the driver still receives no truthful GPS/reverse-geocoding status or locality feedback. Do not treat the form's generic purchase-pending message as GPS status. |

**WP-10 boundary:** Timeline enrichment is separate durable derived data; source DriverEvent and Fuel purchase records are not mutated by reverse geocoding. Retry/backoff, source reconciliation, cache, proxy security and failure states are mapped above. Fuel automatic retry count and Fuel UI status/locality remain open. Production provider verification is distinct from mocked proxy tests.

### WP-08…WP-10 cross-cutting disposition

- WP-08 committed daily-distance projection/backup tests do not close WP-02 uncommitted odometer-draft recovery.
- WP-09's 120-second Driver sidecar window is a confirmed mismatch with the strict 30-second event-to-fix requirement; AUTH-11 attempt count remains a separate unresolved decision.
- WP-10's Timeline reverse-geocode retry is distinct from Fuel GPS capture retry. Do not conflate Timeline's durable exponential backoff, Fuel's five explicit retry preparations and the Android Fuel worker's one retry.
- No production implementation or policy was changed by this audit.


## 27. WP-11…WP-13 assertion-level reverse crosswalk — 2026-12-09

This continuation maps visible controls/forms, native overlay, and Fuel Entry to their production owners and actual inspected assertions. It records evidence boundaries rather than treating a passing suite or a control inventory as whole-surface acceptance.

### WP-11 — swipe bar, gestures, form interaction and all visible controls

**Canonical mapping:** WPR-0040…WPR-0043, WPR-0062, plus feature-specific control requirements already mapped under WP-01…WP-10 and WP-13…WP-19. WPR-0043 remains the shared visible-control/accessibility parent; feature-specific business outcomes remain separate leaf requirements.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| `scripts/assert-visible-controls.mjs`; shared application shell and navigation | The helper enumerates visible buttons, links, inputs, selects, textareas, summaries and ARIA role controls, resolves `aria-labelledby`/label/text and fails controls with no accessible name. `tests/presentation-accessibility-responsive.test.tsx` asserts named primary navigation, current destination, Settings expanded state, global live status, narrow viewport, safe-area CSS, focus-visible styling, minimum navigation target height and wide-screen rail. | Accessible naming and selected shell semantics are not proof that every control has the correct precondition, action, state transition, disabled/pending/success/failure feedback, keyboard/touch operation or assistive-technology behaviour. The responsive test is source/render markup and CSS evidence, not TalkBack/VoiceOver or physical touch acceptance. |
| `packages/application/src/form-definition-inventory.ts`, `shared-form-runtime.ts`, form-definition modules and feature-owned form services | `tests/form-definition-inventory.test.ts` asserts 19 unique versioned definitions, owner/purpose, unique field IDs and exactly one Save/Submit action. `tests/form-definition-conformance.test.ts` loops all 19 forms through field validation, requiredness/max-length checks, interrupted draft recovery, shared-runtime submission and persistent repository reopen/readback. `tests/shared-form-runtime-recovery.test.ts` and `tests/shared-form-runtime-failure.test.ts` assert stable retry identity, duplicate/concurrent submission handling and definitive rejection handling. | Generic definition/runtime tests do not prove every production feature handler, rendered route, Android Room form, or each form's business-specific commit failure. Keep feature-specific assertions in their WPR rows; do not multiply generic tests into 19 fictitious feature failure proofs. |
| Work, Admin, Fuel, Timeline, Performance and Backup presentation owners | Current PR #126 CI's rendered PWA steps exercise the replacement Admin sections/forms, Fuel draft and submission states, Work transitions, Timeline refresh/period controls, Backup/restore, and Performance calculations/refresh. The visible-control inventory's A15 final crosswalk records action/effect and failure evidence by control family, including production persistence-failure/retry paths for the named Admin/Work/Fuel/Finance actions. | A15 is a historical scoped control-family result, not a claim that every current control instance on every runtime is closed. The current register still identifies Fuel GPS/locality (WPR-0100), Timeline sidecar status (WPR-0101), per-trip financial history (WPR-0103), and outstanding platform/accessibility gaps. Each visible control still needs an exact precondition → action → observable effect mapping; synchronous navigation/disclosure must not be assigned invented asynchronous failure states. |
| `packages/features/work/presentation/SwipeActionBar.tsx` and rendered Work acceptance | Work browser acceptance exercises state-aware actions and failure/retry sequences; Android overlay tests exercise native gestures. WP-01…WP-04 and WP-08 crosswalks record that the browser script uses keyboard `.press("End")` for the slider, while the Android overlay suite uses actual native touch/swipe paths. | Keyboard slider completion is not rendered PWA pointer/touch evidence. Android native overlay swipe is not proof of PWA touch inside Android WebView. The PWA pointer/touch path and Android WebView PWA touch path remain separate evidence gaps; do not close them using the native gesture test. |

**WP-11 disposition:** schema, shared form lifecycle, shell accessible naming, selected rendered journeys and several production failure paths are evidenced. Complete per-instance control/action/state crosswalk, remaining feature-specific failure assertions, PWA pointer/touch and assistive/physical-device acceptance remain open. WPR-0043 and WPR-0062 are not closed by the generic control-name script.

### WP-12 — native overlay permission, lifecycle, minimize, dock and restore

**Canonical mapping:** WPR-0044, WPR-0045, WPR-0062, WPR-0064 and WPR-0104, together with the applicable driver-workflow, financial-form and transaction/recovery leaves.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| `android/app/src/main/java/in/samtravels/app/DriverOverlayService.kt`, `DriverOverlayRuntimeFactories.kt`, `DriverOverlayPresentation.kt`, `DriverOverlayBoundsGestures.kt`, `DriverOverlayMinimizer.kt`, `MainActivity.kt` | Service source checks overlay permission before startup, establishes the foreground service, opens the Room-owned workflow/store boundary, observes durable record changes and recovers pending workflow/evidence work. Presentation source confines drag to the header, keeps the slider/form controls separate, renders recorded/pending/needs-attention/GPS status and supports panel/bubble lifecycle. | Source inspection establishes intended ownership and branches, not OEM-specific permission/FGS behaviour, touch pass-through, IME/insets or physical-device reliability. WPR-0104 specifically records the location-permission/foreground-service coupling and absence of a negative test proving PWA transitions remain usable when overlay/location permission is denied on API 34+. |
| Native overlay presentation and workflow tests | `DriverOverlayServicePresentationTest.kt` asserts attached Fare form validation/submission, pending-Fare gating, minimize-to-bubble/restore of the same financial form, presentation gestures that do not dispatch workflow commands/change revision, and interrupted drag isolation. `DriverOverlayServiceRecoveryPresentationTest.kt` asserts expired GPS evidence fails independently after the business action is recorded and Fare/Cancellation Fee drafts survive service recreation. `DriverOverlayWorkflowAcceptanceTest.kt` exercises native overlay workflow swipes; `OverlayBootRestartPolicyTest.kt` covers boot/restart policy. | These are Android emulator/instrumentation assertions. They do not establish physical OEM/OS acceptance, full TalkBack/keyboard/IME and safe-area behaviour, all form states, or rendered PWA touch inside the Android WebView. Keep those boundaries distinct. |
| Shared Room workflow/financial owners and Capacitor bridge | `DriverWorkflowCrossSurfaceEventParityTest.kt`, `DriverWorkflowProcessRestartTest.kt`, `DriverWorkflowParityInterruptionTest.kt`, `DriverTripFinancialPanelPresentationTest.kt` and Room financial/store tests cover shared durable revision, process recovery, native presentation and financial obligations at their specific tested boundaries. | Programmatic Capacitor bridge invocation is not a user gesture in the WebView. The exact WP-07 Android End Shift-with-pending-Fare ordering remains missing; AUTH-15's proposed five-second post-commit Shift End Undo remains unresolved and is not proven by draft/overlay recovery. |

**WP-12 disposition:** automated Android service, native gesture, form, minimize/restore and service-recovery evidence exists. Permission-denial independence from PWA business actions, full accessibility/IME/insets and physical-device/OEM acceptance remain open. Overlay availability is optional and cannot become a prerequisite for valid PWA business transitions.

### WP-13 — Fuel entry and independent GPS/evidence lifecycle

**Canonical mapping:** WPR-0074 (parent/crosswalk only), WPR-0100, WPR-0125…WPR-0129 and WPR-0137…WPR-0139; also WPR-0063/WPR-0064 for external-provider and physical-device gates.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| `apps/web/src/ui/FuelEntryPanel.tsx`, `apps/web/src/business-expense-form-submission.ts`, `packages/application/src/business-expenses-service.ts` and shared form runtime | `scripts/fuel-entry-browser-acceptance.mjs` exercises the rendered purchase form and durable purchase readback. `tests/business-expense-form-submission.test.ts` asserts explicit-submit purchase creation, fixed purchase timestamp/identity and that the purchase result does not wait for GPS completion. `tests/business-expenses-fuel-commit-boundary.test.ts` injects authoritative local commit failure and proves no purchase/GPS start on failure, then one durable purchase on retry. `scripts/fuel-submission-state-browser-acceptance.mjs` covers controlled pending/disabled/failure/retry/duplicate-dispatch states for purchase submission. | Purchase lifecycle and GPS independence are separate from location feedback. Current FuelEntryPanel source does not call the exposed per-purchase `getFuelLocationCaptureStatus` / retry status API and renders no purchase-scoped GPS capture status or reverse-geocoded locality. The controlled purchase-submit harness does not prove GPS status/locality. This is the confirmed WPR-0100 presentation gap; do not add a driver-facing retry/resubmit button. |
| `packages/features/timeline/application/fuel-location-evidence-queue.ts`, `fuel-location-evidence-recovery.ts`, and `apps/web/src/main.tsx` runtime wiring | `tests/fuel-location-evidence.test.ts` asserts purchase-scoped stable evidence identity, event-time binding, independent capture, denied/timeout handling, original 30-second window, interrupted recovery and retry without duplicate purchase. `tests/business-expenses-fuel-evidence-transaction.test.ts` covers atomic purchase/evidence/task transaction boundaries. Timeline queue tests assert enrichment failure does not mutate the purchase. | Browser queue retry preparation is not proof of automatic native retry parity. WPR-0138 requires at most five automatic retries per purchase, same identity, no repeated permission prompt, and the original 30-second window. |
| Android `FuelLocationCaptureWorker.kt`, `FuelLocationCapturePolicy.kt`, Room evidence store and Timeline worker | `FuelLocationCapturePolicyTest.kt` asserts accurate-fix acceptance, >50m rejection, out-of-window/future/invalid-coordinate rejection and expiry after the original 30-second window. `FuelHistoricalRoomParityTest.kt` asserts Room backup/restore preserves canonical Fuel and Work projection inputs. | Current Android worker declares `MAX_RETRIES=1`, while the owner contract requires up to five automatic retries. The inspected test is a policy test, not an Android worker retry-lifecycle instrumentation test. This is a confirmed WPR-0138 cross-runtime implementation/evidence gap; do not describe five explicit browser retry preparations as five automatic Android retries. |
| Fuel calculation/correction owners | `business-expenses-calculations.test.ts` covers decimal-safe quantity/rate and full-tank interval rules; PR #116 historical projection tests cover partial refills, interval completion, corrections and deterministic Full-Cost projection. `business-expense-correction-retry.test.ts` covers append-only correction/retry semantics. | Calculation tests do not prove rendered field explanation, all Android Room correction flows or complete correction-chain backup/readback. Historical Fuel maturation/backfill is already merged and is not being reopened as part of this evidence audit. |
| Geocoder proxy and provider | `tests/timeline-reverse-geocoding.test.ts` and `services/geocoder/index.test.ts` cover adapter/proxy validation, privacy, cache, offline/unavailable and provider-error handling; current PR #126 CI includes a distinct production-geocoder verification job. | Mocked provider tests and a CI endpoint check do not guarantee every live coordinate resolves. Physical-device permission/provider behaviour and owner-run real-account/external acceptance remain distinct from automated evidence. |

**WP-13 disposition:** immutable purchase submission, local commit/retry, independent GPS sidecar and core Fuel calculations have meaningful Browser/Room source and test evidence. Confirmed open items are per-purchase GPS/locality presentation (WPR-0100), Android automatic retry count/lifecycle (WPR-0138), complete feature-specific correction/restore proof and separate physical/live-provider acceptance. Keep purchase success independent from GPS/geocoding status.

**Cross-cutting stop conditions**
- Do not close WP-11 from accessible-name checks or a historical A15 status alone.
- Do not close WP-12 from emulator success or native overlay gestures alone; keep PWA/WebView touch and physical OEM evidence separate.
- Do not close WP-13 from Fuel purchase-submit success; GPS status, locality, automatic retry and purchase commit are distinct lifecycles.
- No production code, tests, schemas, workflows, policy or PR state were changed by this audit continuation.


## 28. WP-14…WP-16 assertion-level reverse crosswalk — 2026-12-09

### WP-14 — offline operation, interruption, reboot and device limitations

**Canonical mapping:** WPR-0053…WPR-0058, WPR-0060…WPR-0064, WPR-0083, WPR-0102, WPR-0137…WPR-0139 and WPR-0165…WPR-0175, plus the applicable event/form recovery leaves. The latter GPS rows distinguish each Driver event trigger and evidence qualification from Fuel-specific retry/locality requirements. The WPR ranges remain canonical; this section does not create new IDs.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| Browser IndexedDB/Dexie: `packages/storage-browser/src/database.ts`, workflow/record repositories and `packages/application/src/driver-workflow-service.ts` | `tests/storage-migrations.test.ts` asserts v1→current and supported intermediate upgrades, future-schema fail-closed without data mutation, atomic upgrade rollback and retry. `tests/driver-workflow-gps-evidence.test.ts` asserts action commit before GPS, sidecar recovery after restart without duplicate event/outbox, and evidence failure isolation. `tests/driver-workflow-parity.test.ts` asserts Work remains locally usable while network provider is unavailable and persisted shift/operational-date recovery. | These prove the named browser database and workflow boundaries; they do not prove every feature's offline form, every owner-specific migration fixture, or every browser/service-worker/browser-engine lifecycle combination. |
| Android Room: `LocalDatabase.kt`, `DriverWorkflowStore.kt`, Room repositories and native recovery gates | `LocalDatabaseMigrationTest.kt` asserts supported Room migrations, interruption rollback/retry and no duplicate Log Book events. `DriverWorkflowProcessRestartTest.kt` exercises Android process/device-restart recovery of pending workflow state. `DriverLocationCaptureWorkerAcceptanceTest.kt` executes WorkManager against Room and both location providers, recovering committed pending/failed evidence and verifying the sidecar without replaying the business event. | Emulator instrumentation is not physical-device proof. OEM Doze/force-stop/background limits, permission revocation while stopped, reboot timing and physical GPS/provider availability remain WPR-0064 manual acceptance. |
| Backup/restore owners: browser snapshot/restore coordinator and Android `NativeBackupRestoreCoordinator`/checkpoint recovery | `tests/backup-restore-failure-recovery.test.ts` asserts interrupted export does not return a partial package, malformed rows are rejected before replacement, interrupted table write rolls back to pre-restore data, and conflicting command evidence does not promote the rejected command. `NativeBackupRestoreCoordinatorTest.kt`, `BackupRestoreTransactionFailureTest.kt`, `NativeBackupStartupRecoveryTest.kt` and the cross-platform restore CI job cover native transaction rollback, startup checkpoint recovery and populated restore boundaries. | A bounded seven-domain semantic fixture is not the complete all-owner populated graph. Live Dropbox account/provider operation is separate; package/restore CI does not prove scheduled real-account backups or all physical-device interruption paths. |
| Diagnostics and network boundary: `packages/core/src/diagnostics.ts`, browser/native diagnostics and shared network gateway | `tests/local-diagnostics.test.ts` and `LocalDiagnosticsTest.kt` assert bounded/privacy-filtered diagnostics and that diagnostic-store failure does not block authoritative workflow work. Network-offline workflow tests assert local business actions do not depend on provider availability. | These are specific non-interference and privacy assertions, not proof of every log/crash-report entry point, OEM offline mode, or all external provider outages. WPR-0060 and WPR-0063 remain bounded to their explicit acceptance scopes. |

**WP-14 disposition:** browser/Room migration, atomic persistence, workflow recovery, backup rollback and emulator WorkManager recovery have concrete assertion evidence. Physical phone/OEM lifecycle, live Dropbox, complete owner-by-owner migration/backup adapter round-trips and the strict Driver GPS sidecar deadline/attempt-policy mismatch remain open. Never label emulator/CI as physical-device acceptance.

### WP-15 — odometer and financial corrections, history and auditability

**Canonical mapping:** WPR-0048, WPR-0051, WPR-0070…WPR-0073, WPR-0077…WPR-0079, WPR-0109…WPR-0121, WPR-0129, WPR-0133…WPR-0136, WPR-0144…WPR-0151, WPR-0152…WPR-0164 and WPR-0220…WPR-0224, plus the applicable feature-specific correction/ledger leaves. Parent headings WPR-0023 and WPR-0066…WPR-0068 are navigational only; the listed child rows carry the independent obligations.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| Trip financial correction: `packages/application/src/trip-financial-correction-service.ts`, correction domain and trip-financial read models | `tests/trip-financial-correction-service.test.ts` asserts append-only Fare correction, preservation of submitted obligation and immutable Work/GPS/odometer/trip lineage, self-only Driver authority, complete Fare/Toll/payer validation, corrected daily-revenue projection/provenance, production form-runtime readback and stale-chain rejection. | This is service/read-model evidence. Rendered correction presentation, full Android correction parity, all actor/identity routes and complete correction-chain backup/restore remain separately required. |
| Historical trip backfill correction: `historical-trip-backfill-correction-service.ts` and historical correction domain | `tests/historical-trip-backfill-correction-service.test.ts` asserts append-only Fare/driver-paid Toll correction and provenance, immutable historical identity/operational date/Work evidence, Admin authority as defined by the historical service contract, stale-chain rejection and refreshed verified daily Fare revenue. | Do not infer that a current Admin identity/role is valid from a generic or legacy service actor option. The master register's open Admin-section/actor-provider authority question remains unresolved; no role policy is changed here. |
| Fuel purchase correction and historical interval projection | `tests/business-expense-correction-retry.test.ts` asserts stable target/chain revisions for ambiguous retries and rebuilds Fuel quantity/cost-per-km intervals after corrected price. PR #116's historical Fuel projection tests cover full/partial interval, correction, retry and Full-Cost recalculation. | The correction chain's full Android WebView presentation, Room correction parity and populated backup/restore lineage remain separate. Fuel historical maturation is already merged; it is not reopened by this audit. |
| Other feature-owned corrections: Compliance, Maintenance, Finance and business expenses | Existing rendered Compliance correction and Maintenance correction browser acceptance plus feature correction/service tests prove their specifically named correction/reason/source-immutability/projection cases. Finance payment/reversal tests prove their ledger reversal and no-partial-write cases. | Do not generalize one Compliance review, Maintenance correction or Finance reversal assertion to every create/renew/rate/payment/prepayment/settlement operation. Each feature-owner correction path must remain linked to its own WPR leaf and its exact rendered/Room/backup evidence. |
| Odometer history and daily-distance projection: `WorkDailyBusinessKilometreStore`, Work distance rules and immutable event source | Work-distance parity and backup tests assert confirmed shift distance is projected from source events and saved daily rows reconcile with those events. WP-08 tests prove committed 04:00 rotation allocation and restore. | The product decision on whether a historical odometer correction restates subsequent shift allocations remains open. The component-local odometer drafts also remain unproven across navigation/process/WebView recreation (WP-02/WPR-0023). Do not silently recalculate history or claim draft recovery. |

**WP-15 disposition:** several high-value trip-financial, historical-trip and Fuel correction services have direct append-only, lineage, idempotency and projection assertions. Full feature-by-feature rendered correction/actor/Room/backup reconciliation remains open; historical odometer allocation is an owner decision, not an implementation assumption.

### WP-16 — Timeline, reports, operational-day assignment and downstream calculations

**Canonical mapping:** WPR-0038, WPR-0048, WPR-0051, WPR-0071…WPR-0078, WPR-0084…WPR-0093, WPR-0100…WPR-0103, WPR-0106…WPR-0129, WPR-0133…WPR-0139, WPR-0144…WPR-0151 and WPR-0152…WPR-0164. These ranges retain source-specific Finance/Admin/Fuel/odometer inputs and downstream calculation requirements without counting decomposed parent headings WPR-0066…WPR-0068 as leaves.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| Timeline projection/read model: `packages/features/timeline/application/timeline-projection-service.ts`, Timeline presentation and enrichment | `tests/timeline-projection-service.test.ts` asserts production Dexie readback, explicit unavailable states for Finance/Vehicle evidence, deterministic projection after snapshot restore/database restart, complete parity oracle and rejection of malformed persisted events. `tests/timeline-event-display.test.ts` asserts 04:00 rotation is GPS-not-required, GPS-required absence differs from not-applicable, and legacy rotation GPS remains readable. | Timeline does not yet consume the authoritative current GPS sidecar status in the detail/card read model (WPR-0101); a pending sidecar can be confused with missing/failed evidence. Per-trip immutable Fare/Toll/Parking/payer/net-earnings history is not joined into Timeline detail (WPR-0103). Geocoding status is not GPS capture status. |
| Work/Shift → operational date/distance → Maintenance/Full-Cost/Performance | `tests/driver-workflow-parity.test.ts`, Work distance rule parity tests and Android Room projection/backup tests assert Asia/Kolkata 04:00 operational-date persistence, local offline state, shift restart, confirmed distance projection and backup reconciliation. Full-Cost tests assert immutable trip operational-date linkage, active-day/zero-distance handling, boundary-distance withholding and stale/mixed-revision rejection. | These tests prove the tested persisted facts/projections; they do not prove every Timeline/report consumer or the uncommitted odometer working-copy recovery gap. |
| Operating and Full-Cost Breakeven: Full-Cost/Operating services, source adapters and readiness panels | `tests/full-cost-breakeven-service.test.ts` asserts per-vehicle Fuel rates, Maintenance accrual, dated expenses, annual allocation, immutable trip operational date, active-day zero-distance and boundary-distance withholding, and mixed-revision/stale-pair rejection. Dedicated Full-Cost source-isolation, source-failure, zero-distance Maintenance and paid-challan-date tests cover independent failure/eligibility boundaries. The two outputs remain distinct; traffic challans are excluded from Operating Breakeven and paid-only in Full-Cost. | Unit/service assertions do not by themselves prove every rendered Performance explanation or all Browser/Room restored projection variants. Preserve source-specific withheld reasons; never substitute one breakeven output for the other. |
| Performance, Driver Target and Passbook: calculation service, readiness and rendered Performance screen | `tests/performance-readiness-source-failures.test.ts` asserts one failed source withholds only its dependent output while independent revenue/cost/EMI outputs remain. `tests/performance-calculation-driver-target-service.test.ts` asserts period/lifetime Full-Cost target positions, withholding when Full-Cost is incomplete, and propagation of historical Fuel correction to affected P&L/target. The current CI rendered Performance workflow verifies calculation and refresh lifecycle at its named scope. | Current owner-contract reconciliation still records WPR-0088 target-proration mismatch, WPR-0089 rendered withheld-status/reason acceptance gap and WPR-0090 Passbook daily pacing gap. The approved target is a fixed monthly surplus above Full-Cost Breakeven; active days affect classification/averages and first-month-only proration, not later-month target proration. A passing calculation suite does not erase these contract-vs-implementation findings. |
| Time and duration presentation: Work workspace, overlay and Location/State Timing | WPR-0106…WPR-0108 decompose persisted elapsed-time continuity, suspicious wall-clock/boot-anchor movement and Asia/Kolkata live clock/HH:mm:ss presentation. Source inspection found browser elapsed calculation but no DriveScreen render wiring; Android overlay elapsed timer exists but live wall-clock presentation and >23-hour rendered assertions were not found. | Background/reboot elapsed parity, clock-integrity uncertainty and rendered clock formatting remain open. 04:00 operational-date tests are not timer or wall-clock integrity tests. Do not add a prominent Work-screen timer contrary to the approved mobile UX. |

**WP-16 disposition:** Timeline/Full-Cost/Performance calculation and source-readiness paths have substantive service and parity evidence, but Timeline sidecar and per-trip detail, target-proration/Passbook/readiness presentation, all-consumer provenance, and time/clock rendering remain open. The fixed monthly Driver Target rule and separate Operating/Full-Cost contract remain binding.

### WP-14…WP-16 cross-cutting disposition

- A passing restore or calculation test proves only its populated fixture, source adapters, and assertions; it does not close all feature correction, every owner participant, all downstream reports, or physical-device acceptance.
- GPS evidence, geocoding, immutable event history and financial readback are separate axes and must remain separately represented.
- No product formula, historical correction policy, odometer allocation policy, actor authority, production code or test was changed by this documentation crosswalk.


## 29. WP-17…WP-19 assertion-level reverse crosswalk — 2026-12-09

### WP-17 — Browser/Android parity, backup/restore and migrations

**Canonical mapping:** WPR-0053…WPR-0058, WPR-0063…WPR-0064, WPR-0078, WPR-0082…WPR-0083 and the feature-specific persistence/restore leaves.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| Browser IndexedDB and Android Room ownership: `packages/storage-browser`, Android `LocalDatabase`/Room repositories, Capacitor runtime resolver and feature backup participants | `tests/canonical-backup-participant-inventory.test.ts` asserts the owner→feature→restore-validator inventory, Browser/Room schema versions and every persistent feature's record-schema/migration owner. `NativeBackupCoverageTest.kt` asserts versioned owner-specific participants, snapshot revision matching persisted Driver state, unknown/duplicate/missing participants, unregistered Room entity/adapter rejection and restore rollback. | Registry/static inventory checks do not alone prove every participant's real production export/import round-trip or every runtime selection branch. The Browser-only PWA must use IndexedDB; installed Android WebView and overlay must share Room and must not fall back to writable IndexedDB. Keep those runtime negative cases separate. |
| Portable backup package and cross-runtime crypto/validation | `tests/native-backup-v2-interoperability.test.ts` asserts Android-generated v2 package decryption/validation in TypeScript, deterministic writer parity, recovery-only package handling and production Browser restore of a TypeScript-produced package with pre-checkpoint failure rejection. `SharedSemanticBackupValidatorParityTest.kt` and `tests/semantic-backup-lifecycle-fixture-validator-parity.test.ts` assert the shared populated fixture and identical malformed/dangling/wrong-owner/broken-lineage rejection matrix. | Validator parity is not a populated all-owner lifecycle. `SharedSevenDomainBackupLifecycleTest.kt` is explicitly a seven-domain fixture; do not describe it as the complete all-11-owner graph. The 11-participant manifest does not mean every participant has been proven in one populated cross-runtime restore. |
| Restore and recovery: Browser coordinator, Android native coordinator/checkpoint journal and Room participants | `tests/backup-restore-failure-recovery.test.ts`, `NativeBackupRestoreCoordinatorTest.kt`, `BackupRestoreTransactionFailureTest.kt`, `NativeBackupStartupRecoveryTest.kt` and the cross-platform encrypted backup restore CI job assert their respective malformed-package, pre-mutation validation, interrupted replacement rollback, restart recovery, re-export and cross-runtime restore boundaries. | Exact assertions apply to the fixtures and participants named by each test. Real Dropbox OAuth/upload/download/scheduled backup/restore remains a live external gate (WPR-0063); physical device interrupted restore remains WPR-0064. |
| Migration ownership: Browser database schema and Android Room schema/migration registry | `tests/storage-migrations.test.ts` asserts supported Browser v1/v2/v3/v4 upgrades, preservation, future-version fail-closed, injected atomic rollback and retry. `LocalDatabaseMigrationTest.kt` asserts Room supported upgrades, interrupted rollback/retry and no duplicate Log Book events. | Full per-feature historical data fixtures, every adapter upgrade/downgrade compatibility and all owner-specific restore relationships still require crosswalk. No destructive fallback is permitted. |

**WP-17 disposition:** Browser/Room schema ownership, participant registration, selected cross-runtime crypto/validator parity, seven-domain restore lifecycle and rollback/recovery have substantial automated evidence. Full populated all-owner graph, every participant round-trip, live Dropbox and physical-device restore remain open and are not inferred from CI.

### WP-18 — accessibility, diagnostics, security and failure feedback

**Canonical mapping:** WPR-0043, WPR-0060, WPR-0062…WPR-0064, plus each feature's own failure-feedback and privacy leaves.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| Browser/native diagnostics: `packages/core/src/diagnostics.ts`, `packages/storage-browser/src/local-diagnostics.ts`, Android `LocalDiagnostics.kt` | `tests/local-diagnostics.test.ts` asserts bounded retained records, sanitized metadata, token normalization and that diagnostics-storage failure does not block authoritative workflow commit. `LocalDiagnosticsTest.kt` asserts bounded/sanitized records and Room workflow commit despite diagnostics failure. `tests/stage-5-diagnostics.test.ts` asserts payload/label/handler omission, identifier normalization, bounded duration and deterministic dependency-impact reporting. | These tests cover the shared diagnostics owner and named fields; they do not prove every production log, crash report, native exception or provider diagnostic path is redacted. Diagnostics remain excluded from business backup and must never contain coordinates, credentials, tokens or financial/business payloads. |
| Shared shell and visible control accessibility | `tests/presentation-accessibility-responsive.test.tsx` asserts primary navigation names/current state, Settings expansion, global live status, safe-area/focus-visible rules, narrow viewport and wide-screen navigation. `scripts/assert-visible-controls.mjs` checks accessible names on visible controls in its invoked rendered journeys. | Neither is full assistive-technology acceptance. No complete TalkBack/keyboard/IME/text-scaling/contrast/reduced-motion/OEM evidence was found in the inspected suite. WPR-0062 remains open; accessible-name checks do not establish action semantics or all focus order. |
| Security and external boundary: geocoder proxy, runtime bridge, backup crypto and permission adapters | `services/geocoder/index.test.ts` asserts invalid coordinates rejected before upstream contact, unapproved origin rejection, rate limiting and no disclosure of upstream error body/API key. Backup crypto/interoperability tests assert authentication/tamper/wrong-key failure. Kotlin architecture tests reject unapproved Room/Capacitor declarations and dynamic class loading outside adapters. | These are bounded proxy/crypto/architecture assertions, not a complete threat-model, penetration, device-keystore, exported-component, WebView-origin, log/crash telemetry or all native permission audit. WPR-0063 live provider and WPR-0064 physical device remain separate. |
| Feature-owned failure feedback and recovery | The A15 control inventory maps named rendered Admin/Work/Fuel/Timeline/Performance/Backup journeys to their production assertions. The master WPR rows retain separate action-specific gaps, including Fuel GPS/locality and Timeline sidecar/readback. | Do not substitute a shared generic failure harness for production feature wiring. Keep GPS sidecar, geocoding, business commit and diagnostics failures as distinct states. |

**WP-18 disposition:** shared diagnostics non-interference/privacy, selected shell accessibility and geocoder/crypto security assertions are proven at their named boundaries. Full assistive technology/physical-device acceptance, complete diagnostics/log-entry redaction, broad security verification and feature-by-feature feedback remain open.

### WP-19 — component-level and layer-level architectural independence

**Canonical mapping:** WPR-0061, WPR-0078, WPR-0079, WPR-0081…WPR-0083 and the applicable owner-specific dependency/registration leaves. Historical G-01…G-24 and Phase 4B Groups 1–16 remain source matrix identifiers, not extra WPRs.

| Production owner/source | Existing test and actual assertion | Evidence boundary / uncovered assertion |
|---|---|---|
| TypeScript dependency parser/policy: `scripts/architecture-import-parser.mjs`, `architecture-import-policy.mjs`, `scripts/check-architecture.mjs` | `tests/architecture-import-parser.test.ts` asserts alias resolution, rejection of persistence imports outside storage adapters, public feature entrypoints, capability-owned sublayers, inward dependencies, static/re-export/dynamic/CommonJS import collection, malformed-source fail-closed behaviour, TSX parsing and browser persistence API detection. `tests/architecture-import-policy.test.ts` asserts public index access and rejection of private feature implementation imports. | Static parser tests prove listed import patterns, not runtime feature replaceability, all dependency-injection registrations, complete responsibility ownership or absence of duplicate business semantics in every reachable path. |
| Kotlin boundary enforcement: `KotlinArchitectureBoundaryTest.kt` and production source scanners | Tests assert Room DAO access stays inside approved gateways, platform-neutral Kotlin rejects Android/Room/Capacitor/I/O imports, Room/Capacitor declarations stay in adapters, reflection/Dex dynamic loading is rejected and production Kotlin sources respect the shared-foundation boundaries. | These are enforceable static/source rules. They do not prove every UI/service owner has a narrow replaceable API, or all platform runtime paths are exercised. |
| Feature/public API and shell boundaries: feature manifests/index exports, `scripts/check-ui-shell-boundaries.mjs`, shared runtime registries and architecture CI job | Architecture CI runs the production boundary checks; focused import and shell tests assert prohibited dependency edges and approved public entrypoints. | A green architecture gate is a regression guard for its implemented rules, not a universal 10/10 architecture certificate. Feature extension lifecycle, runtime registration, persistence owner mapping and actual production composition need their own WPR/source/test evidence. |
| Historical architecture and Phase 4B registers | G-01…G-24, Phase 4B Groups 1–16 and the related batch/gap IDs are preserved as historical/source-specific records and linked to canonical WPR destinations in the master register. | Their old status cannot be copied forward without current source and exact-head evidence. Every remaining matrix child must map to a leaf WPR or be explicitly classified as historical, duplicate, superseded, proposal, N/A or deferred. |

**WP-19 disposition:** TypeScript and Kotlin static architecture boundaries and CI enforcement have concrete negative/positive assertions. Complete production-owner/public-API/registration/replaceability evidence and exhaustive G-/Phase-4B child-row reconciliation remain open. Do not claim architectural completion from a green static gate alone.

### WP-17…WP-19 cross-cutting disposition

- Keep the seven-domain semantic restore fixture, 11 registered backup participants, and full all-owner backup acceptance as three different claims.
- Keep automated diagnostics/security assertions separate from full threat-model and physical-device acceptance.
- Keep static architecture enforcement separate from runtime component replaceability and production ownership proof.
- No production code, tests, schemas, migrations, workflows, product policy or PR state changed in this documentation crosswalk.


## 30. WP-09 Driver event-scoped GPS evidence atomicity supplement — 2026-12-09

The master register now decomposes former compound WPR-0036 into WPR-0165…WPR-0175. This section is the production-owner and assertion-level reverse crosswalk for those children. It does not change GPS policy or implementation.

| Atomic requirement | Production owner / path | Existing assertion evidence | Remaining evidence boundary |
|---|---|---|---|
| WPR-0165 — shift_start evidence | Work/Shift transition coordinator; `packages/domain/src/location-evidence.ts`; Android `DriverLocationCaptureWorker.kt` / `LocationEvidenceStore.kt` | `tests/driver-workflow-gps-evidence.test.ts`; Android `DriverWorkflowGpsEvidenceTest.kt` covers selected pending/verified/failed sidecar lifecycle. | Isolated shift_start trigger-to-fresh-fix assertion and rapid-event non-reuse must be explicit on Browser and Room. |
| WPR-0166 — shift_end evidence | Work/Shift transition coordinator and event-scoped evidence store | Shared event-evidence tests and Android Room sidecar tests provide partial evidence. | Do not infer shift_end trigger coverage from shift_start; direct event/fix identity assertion remains open. |
| WPR-0167 — trip_create evidence | Work/Trip transition coordinator; event-scoped evidence store | `tests/driver-workflow-gps-evidence.test.ts`; `DriverWorkflowV2Test.kt` asserts distinct trip_create event; Android cross-surface event tests cover selected transition paths. | A transition assertion is not automatically a fresh native fix assertion; direct trigger-to-fix proof remains open. |
| WPR-0168 — start_ride evidence | Work/Trip transition coordinator; Android `LocationEvidenceStore.kt` and native bridge | `DriverWorkflowNativeGpsBridgeAcceptanceTest.kt` asserts six sequential Capacitor captures use six independent native fixes; domain evidence tests assert event identity. | Keep Start Ride distinct from trip_create; rendered trigger-to-fresh-fix proof on both runtimes remains open. |
| WPR-0169 — end_ride evidence | Work/Trip transition coordinator and event-scoped evidence store | Browser Driver GPS sidecar tests and Android `DriverWorkflowGpsEvidenceTest.kt` cover selected sidecar lifecycle. | Isolated End Ride trigger/fix identity assertion on both runtimes remains open. |
| WPR-0170 — cancel_ride evidence | Work/Trip transition coordinator and event-scoped evidence store | Domain event-identity tests and Android workflow event tests provide partial evidence. | Isolated cancellation-trigger capture and cross-event non-reuse remain open on both runtimes. |
| WPR-0171 — ≤50m accuracy | `packages/domain/src/location-evidence.ts`; Android Driver evidence policy/verifier | `tests/location-evidence.test.ts` accepts 50m and rejects 50.1m. | Android sidecar boundary parity must be asserted after WPR-0102 correction; direct command validation alone is not sidecar parity. |
| WPR-0172 — ≤30s event age | Browser evidence verifier; Android `LocationEvidenceStore.kt`, `DriverTransitionPolicy.kt`, `DriverRecoveryPolicy.kt`, `DriverLocationCaptureWorker.kt` | `tests/location-evidence.test.ts` asserts exact 30s boundary and stale/future rejection. Android `DriverTransitionPolicyTest` and `DriverRecoveryPolicyTest` accept +119s. | Confirmed Android mismatch: 120s sidecar acceptance contradicts the 30s contract. WPR-0102 owns the implementation correction and exact-head regression. |
| WPR-0173 — immutable original timestamp | Event `transitionAt`; Browser verifier; Android `LocationEvidenceStore.kt` and worker deadline | Browser/Android sidecar tests bind evidence to subject identity and transition time. | Add negative assertions for every retry, reschedule and reactivation path to ensure none refreshes the original timestamp. |
| WPR-0174 — no cross-event fix reuse | Browser `location-evidence.ts`; Android `LocationEvidenceStore.kt`; native bridge capture coordinator | Android `DriverWorkflowNativeGpsBridgeAcceptanceTest.kt` asserts six sequential captures use six independent fixes; evidence-store tests assert subject identity. | Full Browser/Room rapid-action, duplicate and replay matrix remains open. |
| WPR-0175 — no continuous tracking | Work/Trip capture adapters; Android Driver GPS worker/bridge; lifecycle/location adapters | Source inspection and event-triggered worker tests provide bounded evidence. | No exhaustive negative runtime assertion proves all surfaces avoid background tracking; physical-device and source-scan evidence remain open. |

**Policy and authority separation:** the six event triggers and 50m/30s acceptance rules come from Location/State Timing §§1–5 and Driver Workflow §8. The confirmed 30s-versus-120s implementation mismatch is WPR-0102. The three-versus-twelve bounded-attempt authority conflict remains AUTH-11. Neither attempt-count option is selected here, and attempt count must not widen the original 30-second evidence window.

**Acceptance status:** this supplement makes the children traceable; it does not close them. Browser/domain boundary tests, Android Room lifecycle tests, rendered PWA gesture tests, Android emulator worker tests and physical-phone/OEM behaviour are distinct evidence classes. Passing CI does not substitute for the missing Android 30-second boundary, every individual trigger, all permission/reboot branches or manual device acceptance.



## 31. WP-02 / WP-09 atomic-leaf reverse mapping correction — 2026-12-09

The master register's first two atomicity split batches require the WP crosswalk to point to leaf destinations rather than only the former compound parents.

- WP-02 odometer working-copy requirements map to WPR-0152…WPR-0164: six shift-start leaves, three shift-end leaves and four draft/recovery leaves. The shift-start/end/rotation draft fields remain unimplemented as durable working copies in the inspected `DriverWorkflowPanel.tsx`; the current tests prove committed odometer facts, not draft recovery. WPR-0176…WPR-0186 now map the 04:00 rotation/deferred-confirmation workflow as atomic leaves.
- WP-09 Driver event-scoped GPS requirements map to WPR-0165…WPR-0175: six independent event triggers, 50m accuracy, 30s original-event age, immutable timestamp, no cross-event fix reuse and no continuous tracking. WPR-0037 remains the sidecar/business-event independence/status requirement. WPR-0102 remains the confirmed Android 120s-vs-30s mismatch; AUTH-11 remains independent.
- These are crosswalk corrections only. They do not close any residual acceptance row or establish Android policy parity.


## 32. WP-08 / Phase 4B time-and-rotation reverse-map correction — 2026-12-09

WPR-0024…WPR-0026 are parent/crosswalk-only after the third atomicity split. WP-08 and its source/test reverse map now point to WPR-0176…WPR-0186. The tests named in the parent section prove selected Browser/domain and Android boundary/rotation paths; they do not close due-marker persistence across reboot, all financial deferral combinations, duplicate replay/daily allocation, boundary-specific new-trip/End-Shift rejection or rendered prompt ordering. Those child rows remain independently open where their evidence is missing.


## 33. WP-05…WP-07 Fare and Cancellation Fee atomic-leaf reverse-map correction — 2026-12-09

- WP-05 cancellation-fee acceptance maps to WPR-0194…WPR-0197 (next-trip gate, mandatory obligation, explicit-zero validity and no Toll/Parking fields), plus WPR-0182 (04:00 pickup/cancellation-fee deferral), WPR-0188 (manual End Shift gate) and the existing cancellation event requirement WPR-0032.
- WP-06 completed-trip financial acceptance remains mapped to WPR-0033…WPR-0035 and the separate form, correction and source-link requirements. WPR-0191…WPR-0193 capture the independent pending-Fare progression/late-submission rules and are cross-linked to WP-07 where relevant; they do not redefine Fare/Toll/Parking validation.
- WP-07 manual End Shift/Fare distinction maps to WPR-0187…WPR-0190 and WPR-0191…WPR-0193, with WPR-0188 also referenced by WP-05. The Android pending-Fare End Shift success path remains unproven; source-level guard parity is not an acceptance pass.

These are reverse-crosswalk corrections only. The master register §12.73 contains the atomic leaf definitions and their exact evidence boundaries. None is marked Verified solely because the mapping now resolves.


## 34. WP-07 parent-child closure correction — 2026-12-09

The WP-07 reverse map now resolves the former WPR-0022 parent to WPR-0158…WPR-0160 (shift-end odometer requirements), and the boundary/End Shift/Fare leaves to WPR-0183…WPR-0193. The master WPR-0007 crosswalk also includes WPR-0186 for the due-boundary End Shift block. This corrects navigation only; the odometer draft persistence and Android pending-Fare End Shift acceptance gaps remain open.


## 35. WP-03…WP-06 and PR #99 reverse mapping correction — 2026-12-09

The canonical WPR-0030…WPR-0035 parents are now crosswalk-only. Use the atomic children below for requirement-level acceptance; retain the earlier WP and PR #99 evidence descriptions as historical source/test context, not as proof that every child is closed.

| Owner checklist | Current canonical requirement mapping | Evidence boundary / disposition |
|---|---|---|
| WP-03 — trip creation / pickup approach | WPR-0198…WPR-0201; trip-create GPS sidecar WPR-0167; gesture parents WPR-0004 and WPR-0011. | Manual command/state and immutable snapshot assertions exist. Negative no-auto-trip and no-pickup-arrival assertions, rendered PWA touch gesture and Android WebView gesture remain open where mapped. |
| WP-04 — Start Ride / active ride / End Ride | WPR-0202…WPR-0205 and WPR-0210…WPR-0214; GPS sidecars WPR-0168/WPR-0169; gesture parents WPR-0004/WPR-0011. | Domain/native lifecycle assertions cover selected transitions. Exact post-Start-Ride Cancel Ride rejection, interval-duration projection, durable Fare presentation ordering, pending-Fare recovery and rendered PWA swipe in Android WebView remain distinct acceptance checks. Legacy v1 cancellation compatibility must not be conflated with the v2 rule. |
| WP-05 — cancellation / cancellation fee / continuation | WPR-0206…WPR-0209; WPR-0182, WPR-0188 and WPR-0194…WPR-0197; cancellation GPS sidecar WPR-0170. | Pickup cancellation and return-to-shift assertions exist. Explicit post-Start-Ride rejection, no replacement-trip synthesis and complete rendered cancellation-fee feedback remain open. Fee gate/obligation/zero-validity/form-shape rows remain independently mapped. |
| WP-06 — completed-trip financial facts / correction / recovery | WPR-0210…WPR-0224; existing WPR-0041, WPR-0042, WPR-0098 and WPR-0103; source-link/correction and backup requirements remain linked. | Fare/Toll/Parking fixture and service tests cover selected rules, submission identity and append-only correction behaviour. Customer-paid pass-through calculation, full Room parity, rendered correction feedback and populated correction-chain encrypted restore remain open. |

**Related WP-07 linkage:** WPR-0187…WPR-0193 remain the manual End Shift and pending-Fare continuation leaves. WPR-0191…WPR-0193 overlap the completed-Fare progression boundary but do not replace WPR-0215…WPR-0219 amount/payer rules. Keep WP-05's WPR-0188 cross-reference and WP-06's financial source/correction mapping intact.

**PR #99 reverse mapping:** the historical PR_99_IMPLEMENTATION_EVIDENCE_MATRIX rows for Trip and trip-financial records, Work/Shift PWA actions, Work trip financials/cancellation fee and Log Book event linkage now point to the WPR children listed above. PR #99 remains a historical evidence baseline; its tests may be reused only for assertions they actually execute. The matrix's older statement that trip/fare correction was not implemented is superseded for current code by the current correction service and its tests, but it remains accurate as a historical audited-baseline statement. Current correction acceptance is still partial: rendered correction presentation, Android/Room parity and populated correction-chain backup/restore are not closed by the historical PR #99 evidence.

These are navigation and evidence-boundary corrections only. They do not upgrade any child to Verified, do not reopen PR #99 and do not alter its merged state. The canonical definitions and structural inventory are in whole-product register §12.74.


## 36. WP-03…WP-06 source/assertion verification batch — 2026-12-10

This batch re-inspected the current Browser/domain, rendered PWA acceptance and Android Room/overlay assertions behind §35. It refines evidence claims only; it does not promote a WPR child to Verified or change product policy.

| Owner checklist / requirement family | Production path and assertion actually inspected | What this evidence proves | What it does not prove / remaining acceptance |
|---|---|---|---|
| WP-03 — WPR-0198…WPR-0201; GPS child WPR-0167 | `tests/driver-workflow-v2.test.ts` test “captures Work Driver context at shift start and immutable trip context at trip creation” dispatches `trip_create`, then asserts `going_to_pickup`, activeTripId, shift/Driver/assignment/Vehicle snapshot and operationalDate. `DriverWorkflowV2Test.kt` asserts the same native Room state and immutable context. `scripts/work-trip-entry-acceptance.mjs` performs the rendered “Going to pickup” swipe, then asserts exactly one trip-create event survives denied GPS and that retry verifies its sidecar without duplicating the event. | Manual trip creation, pickup state, immutable context and independent GPS retry have direct Browser/domain, Android Room and rendered PWA evidence. | These inspected assertions do not provide a dedicated negative assertion that no pickup-arrival event is emitted, nor do they prove PWA pointer/touch gesture inside Android WebView. Keep those requirements open. |
| WP-04 — WPR-0202…WPR-0205 and WPR-0210…WPR-0214; GPS children WPR-0168/WPR-0169 | Browser v2 test asserts `start_ride` → `trip_active`, `end_ride` → `shift_active`, and a durable pending completed-trip financial obligation linked to the End Ride event. Rendered Work acceptance performs Start trip and End trip swipes, checks the visible Fare/financial gate, then submits Fare/Toll/Parking and reads back amounts, payer fields, Driver attribution and immutable trip context. Android `DriverWorkflowV2Test.kt` asserts native state transitions, event types, pending-Fare block and no queued next-trip intent before Fare submission. Android overlay acceptance performs native Start/End swipes. | Selected lifecycle transitions, pending-Fare obligation, PWA financial readback and native transition execution have concrete assertions. | The inspected tests do not establish the post-Start-Ride Cancel Ride rejection across both runtimes, complete interval-duration projection, or rendered PWA gesture inside Android WebView. Those remain separate child-level checks. |
| WP-05 — WPR-0206…WPR-0209; WPR-0182/WPR-0188/WPR-0194…WPR-0197; GPS child WPR-0170 | Browser v2 test creates a second pickup trip, cancels it, asserts return to `shift_active`, a durable cancellation-fee obligation linked to the same trip context, absence of Toll/Parking fields, End Shift rejection while the fee is pending, and successful zero-fee resolution. Rendered PWA acceptance submits a cancellation fee and checks persisted ID, amount, Driver attribution and context. Android v2 test asserts cancellation returns to `shift_active`, persists the fee obligation without Toll/Parking, and accepts zero. Android overlay test invokes the native Cancel ride action and resolves the fee. | Pickup cancellation, durable fee obligation, zero validity and selected PWA/Room/native paths are directly asserted. | The inspected paths do not provide a complete negative matrix for cancellation after Start Ride, no replacement-trip synthesis across all retry/restore paths, or every rendered cancellation-fee feedback state. Keep these open. |
| WP-06 — WPR-0210…WPR-0224 plus WPR-0041/WPR-0042/WPR-0098/WPR-0103 | Rendered PWA acceptance enters Fare, optional Toll and Parking, selects separate payer values, forces a persistence-failure/retry path, and verifies the submitted obligation's amount, payer, Driver attribution and immutable trip context. It then exercises a Fare correction and asserts the original source amount remains unchanged while a reasoned correction record and corrected projection appear. Browser v2 service assertions cover zero Fare and trip-financial obligation identity; Android v2 asserts zero Fare and cancellation-fee persistence. | The named PWA completed-trip financial submission and correction path has rendered, read-after-write and immutable-source assertions. | The inspected Android v2 assertions do not prove parity for every Fare/Toll/Parking payer combination or the populated correction-chain encrypted backup/restore path. Do not infer those from the PWA or service tests. |

### Specific inventory correction: native GPS matrix cardinality

`DriverOverlayWorkflowAcceptanceTest.eachNativeOverlayTransitionRecordsImmediatelyWhileGpsEvidenceRunsIndependently` is labelled a six-event GPS matrix in its fixture name/comment, but its inspected `expected` list contains five transitions: `trip_create`, `cancel_ride`, `trip_create`, `start_ride`, and `end_ride`. It does not include `shift_start` or `shift_end`. Its assertions do prove immediate native business commit, unique event IDs, independent pending/verified sidecars, no embedded GPS in the immutable event, one outbox row per listed transition and no duplicate action. Do not cite this test alone as six-trigger coverage. The separate Android v2 lifecycle test includes shift start/end in its seven-event workflow, but its unique-fix assertion is not a substitute for the native overlay's omitted trigger-specific acceptance.

**Disposition:** §35 remains the canonical reverse map. This batch adds assertion-level specificity and corrects the native matrix evidence boundary. WP-03…WP-06 remain partially evidenced/open where stated; no source, test, schema or workflow code was changed.
