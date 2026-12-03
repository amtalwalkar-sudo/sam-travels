# Offline-First Connectivity, Location Enrichment and Cross-Runtime Parity Addendum

**Status:** Owner-approved normative addendum for PR #111, confirmed 2026-12-02.  
**Authority:** This addendum records the owner's explicit clarification and supplements the Application-Wide Functional Assurance and End-to-End Testing Contract, Location and State Timing Contract, Network Access Contract, Driver Workflow Contract, Trip Financial Continuation and Recovery Contract, PWA Lifecycle Contract, Android Native Contract and Dropbox Backup Contract. Where older wording conflicts with this addendum, this addendum prevails until the affected owner contract is reconciled.  
**Purpose:** Prevent scope drift and require end-to-end proof of offline-first behaviour, event-driven connectivity awareness, application-wide location enrichment and browser–Room workflow parity.

## 1. Central product principle

Sam Travels is offline-first. Internet availability is an opportunity to perform deferred network-dependent work; it is never a prerequisite for core driver or business workflows.

The app must continue to capture, validate and durably persist local business facts while offline. No driver action, financial form submission, GPS evidence capture, local calculation, state transition or local recovery may wait for internet access.

The app must recognise when connectivity becomes available without continuous network polling, recurring connectivity requests or a periodic timer whose purpose is to discover whether internet access has returned. This requirement applies to the main PWA and native Android overlay, and to every network-dependent feature.

## 2. Connectivity awareness and responsibility by runtime

### 2.1 Main PWA

- Use browser connectivity signals and lifecycle/resume/visibility events as opportunities to schedule or trigger bounded queue processing while the PWA is active.
- A durable pending queue remains in the browser's authoritative local persistence.
- Use one-shot retry scheduling only when justified by a persisted retry deadline following an actual failed request. Clear or suspend unnecessary timers when the page is hidden/offline, and deduplicate concurrent drains.
- Do not use recurring 60-second timers, periodic fetches, repeated reachability probes or equivalent polling to detect internet availability.
- A closed, suspended, frozen or killed WebView cannot guarantee background execution. Do not claim otherwise. Process durable work on the next eligible foreground/resume opportunity.

### 2.2 Native Android and overlay

- Android platform connectivity callbacks and network state should identify eligible network availability without application-level polling.
- Durable background queue processing belongs to native Android WorkManager with unique work, appropriate network constraints, bounded batches and bounded backoff for actual request failures.
- Work must survive process death and device restart to the extent guaranteed by Android's scheduling model. Do not promise execution while the OS or user force-stops/restricts the app.
- Do not keep a permanent service, wake lock, location subscription or recurring timer solely to discover connectivity or process geocoding.
- The native overlay and main PWA/WebView must use the same business command/state authority and equivalent queue semantics; neither may invent a separate workflow.

### 2.3 Connectivity is not service reachability

An OS/browser indication that a network is connected does not prove that public internet, DNS, authentication, a geocoder, Dropbox or another provider is reachable. Attempt the eligible request once through the approved network/security boundary. On a transient failure, preserve the durable task and use bounded backoff. Avoid rapid retry loops. Authentication, permission, configuration, permanent not-found and transient transport failures must remain distinguishable.

## 3. One application-wide location evidence and enrichment model

The audit and implementation must inventory every location-capture source in the repository and route all applicable sources through the approved shared location evidence and enrichment responsibilities. The inventory must include, at minimum:

- Shift start and shift end.
- Entry into Going to pickup / trip creation.
- Start ride and End ride.
- Ride cancellation location.
- Fuel purchase.
- Every other existing or newly introduced feature that captures coordinates.

No source may be omitted merely because it uses a different form, repository, UI surface, plugin or persistence adapter.

For each source:

1. Capture the coordinates and actual GPS-fix timestamp according to its source contract. Preserve accuracy, provider/source and other required evidence.
2. Persist the source business event/fact and its location evidence locally and durably, without requiring internet or waiting for reverse geocoding.
3. Enqueue optional locality enrichment durably, keyed by stable source identity and coordinates. The queue must be restart-safe and idempotent.
4. When connectivity and the relevant platform scheduler permit, process the task through the common approved geocoding boundary. Store provider, lookup time, normalized result and status as derived enrichment.
5. Never rewrite source coordinates, source timestamps, event timestamps, purchase timestamps or GPS-fix timestamps as a side effect of enrichment.
6. Preserve pending work across offline periods, app closure, WebView suspension, process death, restart, retries and backup/restore as required by the persistence/backup contracts.
7. Do not fabricate a fix, reuse another event's fix, silently substitute last-known coordinates or treat a later recovery fix as proof of the original event-time location.

### 3.1 Fuel-specific timestamp rule

Fuel purchase time and GPS-fix time are distinct facts. The purchase timestamp is captured from the purchase/form event; location acquisition may occur asynchronously after form submission. A later GPS fix must retain its actual fix timestamp and must never shift or replace the purchase timestamp. Saving the fuel purchase must not wait for GPS, internet or reverse geocoding.

### 3.2 No continuous tracking

This addendum does not authorise continuous GPS tracking. Event-scoped GPS acquisition remains governed by the Location and State Timing Contract. Connectivity-driven geocoding is not a reason to keep GPS active, acquire new fixes, hold a location wake lock or poll for location.

## 4. Remove the in-app Internet Access master toggle

The owner has explicitly rejected the in-app Internet Access enable/disable toggle and the dependent Timeline-session reverse-geocoding opt-in.

- Remove the in-app master toggle, its header control/status presentation, persisted app-level enablement policy, dependent Timeline-session opt-in and all UI/settings copy that represents them as user controls.
- Do not replace them with another app-level master switch or equivalent hidden opt-in.
- Network-dependent capabilities may run when their own legitimate prerequisites are satisfied, the OS/browser permits network access, connectivity is available and the capability's own authentication/explicit action requirements are met.
- Preserve Android platform permissions, OS network restrictions, browser security boundaries, provider authentication and capability-specific consent/confirmation where genuinely required. Removing the app toggle does not bypass OS privacy controls or authorise a cloud restore without user confirmation.
- Keep requests behind the repository's approved network/security boundary. Do not allow feature modules to bypass origin restrictions, secret handling, authentication or data-minimisation rules.
- Reverse geocoding is automatic deferred enrichment of coordinates captured by the app; it must not require a separate per-session Timeline opt-in.
- Cloud backup may follow its existing configured schedule and authentication requirements when connectivity is available. Restore remains an explicit user-initiated and confirmed operation.
- Apply the same event-driven connectivity model to Dropbox and any future supported cloud backup/restore provider. Offline backup intent must remain durable and local work must never depend on cloud availability.

The Network Access Contract must be reconciled so it no longer specifies the removed master toggle or Timeline-session opt-in. Any retained capability-specific consent or explicit restore confirmation must be stated separately and narrowly.

## 5. Driver workflow and financial continuation parity

The authoritative driver workflow must produce equivalent semantic outcomes in browser PWA/IndexedDB and installed Android/Room, including the native overlay.

The required sequence is:

1. Start shift.
2. Manually swipe Going to pickup to create one trip/pickup-approach transition.
3. If cancelled, explicitly enter and submit a cancellation fee (zero is valid only when explicitly entered). Return to the ready `shift_active` stage.
4. If completed, start and end the ride, complete required gate/fare steps, then return to the ready `shift_active` stage.
5. After either financial submission, the bar shows Going to pickup. No browser or native continuation/recovery code may create, queue, retry or resume a new `trip_create`.
6. Only a subsequent explicit driver swipe creates the next trip, exactly once, with a fresh event identity and event-scoped GPS evidence.
7. End Shift is offered only in the ready Going to pickup stage, not during an active trip or pickup journey.

One operational day may contain multiple shifts; one shift may contain multiple trips. Tests must cover these combinations, cancellation and completed-trip paths, duplicate gestures, replay, process interruption, recovery and cross-runtime races.

Parity means matching business commands, event identity/idempotency semantics, authoritative persisted facts, state projection, pending/completed/error status and downstream effects. Pixel-identical presentation is not required. A browser-only test and a Room-only test that happen to pass independently do not prove parity; compare equivalent event sequences and semantic outputs directly.

## 6. Mandatory end-to-end verification matrix

The assurance matrix must enumerate every location source and every applicable runtime. At minimum, prove:

| Requirement | Required proof |
|---|---|
| Offline source capture | Each location source saves its business fact and original GPS evidence locally without internet |
| Fuel timestamp integrity | Purchase timestamp remains distinct from GPS-fix timestamp, including delayed acquisition |
| Queue durability | Pending enrichment survives reload, close/reopen, process death and restart; duplicate scheduling is idempotent |
| Application-wide enrichment | Every inventoried location source uses the common enrichment queue/scheduler contract |
| Connectivity awareness | No recurring browser timer, repeated reachability request or equivalent polling; connectivity return triggers bounded work |
| Native background processing | Unique WorkManager work resumes on eligible network, with constraints and bounded backoff |
| PWA lifecycle | Online/resume/visibility opportunities process pending work while active; no claim of guaranteed suspended-WebView execution |
| Failure recovery | Offline, DNS/provider failure, auth/configuration failure, duplicate worker execution and retry are handled without data loss |
| Derived data integrity | Geocoding cannot mutate source coordinates or timestamps |
| Cloud backup/restore | Existing deterministic backup/restore tests preserve local facts, pending-work semantics and restore safeguards; live account acceptance is separately labelled |
| Browser–Room parity | Same event sequences produce equivalent commands, durable facts, projections and recovery outcomes |
| Manual next-trip rule | Fare/cancellation submission never creates a trip; only explicit swipe does |
| UI interaction | Fixed swipe bar respects safe areas, sits above bottom navigation and does not obscure scrollable content/forms |
| Required CI execution | Every in-scope automated gate runs; a skipped required gate is Blocked/Not verified, never Passed |

Tests must include network loss during a request, network return after a long offline period, duplicate connectivity notifications, concurrent drain attempts, worker/process restart, and actual request failure followed by bounded retry. Assert that no tight or periodic polling loop is introduced.

## 7. Evidence and completion rules

For every matrix row record: source/feature, owning contract, runtime/surface, implementation path, durable record/queue, exact test name, exact CI run/job and tested commit SHA, result, and any limitation.

Use only these statuses: **Passed, Failed, Blocked, Not verified, Out of scope**.

- Source inspection, documentation, unit tests, a mock-only test or a successful build alone do not prove end-to-end behaviour.
- A test counts as Passed only when it actually ran and its assertions passed on the stated tested tree.
- A skipped required test is not Passed. Fix the CI condition so it executes, or record it as Blocked/Not verified with the reason and a concrete resolution.
- Do not weaken, delete, skip or bypass tests to obtain green CI.
- CI/emulator proof and physical-device/OEM proof must be reported separately. Physical-device acceptance may remain a final separate gate, but that does not waive required automated Android instrumentation, Room, PWA or parity tests.
- Live Dropbox account and live geocoding-provider acceptance may remain separately deferred; deterministic offline, mocked/local provider, queue, retry, backup/restore and security tests remain mandatory where applicable.
- The final report must identify the exact final PR head SHA and show the actual result of every required job. Do not call the work complete or recommend merge while a required gate is failed, skipped, blocked or not verified.

## 8. Scope guard

This addendum records clarified requirements; it does not authorise unrelated redesign, continuous tracking, new network providers, new product workflows, a parallel persistence authority or changes to approved financial/business rules. Keep the work within PR #111, open/draft/unmerged until the owner explicitly authorises otherwise. PR #110 remains untouched.
