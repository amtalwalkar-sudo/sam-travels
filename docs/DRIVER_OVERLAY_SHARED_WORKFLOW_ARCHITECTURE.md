# Driver Overlay Shared Workflow Architecture Refactoring

## Status and dependency

This is a stacked architecture initiative based on PR #148's current head
`3615ff77ff89fadf8a8f353b8311d290add86e63`. PR #148 remains open, draft,
and unmerged. This branch does not replace or modify PR #148. Its base is the
PR #148 head branch until that dependency is integrated. Keep this PR draft
and unmerged. PRs #116 and #117 are out of scope.

The initial audit is read-only. Findings below distinguish confirmed source
facts from unresolved hypotheses. Production changes begin only after the
responsibility and persistence boundaries are mapped sufficiently to preserve
the existing Room transaction contract.

## Cross-client pending financial form recovery

The shared v1 form contract allows a durable working copy to be
`in_progress`, `pending`, `saved`, or `submitted`. A PWA submission first
persists an immutable `pending` intent containing its operation ID, submitted
timestamp, payload values, and canonical payload fingerprint. The application
service then commits the financial obligation and continuation atomically;
the working copy is acknowledged as `submitted` afterward. If the process
stops between those writes, the PWA replays the same operation and payload.

The native Room adapter previously accepted only `in_progress` and
`submitted` financial drafts. That meant a PWA-originated pending submission
could not be resumed through the overlay, despite both clients using the same
working-copy record format.

The current implementation slice:
- Allows the native adapter to reopen a pending v1 financial working copy.
- Verifies the pending action, exact values, submitted timestamp, operation
  identity, and canonical payload fingerprint before resuming it.
- Commits the obligation, working-copy acknowledgement, and continuation in
  the existing Room transaction, preserving the PWA operation ID and
  submitted timestamp.
- Rejects a changed payload without modifying the pending copy or obligation.
- Adds real Room acceptance tests for completed-trip and cancellation-fee
  pending intents, including replay and payload-conflict coverage.

This does not create a second persistence layer or let presentation code
submit around the workflow engine. The feature stores remain the Room
transaction boundary. CI must pass on the resulting final head before this
slice is considered verified.

## Confirmed repository state

- PR #148 head: `3615ff77ff89fadf8a8f353b8311d290add86e63`.
- Workflow run #49386819313 failed on that head.
- Architecture and Web passed; Android and Integrated regression failed;
  Production geocoder and Cross-platform backup restore were skipped.
- Android instrumentation ran 265 tests and reported two failures:
  - `DriverOverlayServicePresentationTest.attachedCancellationFeeFormRetainsValueAfterMinimizeAndRestore`
  - `DriverOverlayServiceShiftStartRecoveryPresentationTest.overlayStartupRecoveryRetainsExpiredShiftStartIntentForAttentionWithoutPartialWrites`

## Failure evidence

### MainActivity foreground eligibility assertion

The cancellation-fee presentation test fails in
`DriverOverlayServicePresentationTestSupport.withAttachedOverlay` at the
precondition:

`MainActivity must be resumed, top-resumed, and window-focused before location FGS startup`.

The helper starts MainActivity and waits for
`isForegroundEligibleForLocationService()`. This assertion fails before the
next assertion that checks whether the production foreground-resume callback
started DriverOverlayService. Therefore this run does **not** establish that
the production callback itself failed. The lifecycle test fixture has not yet
proven the Activity reached the Android foreground eligibility state.

Production MainActivity currently tracks resumed, top-resumed, and window
focus independently and starts the deferred overlay only when all three
conditions hold. This is a platform eligibility constraint, not permission to
bypass Android's location foreground-service rules.

### Expired shift-start presentation assertion

The shift-start recovery test seeds an idle workflow and queues an expired
`shift_start` intent. It separately asserts durable `needs_attention`
status, the exact `gps_recovery_window_expired` reason, unchanged workflow
snapshot/events/outbox/financial obligations, and preserved selected driver.

The first UI assertion currently searches the rendered accessibility tree for
the internal token `gps_recovery_window_expired`. The production
`DriverOverlayPresentation.render` intentionally renders human-readable
status text (for example, "previous GPS action expired") rather than exposing
the persistence reason token. This is a test/contract mismatch to resolve by
asserting the visible attention state separately from the durable machine
reason; it must not remove or relax the durable no-partial-write assertions.

These are two distinct failure paths. No common cause is assumed.

## Responsibility audit — confirmed source findings

| Component | Current responsibilities observed | Target responsibility |
|---|---|---|
| `DriverWorkflowStore.kt` | Transactional command validation, queueing, stale/idempotent conflict handling, transition execution, state/event/outbox persistence, retry and intent status | Shared workflow engine persistence adapter; retain as transaction authority while moving orchestration behind application use cases |
| `DriverWorkflowPlugin.kt` | Capacitor bridge, executor/lifecycle, Room opening, startup recovery, location permission and GPS acquisition, command queue/complete/retry, overlay start/stop and state notifications | Main/PWA presentation adapter only; delegate commands and recovery to shared application engine |
| `DriverOverlayService.kt` | Foreground-service lifecycle, WindowManager host, Room opening/observer, startup recovery, workflow command construction/queue/complete, GPS acquisition, retries, financial continuation refresh, scheduling | Disposable platform/presentation host; delegate workflow/GPS/recovery/financial operations to shared engine |
| `DriverOverlayPresentation.kt` | Native WindowManager view tree and user interaction; receives database/executor and financial panels | Pure presentation adapter; no database or persistence dependency |
| `DriverTripFinancialPanel.kt` | Input rendering plus draft persistence, validation, and financial submission through stores | Form presentation only; call shared financial application use cases |
| `DriverCancellationFeePanel.kt` | Input rendering plus draft persistence, validation, and fee submission through stores | Form presentation only; call shared financial application use cases |
| `MainActivity.kt` | Capacitor plugin registration and foreground lifecycle gate for deferred overlay startup | Main presentation host; lifecycle may request a platform-eligible service start but must not own workflow state |
| `NativeStartupRecovery.kt` | Process-wide startup gate keyed by Room database path; delegates pending backup recovery | Shared durable-startup recovery gate; workflow intent recovery must be explicit and idempotent alongside backup recovery |
| `DriverOverlayProcessRestartTest.kt` | Real Room process/OS reboot fixture for native overlay pending-command recovery | Preserve as production-path lifecycle acceptance, with additional main-client reconstruction coverage |

## Architecture map and implementation sequence

### Slice A — Shared application engine (first production slice)

1. Introduce an application-layer workflow engine interface with explicit
   command, snapshot, pending-intent, retry, recovery, and committed-result
   operations.
2. Move command orchestration and GPS acquisition coordination behind
   application use cases. Keep Android location APIs behind an injected
   platform location port; do not make a UI Activity the engine's dependency.
3. Make DriverWorkflowPlugin and DriverOverlayService adapters to the same
   engine instance/configuration and the same authoritative Room database.
4. Preserve DriverWorkflowStore's Room transaction boundaries, revision
   checks, idempotency, event/outbox writes, financial obligations, and
   existing command-origin authorization. Recovery of an existing PWA
   shift-start intent remains allowed; the overlay must not gain authority to
   originate a new shift-start command.

### Slice B — Trip lifecycle and durable result

1. Route overlay and Main/PWA trip commands through the same use cases.
2. Persist command intent before location acquisition.
3. Commit state/event/outbox atomically before reporting success.
4. Add the mandatory trip start -> kill overlay process -> open Main ->
   reconstruct same trip -> restart overlay -> reconstruct same trip ->
   complete/cancel scenario, asserting no duplicate financial writes.

### Slice C — Recovery and service lifecycle

1. Recover pending work from Room on process/service startup.
2. Keep UI availability distinct from workflow state, including idle state
   with pending attention.
3. Make service stop/restart and Activity recreation non-authoritative.
4. Preserve Android foreground-service eligibility and while-in-use location
   restrictions; no background-start bypasses.

### Slice D — Forms and financial operations

1. Move validation, draft mutation, and financial submission out of panels.
2. Panels render durable working copies and dispatch use cases.
3. Preserve existing cancellation fee, fare/toll/parking, and continuation
   transaction/retry semantics.

### Slice E — Cross-runtime acceptance

1. Verify Room and Dexie/browser implementations preserve the same command
   semantics and durable outcomes.
2. Verify backup/restore and reconciliation.
3. Run the six required CI gates on the exact final head and re-check the head
   after completion.

## Immediate file-level implementation targets

- Add: application-layer workflow engine contracts/use cases and Android
  platform location adapter.
- Refactor: `DriverWorkflowPlugin.kt` and `DriverOverlayService.kt` to
  consume the same application engine.
- Refactor: `DriverOverlayPresentation.kt`,
  `DriverTripFinancialPanel.kt`, and `DriverCancellationFeePanel.kt` to
  remove direct persistence and business submission dependencies.
- Preserve and extend: `DriverWorkflowStore.kt`, Room repositories,
  `NativeStartupRecovery.kt`, process restart and overlay presentation tests.
- Verify the concrete Room database factory and all callers before introducing
  any shared instance or lifecycle ownership change. Do not add a second DB.

## Acceptance invariants

- Shift start/end remain PWA-owned; overlay trip operations remain governed
  by the existing command authorization contract.
- Recovery of an already-created pending shift-start command is not new
  shift-start authorization.
- Durable work survives overlay destruction, process death, app restart, and
  Activity recreation.
- A UI disappearing never cancels or rolls back committed workflow work.
- A command is reported successful only after its durable transaction commits.
- Duplicate replay cannot duplicate transitions, events, outbox entries, or
  financial writes.
- The expired shift-start recovery test retains its exact durable-state,
  event, outbox, obligation, and selected-driver assertions.
- No CI gate is called green unless all six gates pass on the exact final SHA.

## Current status

- [x] Repository and PR #148 current head rechecked.
- [x] Current failing workflow and exact Android assertions inspected.
- [x] Initial production responsibility map recorded.
- [ ] Complete Room factory/database-selection and all caller audit.
- [ ] Complete shared-engine dependency and API inventory.
- [ ] Implement shared application engine vertical slice.
- [ ] Implement overlay/main trip lifecycle parity.
- [ ] Implement process-death and recovery independence.
- [ ] Move form and financial operations behind application use cases.
- [ ] Run all six required CI gates on exact final head.


## Corrected dependency and integration strategy

PR #151 is not an unrelated future improvement. It is a stacked corrective implementation
whose base is PR #148's exact head. The failing Android recovery tests from PR #148 are
early acceptance tests for the new engine. The architecture correction will be validated
on the combined PR #148 + PR #151 tree before the architecture PR is considered complete.

After the corrected vertical slice passes targeted Android acceptance, integrate the
reviewed architecture branch into PR #148's head using a normal non-force-forwarding
merge commit (not a PR merge). Keep both PRs open and draft. Then run the six required
gates on PR #148's exact new head. This makes the fix part of PR #148's actual CI path
while retaining PR #151 as a separately reviewable record of the architectural work.
Do not force-push, close, or merge either PR.

## Implementation checkpoint — shared engine vertical slice

The first production slice is now committed on the PR #151 branch:

- Added `DriverWorkflowEngine.kt`, a concrete application boundary (not an interface-only
  scaffold) for durable snapshots, command authorization/creation, pending-command
  recovery preparation, retry, attention classification, and committed completion.
- Routed `DriverOverlayService` command creation, recovery preparation, attention writes,
  and completion through this engine.
- Routed `DriverWorkflowPlugin` snapshot, command enqueue, retry, attention, and completion
  through the same engine.
- Overlay recovery now considers all already-authorised pending commands, including
  PWA-originated shift-start commands. This does not grant the overlay permission to
  originate shift commands.
- The engine explicitly rejects new overlay-originated `shift_start`, `shift_end`, and
  `shift_rotate` commands. New shift commands remain PWA-owned.
- The expired shift-start instrumentation scenario now seeds a PWA-originated command,
  asserts the human-readable overlay attention message, and retains the exact durable
  reason and no-partial-write assertions. It also verifies that a fresh application-engine
  client reconstructs the identical durable snapshot.
- MainActivity's location-service start gate now uses resumed/visible Activity lifecycle
  evidence rather than additionally requiring top-resumed and window focus. Android's
  location FGS restriction is based on a visible Activity (or a permitted exemption);
  this does not allow background starts and does not weaken location permission checks.

### Remaining immediate validation

- [ ] Compile and run targeted Android tests for the engine and overlay recovery.
- [ ] Verify cancellation-form presentation startup on the Android emulator.
- [ ] Verify actual process death/restart reconstructs same trip state in both clients.
- [ ] Run all six CI gates on the combined architecture head.
- [ ] Integrate the reviewed branch into PR #148 with a non-force merge commit and rerun
  the six gates on PR #148's exact final head.

This slice is an initial structural correction, not a completed architecture refactor.
The Android foreground-service restriction, Room transaction/idempotency invariants,
PWA/browser parity, financial panels, and backup/restore remain acceptance obligations.

## Implementation checkpoint — shared workflow read boundary

The native presentation adapters no longer read workflow intents or event history
directly from `DriverWorkflowStore`.

- Added validated read-model methods to `DriverWorkflowEngine` for pending intents,
  all intents, committed events, and event-type lookup by event ID.
- Routed `DriverOverlayService` pending-intent diagnostics, attention rendering,
  and elapsed-time event lookup through the engine.
- Routed `DriverWorkflowPlugin` pending-intent and event-history bridge methods,
  plus committed event-type lookup, through the same engine.
- Added `DriverWorkflowReadBoundaryTest` to prevent either adapter from bypassing
  the engine for workflow reads and to assert that the engine owns the gateway.

This closes the remaining direct workflow-store read bypasses found in the native
service and Capacitor plugin. It does not yet complete the broader financial
application-use-case extraction, browser/Dexie parity, or the full OS process-death
trip scenario. Those remain separate acceptance items.


## Implementation checkpoint — active trip across Android OS restart

The dedicated process-restart instrumentation fixture now exercises the in-progress
trip lifecycle rather than only a pending trip-create command:

- The PWA-originated shift start is committed first; the overlay then creates a trip
  and starts the ride through `DriverWorkflowEngine`.
- Before the CI reboot boundary, the fixture persists the active-trip snapshot,
  generated trip identity, committed events, outbox rows, and financial-obligation
  baseline in the same durable Room database.
- CI force-stops both the app and instrumentation packages and reboots the Android
  emulator between the preparation and recovery invocations. The recovery phase
  verifies the boot counter and process ID changed, then reopens the same Room path.
- Fresh Main/PWA and overlay engine clients must reconstruct the exact same active
  trip snapshot. Startup recovery must leave the snapshot, events, outbox, and
  financial-obligation baseline unchanged.
- The restarted overlay engine completes that same trip. A fresh Main/PWA engine
  replays the completion and must observe the committed result without duplicating
  the event, outbox row, or financial obligation.

The existing native-overlay expired-command reboot scenario remains a separate
fixture and continues to validate that expired work is retained for attention
without partial workflow writes. The two tests therefore cover distinct restart
contracts: preservation and completion of an active trip, and safe recovery of an
expired pending native-overlay command.

This is an emulator-backed OS-reboot acceptance test; it is not a physical-device
test. Physical phone verification remains deferred to the final validation stage.


## Implementation checkpoint — financial form application use cases

The native financial panels now delegate amount conversion and submission-rule
decisions to the shared application engine rather than implementing financial
rules locally.

- Added one pure rupee-to-paise parser to `TripFinancialRules`, including
  non-negative values, at most two decimal places, exact paise conversion, and
  the shared safe-integer ceiling.
- Added engine use cases for trip-financial amount parsing, cancellation-fee
  parsing, and completed-trip submission validation.
- Engine draft and submit operations now apply the shared financial rules before
  delegating to the Room stores. The stores retain their own invariant checks
  at the persistence boundary; transactional obligation, draft, continuation,
  identity/provenance, and idempotent replay behavior remain intact.
- Trip and cancellation-fee panels no longer parse currency or reference
  `TripFinancialRules`; they call the engine. Panels retain only field-level
  incomplete-input gating and display formatting.
- Added pure rule tests for zero, decimal precision, malformed/negative/unsafe
  amounts, fare requirement, optional payer pairing, and cancellation-fee bounds.
- Extended the architecture boundary test to fail if presentation panels
  reintroduce local financial parsing/validation or bypass the engine use cases.

The existing Room transaction and cross-client persistence acceptance tests
remain the authority for atomic writes and stale-draft protection. This
checkpoint does not claim browser/Dexie financial-rule parity or complete
financial form lifecycle extraction; those remain separate follow-up coverage.

## Project guardrail — finish the Android native overlay before moving on

This is the controlling scope and sequencing rule for the implementation:

**The Android native overlay refactoring is the active task. Do not start an
unrelated driver-app phase, release project, or subsequent roadmap phase until
the overlay's end-to-end acceptance criteria below are complete and verified.**
A green CI run for an individual slice is not evidence that the overlay as a
whole is complete.

Implementation may proceed in large, coherent slices, but every slice must
directly close an Android overlay acceptance gap or provide a required shared
engine dependency. Do not describe the overlay as complete based only on the
shared engine foundation or a subset of passing tests.

### Required closeout sequence

1. **Finish financial application use cases.** Move all remaining financial
   form lifecycle behavior—draft creation/update/recovery, field and business
   validation, submission, cancellation-fee handling, continuation, retry,
   and idempotent replay—behind the shared application engine. Presentation
   panels may manage input display and transient field interaction only.
2. **Prove shared-client parity.** Verify Android overlay and Main/PWA clients
   use the same business rules and command semantics. Verify Room and browser/
   Dexie persistence produce equivalent durable outcomes, including recovery,
   reconciliation, and backup/restore.
3. **Close native overlay workflow acceptance.** Exercise trip creation,
   ride start/end, cancellation, GPS acquisition and failure/timeout paths,
   pending-command recovery, service stop/restart, process death, and UI
   recreation. Assert command authorization, durable state, event/outbox
   consistency, financial obligations, and idempotency.
4. **Resolve the PR #148 dependency.** Validate the architecture correction
   against the combined tree and the outstanding PR #148 acceptance failures.
   Preserve both PRs as draft/unmerged unless the user explicitly authorizes
   a change. Do not force-push or rewrite history.
5. **Run final CI on the exact final head.** All six required CI gates must
   complete successfully on the same final PR head SHA. Re-check the PR head
   after the run; any newer commit invalidates that completion claim.
6. **Complete device and release verification.** Run the agreed physical
   Android device checks, then verify release build, installation, overlay
   availability, foreground-service behavior, and the critical workflows.

### Definition of done — Android native overlay

The overlay may be reported complete only when all of the following are true:

- Every overlay business operation delegates to the shared application
  engine; no presentation client independently implements workflow or
  financial business rules.
- Main/PWA and Android overlay preserve the ownership rules: PWA owns new
  shift start/end; overlay handles authorized trip operations; recovering an
  already-created PWA shift-start command does not grant the overlay authority
  to create one.
- All financial form lifecycle and durable transaction/retry paths are
  covered by application-use-case and rendered-client acceptance tests.
- Room/browser parity, process-death recovery, backup/restore, event/outbox
  consistency, and duplicate replay are verified.
- Android service, GPS, permission, foreground-service, and lifecycle behavior
  pass the required emulator and physical-device checks without bypassing
  platform restrictions.
- All six required CI gates pass on the exact final head SHA, and release
  build/install verification succeeds.
- PR #148 integration and its required acceptance checks are resolved, while
  draft/unmerged PR constraints remain respected.

Until every criterion is checked with evidence, status must remain
**in progress — Android native overlay not complete**. Report completed items,
remaining items, test evidence, CI head SHA, and blockers honestly at each
checkpoint. Do not invent a completion percentage or schedule estimate without
an audited task breakdown.

### Work sequencing rule

After each coherent implementation slice: inspect the actual diff, run the
targeted tests, fix root causes without weakening assertions, and report the
result. Continue with the next largest overlay-specific slice. Do not switch
scope merely because one slice or one CI run is green. Physical-device testing
remains a required final gate, not a reason to claim completion early.



## Implementation checkpoint — native financial submission use cases

The two native financial panels now dispatch submission through complete shared
application use cases rather than sequencing draft mutation and submission
themselves.

- Added `submitTripFinancialForm` and `submitCancellationFeeForm` to
  `DriverWorkflowEngine`. Each validates and persists the current working
  copy through the engine before invoking the store's existing atomic submit
  transaction.
- A rejected submission retains the latest valid draft for recovery; the
  obligation, submitted-form acknowledgement, and continuation remain atomic
  inside the existing Room transaction.
- The trip-financial and cancellation-fee panels now call one application
  operation per submit action. They retain only input collection, immediate
  display gating, and status rendering.
- Added application-use-case tests for both form types, including current
  value persistence, submitted status, stable replay timestamp, and exactly
  one continuation.
- Existing failure-boundary, stale-revision, Room close/reopen, and
  idempotency tests remain in place.

This closes the panel-owned submission orchestration gap for the native
financial forms. Draft autosave/recovery presentation, rendered UI failure
paths, and browser/Dexie parity still require their own acceptance coverage.


## Implementation checkpoint — financial draft write failure and retry

The financial draft lifecycle now has explicit failure/retry evidence on both
presentation clients:

- PWA autosave failures are caught at the workspace boundary. The current
  input remains in local UI state; a later edit can retry through the
  per-trip serial queue. A revision conflict instead reloads the latest
  authoritative copy and reports that the other client changed it.
- Cancellation-fee input is validated before persistence. An invalid,
  non-empty rupee value no longer gets converted to an empty value and
  overwrite a previously saved draft.
- Added Room/Dexie shared-working-copy tests for both completed-trip and
  cancellation-fee forms. They inject one transient working-copy write
  failure, assert that the durable revision/value did not change, then retry
  against that revision and verify the latest value is committed.
- Added rendered Android overlay tests for both forms. SQLite triggers fail
  the real Room insert at the working-copy boundary; the tests assert the
  visible failure state and unchanged durable copy, remove the trigger, edit
  again, and verify the latest value is saved without losing the form input.

This closes the transient autosave failure/retry gap for the current clients.
It does not yet close the wider shared-client acceptance sequence: Android
Room and browser Dexie still need broader real-adapter lifecycle parity,
reconciliation, and backup/restore coverage, followed by combined PR #148
acceptance and physical-device verification.

## Implementation checkpoint — financial drafts survive overlay host restart

Added rendered Android acceptance coverage for the two outstanding financial
working-copy recovery paths:

- The completed-trip test enters fare, toll, parking, and both payer selections
  through the real attached overlay, waits until the complete working copy is
  durable in Room, stops and recreates the foreground service, then verifies
  the fresh presentation reconstructs every value and payer from that same
  Room database.
- The cancellation-fee test performs the same service teardown/recreation
  boundary and verifies the saved fee and in-progress draft are restored.
- Both tests assert the durable working-copy contents before teardown and
  after recovery. They do not treat an in-memory form surviving minimization
  as proof of durable recovery.

This is a test-only acceptance slice; it does not change persistence or
workflow semantics. Targeted Android instrumentation and all six CI gates
must pass on the resulting exact head before this checkpoint is considered
validated. The remaining financial gaps include rendered persistence-failure
and retry behavior plus Room/Dexie parity for draft lifecycle and validation.


## Implementation checkpoint — event-driven overlay refresh and executor lifecycle

The native foreground service no longer rebuilds the full workflow and financial
presentation every second merely to update the elapsed-time label.

- Room record invalidations remain the source of durable-state refreshes and
  financial-continuation reconciliation.
- The one-second pulse now updates only the elapsed-time display; it does not
  read workflow snapshots, intents, obligations, or form drafts.
- The pulse is removed when the service is destroyed.
- The service executor now uses an explicit abort policy instead of silently
  discarding rejected tasks. Service work is admitted through one lifecycle-aware
  submission boundary; work submitted after teardown is not run, and an
  unexpected rejection while active is logged.
- The financial panels receive the same guarded executor boundary. Workflow,
  GPS, Room transaction, idempotency, and recovery authority are unchanged.
- Added source-level regression tests for timer-only behavior, Room-driven
  refresh, teardown cleanup, and explicit executor rejection handling.

This is a native efficiency and lifecycle-reliability improvement. It does not
replace emulator/physical-device validation or the broader Room/Dexie,
backup/restore, and PR #148 integration acceptance.


## Implementation checkpoint — Capacitor plugin background-work observability

The Main/PWA Capacitor host now applies the same explicit background-work
admission and failure visibility as the native overlay service:

- Work submitted after plugin destruction or executor shutdown is not admitted.
- An unexpected executor rejection while the plugin is active is logged rather
  than silently discarded.
- Room observer registration failures are logged and recorded in local
  diagnostics instead of being swallowed.
- Durable-state invalidation notification failures are logged and recorded,
  making a missed bridge notification diagnosable while Room remains the
  authoritative state source.
- GPS teardown, observer removal, executor shutdown, and database close ordering
  remain unchanged.

Added lifecycle-boundary regressions for rejection visibility and both observer
failure paths. This does not make bridge notifications authoritative: clients
must still reconstruct from the shared durable snapshot, and process/lifecycle
recovery remains governed by Room and the shared engine.

## Real Dexie / Room financial lifecycle acceptance

The earlier PWA/Android working-copy interoperability tests used a deterministic atomic-record test double to exercise revision conflicts and interrupted acknowledgements. The native acceptance suite separately exercised the Room adapter. Add a real IndexedDB/Dexie integration layer as well: reopen Room-authored Fare and Cancellation Fee working-copy envelopes through the production Dexie repository, reject stale PWA revisions, submit the latest shared draft, close/reopen IndexedDB, and replay the same submission without duplicating its continuation record.

This closes the gap between contract-level cross-client tests and the production browser persistence adapter. Room remains the native transaction authority; Dexie remains the browser transaction authority; both preserve the same working-copy envelope, operation identity, source obligation, and one-continuation outcome. No new persistence abstraction is introduced.

## Implementation checkpoint — native financial draft validation parity

A rendered Room-backed acceptance gap was found in both native financial panels:
a malformed non-empty rupee value could be parsed as null (or omitted from the
completed-trip values object) and autosaved, replacing a previously valid draft.

The native panels now follow the same preservation rule as the PWA:

- A malformed non-empty Fare, Toll, Parking, or Cancellation Fee value is kept
  visible for correction and is not persisted.
- The last valid Room working copy remains unchanged while the invalid value is
  on screen.
- A genuinely empty field still clears its saved draft value; blank and malformed
  input are not conflated.
- Invalid edits invalidate older asynchronous save acknowledgements so a delayed
  successful write cannot overwrite the current validation message.

Added rendered Android acceptance tests for malformed Fare and Cancellation Fee
preservation and for intentional blank-field clearing. The existing transient
Room write-failure/retry tests remain unchanged.

Validation is pending on the exact new head. This closes a native form-data-loss
edge case; it does not close the full financial lifecycle or the broader
Room/Dexie transfer, PR #148 integration, physical-device, and release gates.

## Implementation checkpoint — Room/Dexie financial working-copy schema parity

The native Room financial store now validates the shared v1 working-copy contract
before returning an existing draft, updating it, or submitting it. Fare and
Cancellation Fee copies must carry the correct form/version/instance identity,
a non-negative integral revision, a non-empty operation ID, and values bound to
the same trip. Pending copies must also contain a complete immutable submission
intent (action, fingerprint, timestamp, and values).

This matches the validation boundary in
`RecordFormWorkingCopyRepository`: malformed Android-authored copies are rejected
by both Room and Dexie rather than being silently normalized or overwritten.
Tests cover missing operation identity and incomplete pending submission identity
for both financial forms on native Room and browser Dexie. The paired Room client
acceptance also verifies that edits preserve the original operation ID and that
the submitted obligation carries that same identity.

CI validation is pending on the current branch head. This is schema and identity
parity at the durable working-copy boundary; it does not claim that two separate
device databases are directly shared or that all physical-device and release
acceptance has been completed.
