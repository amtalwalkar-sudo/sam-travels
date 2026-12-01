# UI/UX Modernisation — Interactive Control and Workflow Verification Matrix

**Baseline:** `main` at `94ef81ba646608918b94c67504eed896a95b1042`  
**PR:** #110 — `feat/ui-ux-shell-functional-modernisation`  
**Status vocabulary:** Passed / Failed / Blocked / Not verified / Out of scope  
**Initial status:** All entries below began as **Not verified**; source/tests are inventory references, not pass claims.

## Latest executed evidence

- Workflow: [Sam Travels CI run 46727865987](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/46727865987), tested PR head `67f2e79f1b465b43b6c19c39ddecabc3f481ee83`.
- Architecture and Web jobs: **Passed**.
- Android job: **Failed** in the required Android Room/workflow/backup reliability gate. Two acceptance failures were reported:
  - `AdminEntryPathAuditCapacitorAcceptanceTest.calculationAndExpenseEntryPathsCommitThroughRoomBackedWebView`: assertion `Vehicle saved` failed.
  - `AdminFormsCapacitorAcceptanceTest.replacementAdminFormsUseRoomBackedWebView`: assertion `Work configured` failed; the rendered Admin/Work view remained at `Checking the active Driver and Vehicle…`.
- The integrated regression gate failed because Android concluded `failure`; the cross-platform backup and production geocoder jobs were skipped under this PR run's conditions.
- The Android log also contains a Room parity test stack location at `DriverTripFinancialStoreTest.kt:123`, but the reported test summary lists only the two acceptance failures above. Treat that log line as diagnostic evidence to inspect, not as a separately confirmed failing test.
- Previous run `46705336955` recorded earlier settlement-preview and Work-state timeouts on an older commit. Do not carry those forward as the latest failure without reproducing them.
- These failures remain release-blocking. No affected verification row is marked Passed based on the current run.


## 1. Global shell and application controls

| Screen/component | Control inventory | Expected behaviour to verify | Existing evidence reference | Status |
|---|---|---|---|---|
| Application shell | Drive, Timeline, Performance, Admin navigation buttons | Navigate to the correct destination; update active/current semantics; preserve authoritative runtime state | `ApplicationShell.tsx`; `presentation-accessibility-responsive.test.tsx` | Not verified |
| Application shell | Settings open/close button | Expand/collapse Settings, expose accurate expanded state and controlled panel; close after navigation | `ApplicationShell.tsx`; shell accessibility test | Not verified |
| Settings | Internet On/Off toggle | Reflect and invoke the existing network preference; remain truthful about local-first operation | `App.tsx`; `use-driver-workspace` | Not verified |
| Settings / Backup | Connect Dropbox, disconnect, refresh history, back up now | Invoke correct account/backup operation and report durable result or failure | `BackupPanel.tsx`; backup browser and Android tests | Not verified |
| Backup | Show/copy recovery key | Reveal/copy only the intended key; never log it; preserve warning | `BackupPanel.tsx` | Not verified |
| Backup | Retention input and Apply retention | Validate and apply selected retention policy; preserve protected recovery checkpoints | `BackupPanel.tsx` | Not verified |
| Backup | Select backup, confirm restore, Restore selected backup | Require confirmation; create recovery checkpoint; restore selected backup; report actual outcome | `BackupPanel.tsx`; backup/restore failure tests | Not verified |
| Backup checkpoints | Refresh, Verify and discard, Discard verified, Roll back | Enforce valid checkpoint-state actions and preserve recovery guarantees | `BackupPanel.tsx`; Android restore tests | Not verified |
| Device readiness | Open prompt, close, per-setting action, expand recommendations, Continue | Correctly open OS setting destinations, preserve readiness gating and not falsely dismiss unresolved blockers | `DeviceReadinessPrompt.tsx`; device readiness tests | Not verified |

## 2. Drive / Work

| Screen/component | Control inventory | Expected behaviour to verify | Existing evidence reference | Status |
|---|---|---|---|---|
| Work state panel | Shift-start odometer input and Start shift | Validate against latest confirmed odometer and selected operating configuration; dispatch one authoritative start action | `DriverWorkflowPanel.tsx`; driver workflow tests | Not verified |
| Work state panel | 04:00 boundary odometer and Confirm odometer and rotate shift | Respect boundary/active-trip deferral; dispatch one valid rotation; show durable result only after commit | `DriverWorkflowPanel.tsx`; shift rotation integration tests | Not verified |
| Work state panel | State-aware swipe bar | Use shared JSON action mapping, direction, intent travel, completion threshold, reset and one-action semantics | `SwipeActionBar.tsx`; `driver-swipe-presentation-v1.json`; swipe tests | Not verified |
| Work state panel | Cancel trip | Only available in the permitted pickup state; dispatch authoritative cancel transition once | `DriverWorkflowPanel.tsx`; driver workflow tests | Not verified |
| Work state panel | Shift-end odometer and End shift | Validate odometer and pending obligations; dispatch authoritative shift end once | `DriverWorkflowPanel.tsx`; driver workflow tests | Not verified |
| Pending cancellation fee | Fee input and Save cancellation fee | Preserve working copy; accept explicit zero; save once; recover after failure | `DriverWorkflowPanel.tsx`; driver recovery tests | Not verified |
| Pending trip financials | Fare, optional Toll/Parking fields and payer selectors; Submit trip financials | Preserve empty-versus-zero semantics; require Fare; persist one submission; verify payer and summary | `DriverWorkflowPanel.tsx`; trip financial tests | Not verified |
| Pending recovery | Retry GPS | Retry only eligible pending action; preserve event identity/idempotency; show truthful result | `DriverWorkflowPanel.tsx`; recovery tests | Not verified |
| Fuel entry | Open/close Fuel Entry launcher | Open/close without losing the same form working copy | `FuelEntryPanel.tsx`; shared form recovery tests | Not verified |
| Fuel entry | Odometer, price/kg, amount, partial-refill checkbox | Validate inputs; derive quantity; preserve full-tank default; retain in-progress values | `FuelEntryPanel.tsx`; fuel form tests | Not verified |
| Fuel entry | Submit fuel purchase | Submit once through shared form runtime; verify durable record, derived values and read-model refresh; preserve data on recoverable failure | `FuelEntryPanel.tsx`; fuel browser/Room tests | Not verified |
| Fuel history | Each recorded purchase's correction action | Append an attributable correction; preserve original purchase and refresh projections | `FuelPurchaseCorrection.tsx`; correction tests | Not verified |

## 3. Timeline

| Screen/component | Control inventory | Expected behaviour to verify | Existing evidence reference | Status |
|---|---|---|---|---|
| Timeline toolbar | Refresh | Reload selected period; preserve last good view while refreshing; show error truthfully | `TimelineScreenShell.tsx`; timeline tests | Not verified |
| Timeline location | Allow/turn off location names | Respect user choice and network policy; do not alter saved GPS evidence | `TimelineScreenShell.tsx`; reverse-geocoding tests | Not verified |
| Period navigation | Day / Week | Switch mode without changing selected date or event facts | `PeriodNavigation.tsx`; timeline presentation tests | Not verified |
| Period navigation | Today | Return to current local date; disabled only when already there | `PeriodNavigation.tsx` | Not verified |
| Period navigation | Previous/Next day or week | Move exactly one period with Asia/Kolkata date semantics | `PeriodNavigation.tsx`; timeline date tests | Not verified |
| Period navigation | Date picker | Jump directly to selected date and update view | `PeriodNavigation.tsx` | Not verified |
| Week view | Each day button | Select the chosen date and open day mode | `PeriodNavigation.tsx` | Not verified |
| Event sequence | Each event card | Open details for the selected event only | `TimelineEventCard.tsx` | Not verified |
| Event/shift details | Close and Back to activity controls | Close correct detail layer and restore prior timeline context | `TimelineEventDetail.tsx`; `TimelineShiftDetail.tsx` | Not verified |

## 4. Performance

| Screen/component | Control inventory | Expected behaviour to verify | Existing evidence reference | Status |
|---|---|---|---|---|
| Period presets | Today, This week, This month, Custom, Lifetime | Set exact date range; enforce valid range; disable Lifetime until source data exists | `PerformanceScreen.tsx` | Not verified |
| Period form | Period from/to date inputs and Refresh performance | Validate range, load authoritative calculation output, prevent duplicate request and show truthful loading/error | `PerformanceScreen.tsx`; controller tests | Not verified |
| KPI cards | Period revenue, eligible costs, net position, target, business distance, fuel cost/km, active days, average km/active day | Each card opens the correct explanation; displayed values match authoritative result/provenance | `PerformanceScreen.tsx`; calculation/presentation tests | Not verified |
| Lifetime panel | Lifetime target position and revenue/cost/net/target/month-count cards | Open the correct explanation without changing calculation state | `PerformanceScreen.tsx` | Not verified |
| Detail navigation | Daily details, Distance history, Monthly roll-up, Driver Passbook, Pre-business recovery tabs | Switch to the correct detail view and preserve selected period | `PerformanceScreen.tsx`; screen controller tests | Not verified |
| Daily/monthly/recovery tables | Every clickable value/status cell | Open the correct insight and preserve source meaning | `PerformanceScreen.tsx` | Not verified |
| Cost breakdown | Each category row | Open the correct category explanation | `PerformanceScreen.tsx` | Not verified |

## 5. Admin

| Section/component | Control inventory | Expected behaviour to verify | Existing evidence reference | Status |
|---|---|---|---|---|
| Admin workspace | Six expandable section buttons: Business setup, Vehicle, Driver, Compliance, Finance, Maintenance | Expand selected section, collapse prior section, expose correct ARIA state, preserve section state/data | `AdminWorkspaceShell.tsx`; Admin browser acceptance | Not verified |
| People and roles | Person name, Driver/Admin role checkboxes, Enroll person | Validate and persist identity/role through owning service; report result | `PersonIdentityPanel.tsx`; Admin identity tests | Not verified |
| People and roles | Person selector, active role selector, Activate role | Activate only permitted identity/role and preserve stable attribution | `PersonIdentityPanel.tsx` | Not verified |
| People and roles | Driver-to-vehicle selector/link | Invoke canonical assignment capability and display authoritative selection | `PersonIdentityPanel.tsx`; driver assignment tests | Not verified |
| Business setup | Business start date and Save/Set date | Persist approved setting and display source/effective date; no duplicate writes | `AdminBusinessSetupSection.tsx`; Admin browser acceptance | Not verified |
| Vehicle | Add vehicle, form fields, Create/Save vehicle, Cancel, Edit | Validate and persist through Vehicle owner; preserve identity/lifecycle policy | `AdminVehicleSection.tsx`; `AdminEntryPathAuditCapacitorAcceptanceTest` | Failed — `Vehicle saved` assertion in run 46727865987 |
| Driver | Add driver, fields, Save driver, Cancel, Edit, Configure for Work/Verify configuration | Persist driver records and assignment through owning services; show exact result | `AdminDriverSection.tsx`; `AdminFormsCapacitorAcceptanceTest` | Failed — `Work configured` assertion; view remained at active Driver/Vehicle check in run 46727865987 |
| Compliance | Add compliance/renewal, validity/cost/document/renewal selectors, Save record, Cancel | Preserve validity and renewal rules; reject invalid dates; verify durable record | `AdminComplianceSection.tsx`; Compliance browser acceptance | Not verified |
| Compliance corrections | Correct details/history toggle, field selector, corrected value, reason, Append correction | Append immutable correction with reason and expected revisions; preserve original | `ComplianceHistoricalCorrection.tsx`; correction tests | Not verified |
| Compliance overlap/review | All review actions, selectors and confirmations | Verify source pair, review status and action eligibility; no silent resolution | Compliance review components/tests | Not verified |
| Finance — loan | Add loan, Resume draft, loan fields, Save loan details, Close and keep draft | Preserve create/view-only loan policy; retain working copy and save once | `LoanDetailsForm.tsx`; Finance form tests | Not verified |
| Finance — payments | Open/close payment, prepayment and settlement forms; date/amount/method/reference/schedule/allocation inputs | Open correct draft, persist working copy, calculate preview through owner services | `LoanPaymentsPanel.tsx`; loan payment/prepayment tests | Not verified |
| Finance — payments | Preview settlement/prepayment, confirm settlement/prepayment, discard preview, suggest allocation, Save payment, Reverse | Enforce preview freshness, schedule rules, settlement cutoff, duplicate protection and reversal policy | `LoanPaymentsPanel.tsx`; `AdminEntryPathAuditCapacitorAcceptanceTest` | Failed — settlement preview remained at calculating state in run 46705336955; later Room queue fix not yet verified |
| Finance — expenses | Platform Fee and Miscellaneous Business Expense form fields and Save expense | Use correct form definition/owner; persist once; preserve in-progress copy | `AdminExpenseEntryForm.tsx`; expense form tests | Not verified |
| Finance — Performance settings | Monthly Driver Target form; pre-business cost amount/note fields; Save/Add actions; saved-entry list | Keep financial settings within the approved Finance section; persist through the existing form runtime and Performance settings owner | `AdminPerformanceSettingsSection.tsx`; Admin browser acceptance | Not verified |
| Compliance — challans | Traffic challan create/entry fields and save actions | Preserve challan ownership and full-cost/normal-cost inclusion rules | Challan section/form tests | Not verified |
| Maintenance | Resume draft, record type selector, Start service visit/general expense, Change rate | Open correct form/draft and preserve rate/record ownership | `AdminMaintenance.tsx`; Maintenance tests | Not verified |
| Maintenance | Visit/expense/rate fields, Add cost item, Save maintenance record/rate, Close and keep draft | Validate each item; save correct record; preserve draft on close; rate history remains immutable | `AdminMaintenance.tsx`; Maintenance integration tests | Not verified |
| Maintenance corrections | Correction expanders, corrected values, reason, append action | Append attributable correction and verify projected history | Maintenance correction components/tests | Not verified |
| Trip financial corrections | Record selector, field selector, corrected value, reason, Record correction | Append through correction service with expected revisions; preserve original event and financial record | `TripFinancialCorrectionSection.tsx`; trip correction tests | Not verified |

## 6. Native Android overlay controls

| Overlay component | Control inventory | Expected behaviour to verify | Existing evidence reference | Status |
|---|---|---|---|---|
| Overlay lifecycle | Show/restore panel, minimize panel, bubble tap to restore, bubble drag/dock | Preserve native permission and service lifecycle; restore the same authoritative state; do not create a second workflow | `DriverOverlayService.kt`; `DriverOverlayPresentation.kt`; overlay lifecycle tests | Not verified |
| Overlay trip action | State-aware SeekBar swipe and explicit Confirm {action} button | Use the shared JSON action mapping; same 95% completion and intent threshold; both paths invoke the same guarded transition; reset and disable during pending/recovery | `DriverOverlayPresentation.kt`; `DriverSwipePresentationContract.kt`; overlay tests | Not verified |
| Overlay trip cancellation | Cancel ride button | Visible only for going-to-pickup; dispatch cancel_ride once; disable while pending/financial obligation blocks | `DriverOverlayPresentation.kt`; overlay workflow tests | Not verified |
| Overlay cancellation fee | Fee input and Save fee action | Accept explicit zero; save through Room-owned form path once; preserve pending and retry semantics | `DriverCancellationFeePanel.kt`; Android form acceptance | Not verified |
| Overlay trip financials | Fare, Toll, Parking and payer controls; Submit action | Preserve required Fare and optional values/payers; save through the authoritative shared workflow and reconcile to PWA | `DriverTripFinancialPanel.kt`; Android workflow parity tests | Not verified |
| Overlay recovery | Retry pending action | Retry only eligible pending GPS action; preserve original event identity and idempotency | `DriverOverlayPresentation.kt`; `DriverOverlayService.kt`; recovery tests | Not verified |
| Overlay feedback | Pending, error, success and accessibility announcements; haptic confirmation where supported | Announce truthful operation state; haptics are supplemental; do not imply success before durable commit | Overlay presentation and recovery tests | Not verified |

## 7. Cross-surface and global failure paths

| Area | Required verification | Status |
|---|---|---|
| All submit/save controls | Invalid/missing values, rapid repeated taps, busy/disabled state, durable result, reload visibility | Not verified |
| All forms | Navigate away, switch app, background, close/reopen, process restart and phone restart where supported; restore correct working copy | Not verified |
| All recoverable operations | Offline, pending, failure, retry, stale revision and conflict; preserve input and avoid duplicate records | Not verified |
| Work swipe | Incomplete swipe, reverse direction, cancel, blur, disabled state, state change, double gesture, keyboard/screen-reader alternative | Not verified |
| Native overlay | Same shared action map, threshold, progress/reset, accessibility alternative, pending/result feedback and one-action protection | Not verified |
| Cross-surface workflow | Action from overlay reconciles in PWA; action from PWA reconciles in overlay; Room remains authoritative on Android | Not verified |
| Responsive | 320px, 360px, 390px, 430px, tablet and desktop widths; no clipped or hidden actions | Not verified |
| Accessibility | Label association, logical focus, visible focus, keyboard use, screen-reader state announcements, text scaling, contrast and reduced motion | Not verified |
| Backup/restore | Snapshot, interruption, restore, checkpoint validation and post-restore UI readback | Not verified |

## 8. Shell, feature composition and uncoupling verification

| Boundary | Required end-to-end property | Evidence to execute on this PR head | Status |
|---|---|---|---|
| Navigation identity vs renderer | Product destination registration is separate from the generic, replaceable shell renderer; renderer contains no feature implementation imports | `primary-shell-definition.ts`; `ApplicationShell.tsx`; alternate-destination and shell-independence tests in `presentation-accessibility-responsive.test.tsx` | Not verified |
| Application-to-feature screen wiring | Application composition selects the correct registered screen, supplies the exact context identity/version, and mounts through the shared host | `main.tsx` → `App.tsx` → `PrimaryScreenComposition.tsx` → `FeatureScreenHost.tsx`; `feature-screen-host.test.tsx`; rendered Work/Timeline/Performance/Admin browser journey | Not verified |
| Feature ownership and imports | External consumers use public feature entry points; feature renderers own their presentation; no reverse dependency or cycle is introduced | `npm run check:architecture`; `npm run features:check`; feature presentation registration/context tests | Not verified |
| Admin presentation boundary | Admin remains a non-persistent access/composition surface with an explicit typed screen context; capability records and services remain owned by their respective features; exactly six Admin sections remain | `packages/features/admin/runtime.ts`; `AdminWorkspace.tsx`; `feature-presentation.test.ts`; `admin-presentation-boundaries.test.ts`; rendered Admin browser acceptance | Not verified |
| Work and native overlay | Both presentation surfaces use the same versioned action map and authoritative workflow transitions; Room/bridge ownership remains native | `driver-swipe-presentation-v1.json`; Android swipe/overlay/workflow parity instrumentation; Android emulator gate | Not verified |

## 9. Evidence policy

For each row, record:
- Exact PR head SHA.
- Test name/command or manual procedure.
- Result and timestamp.
- Browser/device/viewport/platform.
- Evidence link or CI job.
- Failure details and linked corrective commit.
- Limitations (including physical-device/OEM testing not performed).

Do not mark a row Passed because the corresponding source exists, because a test file exists, or because an unrelated CI job is green. Every not-run item remains Not verified or Blocked.
