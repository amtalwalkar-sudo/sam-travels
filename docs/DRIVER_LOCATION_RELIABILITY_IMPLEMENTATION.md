# Driver Location Reliability and Timeline Enrichment Implementation

Status: implementation plan for one integrated pull request.

## Scope and authority

This change improves event-scoped GPS acquisition, driver interaction responsiveness, and automatic deferred Timeline reverse-geocoding recovery. It does not introduce continuous location tracking, a second driver workflow, a second persistence authority, or a network dependency for recording trips.

The owning authorities remain:
- `docs/LOCATION_AND_STATE_TIMING_CONTRACT.md` for event GPS evidence and timestamp integrity.
- `docs/NETWORK_ACCESS_CONTRACT.md` for event-driven connectivity and the approved network/security boundary.
- `docs/ARCHITECTURE_FOUNDATION_CONTRACT.md`, `docs/FEATURE_EXTENSION_ARCHITECTURE.md`, and `docs/FEATURE_EXTENSION_LIFECYCLE_CONTRACT.md` for ownership, persistence, migration, backup, recovery, and extension compatibility.
- The existing Driver Workflow and Timeline feature contracts for their respective business records and projections.

This plan is additive. It does not weaken or silently replace an existing contract.

## Seven implementation workstreams

### 1. Bounded repeated GPS acquisition
Replace one-shot location requests with event-scoped sampling. Continue receiving fixes only for the active transition and stop immediately when the first fix satisfies the existing versioned reliability policy, the user cancels where supported, permissions/services become unavailable, or the original evidence deadline expires. No location subscription remains after the event is resolved.

### 2. Evaluate fixes, do not accept the first callback blindly
Validate each candidate fix independently: coordinate range, finite values, horizontal accuracy, fix timestamp, provider, and permission/service state. Keep the best candidate only as transient acquisition state. Never substitute a cached/last-known fix or attach a fix to another event. Persist the actual accepted fix and its actual timestamp.

### 3. Align acquisition and recovery with the approved evidence window
The existing `gps-event-fix-v1` contract is strict: accuracy must be 50 metres or better and the fix must be no more than 30 seconds old relative to the original transition timestamp. Keep that rule unchanged in this PR. The acquisition deadline must not exceed that evidence window. Android's current worker uses at most three bounded acquisition attempts at approximately 10-second intervals and must stop at the original 30-second deadline; WorkManager deferral/retry must recheck the same deadline before any further acquisition. A timeout must leave the committed business event durable and visibly mark its GPS sidecar failed/needs-attention; it must not be converted into a successful event or silently given a later timestamp. After the original evidence window expires, a later fix cannot prove the original event-time location. Any later resolution must use the existing explicit degraded-evidence/manual-review path, with truthful status and original transition timestamp preserved.

### 4. Responsive driver interaction and durable intent
A swipe receives immediate visual acknowledgement. Persist its stable intent promptly through the authoritative repository, then acquire GPS asynchronously. Keep the screen, navigation, animations, clock, and unrelated presentation responsive. Prevent conflicting state transitions while one transition is unresolved, but do not block unrelated UI work. The business action is shown as recorded once its authoritative local transaction commits; GPS evidence is shown separately as pending, verified or failed. Do not label evidence verified until its sidecar commit succeeds. GPS failure never rolls back the business event. Retries remain idempotent and may not create another event or outbox entry.

### 5. Durable offline Timeline enrichment
Treat reverse geocoding as optional derived enrichment, never as trip evidence or a prerequisite for committing a driver event. Persist an idempotent pending enrichment task keyed to the immutable event identity and coordinates. Store the provider result/status separately from the original event. Success, not-found, capture-unavailable and retryable transport failure states must be distinguishable. Legacy network-disabled rows are eligible for automatic retry when connectivity returns. Repeated processing must not duplicate work or alter the source event.

### 6. Platform connectivity scheduling and responsibility boundaries
All requests continue through the approved network/security boundary. There is no app-level Internet Access toggle; OS/browser connectivity and capability-specific prerequisites govern eligible attempts.

- Android: use OS connectivity/network constraints and durable unique scheduled work (WorkManager) to drain pending enrichment when a validated network becomes available. A connectivity callback may expedite scheduling, but it must not create a polling loop or a permanent service. Use bounded batches and backoff for transient failures.
- PWA: use browser online/resume/visibility signals to trigger a drain while the app is active. The durable queue remains in IndexedDB. A closed/suspended browser cannot promise background execution; process pending work on the next open/resume.
- A connectivity event means a network is available, not that the public internet or Geoapify is reachable. A failed proxy request remains pending and is retried later with backoff.
- Deduplicate by event/enrichment identity and avoid repeated lookups for already resolved coordinates. Do not hold a GPS wake lock or keep location active for network enrichment.

Keep event GPS acquisition, authoritative event persistence, optional Timeline enrichment, and any future integration delivery as separate responsibilities with explicit contracts and ownership.

### 7. Regression and lifecycle verification
Add focused tests for:
- no fix initially, then a valid fix before the deadline;
- inaccurate fixes followed by an acceptable fix;
- no acceptable fix before the deadline and durable pending recovery;
- strict rejection of fixes outside the existing 30-second/50-metre policy;
- preservation of original transition time and actual fix time;
- process interruption/restart and idempotent recovery;
- rapid gestures and no duplicate or cross-attached events;
- UI responsiveness while acquisition is pending;
- offline event recording with no network;
- pending enrichment surviving restart, network-offline periods, and proxy failures;
- connectivity return causing one bounded drain, not polling;
- offline transport failure preserving pending enrichment without repeated polling;
- successful enrichment stored separately while the source GPS event remains byte-for-byte/semantically unchanged;
- duplicate notifications/work scheduling not duplicating lookups;
- Android Room and browser IndexedDB persistence/recovery paths;
- backup/restore participation or a documented derivation/rebuild strategy for any new persistent state;
- full architecture, web, Android, and integrated regression gates.

## Battery and network behavior

There is no periodic internet polling and no continuous GPS tracking. The app reacts to operating-system/browser connectivity and lifecycle events, schedules a single unique drain, and uses bounded retry/backoff only after a real request failure. Work resumes on OS/browser connectivity and lifecycle events; no user toggle or recurring connectivity polling is used. Enrichment is small, event-driven, and does not hold a wake lock.

## Acceptance and release claims

A green CI run is necessary but does not prove every physical-device behavior. Report automated CI separately from physical Android verification, especially offline GPS acquisition, background scheduling, process death, battery restrictions, and a live Geoapify proxy request.


## Current implementation conformance finding — 2026-12-09

The approved gps-event-fix-v1 contract in this plan requires a 30-second maximum event-to-fix window. A current source/test inspection found that the Android Driver-event asynchronous path still uses a 120-second window:

- FuelLocationCapturePolicy.DRIVER_EVENT_WINDOW_MILLIS = 120_000L.
- DriverRecoveryPolicy.GPS_EVIDENCE_WINDOW_MILLIS = 120_000L.
- DriverLocationCaptureWorker uses the 120-second Driver-event constant for recovery, deferral, retry and acquisition deadline.
- DriverTransitionPolicyTest explicitly accepts a reliable fix at 119 seconds.

The worker declares three attempts at approximately 10-second intervals, but its deadline is 120 seconds, despite comments saying 30 seconds. Direct command validation uses the 30-second MAX_FIX_AGE_MILLIS, so initial supplied evidence and background sidecar evidence currently disagree.

**Status: NOT CONFORMANT.** This implementation plan's 30-second requirement remains authoritative; the 120-second implementation/test behaviour is not an approved change. Correct all Driver-event paths to one 30,000 ms deadline and replace the two-minute acceptance test with exact-boundary rejection tests before claiming GPS event evidence complete. See whole-product register §12.30 / WPR-0102.


## Attempt-count authority conflict — 2026-12-09

The three-attempt statement in §3 matches the current Android implementation, but it conflicts with an earlier user-approved project requirement recorded in the project continuation context: 12 bounded attempts at 10-second intervals. This audit does not silently supersede that user instruction. Track as AUTH-11 in the canonical whole-product register pending explicit owner confirmation of the attempt count.

The 30-second original event-time evidence deadline and <=50m accuracy rule remain mandatory under either attempt count. The current 120-second Android sidecar/recovery window is non-compliant and must be corrected; the attempt count must be resolved separately before changing MAX_ATTEMPTS. Do not extend the evidence deadline to accommodate more attempts, and do not accept a late fix.


## Owner authority update — 2026-12-10: 120-second Driver-event policy

The owner has selected **120,000 ms** as the authoritative Driver-event evidence window, superseding the former 30,000 ms Driver-event rule for new evidence under `gps-event-fix-v2`. Keep the ≤50m accuracy rule and immutable original transition timestamp. A fix must retain its actual acquisition timestamp and be no more than 120 seconds from the original event transition. `gps-event-fix-v1` remains historical and must not be retroactively relabelled. Fuel purchase evidence retains its independent 30-second policy.

The 2026-12-09 conformance finding below is preserved as historical audit evidence. Its disposition is superseded: Android's 120-second sidecar/recovery window is aligned with the new authority; Browser/domain and direct-command validation still use 30 seconds and therefore require parity work. WPR-0102 remains open until all Driver-event paths and exact-boundary tests consistently use v2. This authority update does **not** choose between three and twelve acquisition attempts. Keep `MAX_ATTEMPTS` unchanged until AUTH-11 is resolved; retry count and evidence age are separate decisions.

## Owner authority update — 2026-12-10: 12 Driver GPS acquisition attempts

The owner has explicitly resolved AUTH-11: **12 Driver-event GPS acquisition attempts are authoritative**, replacing the former three-attempt implementation/contract. This is independent of the already-approved **120,000 ms** Driver-event evidence window under `gps-event-fix-v2`; it does not extend that deadline. Keep the ≤50m accuracy requirement, immutable original transition timestamp, event-bound fix identity, and Fuel purchase GPS's separate 30-second policy.

The Android worker now reserves each acquisition attempt against the durable Driver-event evidence sidecar. The attempt count is persisted before each provider request, survives WorkManager re-execution and Room/process reopen, and cannot be reset by failed-evidence reactivation. The worker uses its existing approximately 10-second cadence and stops when either 12 attempts have been consumed or the original 120-second evidence window expires. A thirteenth attempt is not permitted. Execution deferrals that occur before a provider request do not consume an acquisition attempt, but every re-entry must recheck the same original deadline.

The browser/domain policy now applies `gps-event-fix-v2` (120 seconds) to new Driver-event evidence while preserving `location-evidence.v1` (30 seconds) for Fuel purchase evidence. Historical Driver evidence remains under its originally persisted policy version; do not relabel existing snapshots. Exact-boundary, post-deadline, attempt-limit and durable-recovery regressions are required. WPR-0102 and AUTH-11 remain open until all platform paths, rendered evidence states and exact-head acceptance evidence are verified; this implementation slice does not close the broader WP-09 acceptance matrix.

**Legacy retry-state migration:** older `location-evidence.v1` Driver sidecars did not persist an attempt counter. When such a sidecar is first resumed under the new worker, its prior three-attempt maximum is conservatively counted as already consumed; the new worker then persists attempts four through twelve. New `gps-event-fix-v2` sidecars begin at zero. This prevents an upgrade or process restart from resetting the total acquisition budget.

**Cross-runtime retry/recovery parity follow-up:** new Browser/Dexie Driver-event sidecars now initialize and retain `attemptCount: 0` as part of the shared evidence record, and Browser evidence reactivation accepts the approved 120-second original-transition window (not the former 30-second window). Fuel sidecars do not receive a Driver attempt counter and remain on their independent 30-second evidence policy. Legacy Driver v1 sidecars without a stored counter remain conservatively treated as having consumed the former three attempts when resumed by Android.


## Policy-version preservation across recovery — 2026-12-10

New Driver-event sidecars use `gps-event-fix-v2`: ≤50 m accuracy, a 120,000 ms event-time window and twelve bounded acquisition attempts. Existing Driver-event sidecars tagged `location-evidence.v1` retain their original 30,000 ms window and conservatively consumed legacy attempt count. Recovery, worker scheduling, acquisition, reactivation and fix verification must read the sidecar's immutable `policyVersion`; they must not infer a newer policy from the event subject type. Fuel purchase sidecars remain on `location-evidence.v1` and the separate 30,000 ms rule. The Browser and Android implementations now apply this versioned rule; exact-head CI and rendered/device acceptance remain the evidence gate.


## WP-07 exact-head automated verification and device deferral — 2026-12-10

The current implementation head `1bfa92278f6c1472c470d9ac2053e0e127b05efb` passed Sam Travels CI run [#8185](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48443802447), including Architecture, Web, Android, cross-platform encrypted backup restore, production geocoder verification and integrated regression. Separate Android Driver GPS acceptance run [#392](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48443802430) also passed.

The final policy contract is: new Driver-event sidecars use `gps-event-fix-v2`, 120,000 ms, ≤50m accuracy and 12 bounded acquisition attempts; persisted historical Driver v1 sidecars retain their 30,000 ms window and legacy attempt history; Fuel purchase evidence remains separately 30,000 ms. The immutable sidecar policy version governs capture/recovery/verification. Do not relabel historical evidence or extend Fuel policy.

Physical Android phone/OEM acceptance is intentionally scheduled after WP-08 and all related PRs have been merged. CI/emulator results do not satisfy that later gate. Record physical-device evidence against the checklist in `DRIVER_WORKFLOW_CONTRACT_RECONCILIATION.md` §38. Following phone acceptance, perform Driver-screen UI polish; other screens follow later under their own contracts.