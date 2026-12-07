# Sam Travels UI/UX Redesign — Frozen Product and Execution Contract

Status: product-owner-approved; frozen for the current redesign rollout.
Baseline: `e990ad7e2b74459dc86ac24ae984e625ca97c8ea`.
Delivery target: one-hour accelerated delivery objective. The time target never overrides correctness, scope gates, or truthful verification.
Current authorization: Batch 2 only (Drive), on branch uiux/batch-2-drive. Batch 3 and later remain gated.

This document is the controlling product/execution addendum for the current redesign. It supersedes earlier optional-visual-system language and earlier presentation-only choices where they conflict with the decisions below. Domain, application, persistence, recovery, security, lifecycle, and native platform contracts remain authoritative.

## 1. Frozen product decisions

### Product identity
- Visual direction: **Premium but practical (Direction C)**.
- The application should feel like a professional driver-first financial product: calm, confident, readable, efficient and trustworthy.
- Prioritise clarity and speed of everyday operation over decorative effects.
- Use tabular numerals for monetary values, distances, durations and other changing numeric data.
- Use semantic state treatments for success, warning, error, pending, unavailable and disabled; never communicate important state by colour alone.

### Primary navigation
Exactly four primary destinations, in this order:
1. Drive
2. Timeline
3. Performance
4. Business

Compatibility detail: the existing route/screen key for the fourth destination remains `Admin`, while its visible navigation and shell identity remain `Business`. Admin is the management hub within Business, not a fifth destination. Do not rename route IDs or break existing hashes in this redesign.

Settings remains a top-corner gear/panel and is not a primary destination.

### Drive requirements for later stages
- Show two separate daily progress milestones: Operating Breakeven and Full-Cost Breakeven.
- The two values must come from existing authoritative calculations and must not be conflated.
- Operating Breakeven excludes traffic challans.
- Full-Cost Breakeven includes only the authoritative cost components and paid-challan recognition already defined by the calculation contracts.
- Show readiness truthfully: not configured, partially configured, source unavailable, calculation incomplete, or fully calculated. Never display an invented ₹0 or a broken percentage for missing costs.
- Monthly Driver Target remains in Performance, not the daily Drive strip.
- The progress strip links to the relevant Performance explanation.
- Any progress ratio must use the correct existing revenue/progress measure and daily threshold; it must not compare expense totals to revenue thresholds.

### Shift duty and End-of-Day summary (Batch 2)
- Use a direct Online / Offline shift toggle in the Drive header. Starting a shift uses the existing workflow and odometer validation.
- Before committing Offline / Shift End, require a quick explicit confirmation and valid end odometer where required.
- There is no post-commit Shift End Undo. Do not add reversal code, events, repository methods, or workflow contract changes.
- Preserve existing v2 Shift End events, odometer finalization, selected-driver lock handling and immutable event history without modification.
- A successfully committed Shift End automatically presents a dismissible End-of-Day Summary. The summary remains accessible later through Timeline.
- Separate recorded revenue, allocated costs and calculated profit. Withhold profit when required source data is incomplete; never label provisional values as final.
- Prevent duplicate taps and duplicate submissions through existing busy/revision/idempotency controls.

### Drive layout, forms and native overlay
- Pin the Trip Swipe Bar (Going to Pickup → Start Trip → End Trip) in a fixed bottom dock immediately above the four-tab navigation while Online.
- Stack Cancel Ride immediately above the swipe bar, visible only during Going to Pickup and In Trip. Use the existing workflow's valid transition for each state.
- Keep Fuel entry persistently accessible Offline, Online/Idle, Going to Pickup and In Trip. It must not change shift or trip state.
- Fare, Toll, Parking, Cancellation and Fuel forms use consistent placement and existing validation/submission paths.
- When the Android soft keyboard opens, hide the bottom dock and navigation, keep the active form and Submit accessible, and respect dynamic viewport height and safe-area insets.
- Batch 3 Capacitor overlay must preserve the same relative dock placement and interaction contract without changing native bridge signatures.

### Other screens for later stages
- Timeline: chronological real events with Today, Yesterday, This Week and custom date/range filters; summary totals must derive from filtered authoritative records.
- Performance: read-only financial overview with explainable drill-downs for revenue, costs, Operating Breakeven, Full-Cost Breakeven, P&L and Driver Target. Use existing calculation outputs and provenance; do not duplicate formulas.
- Business: sectioned existing management capabilities, including vehicle/driver compliance, maintenance, loans, commissions, traffic challans and other business information. Do not invent modules or fields.
- End-of-day summaries must distinguish recorded daily facts from allocated fixed costs and calculated profit.

## 2. Frozen delivery batches

| Batch | Stages | Scope | Current status |
|---|---|---|---|
| 1 | 1–3 | Shell audit, shared visual tokens, responsive shell/navigation | Implemented; PR #121 draft/unmerged |
| 2 | 4 | Drive, dual breakeven strip, five-state readiness, shift toggle with pre-commit confirmation, pinned trip dock, anytime Fuel, keyboard-safe forms, End-of-Day summary | Authorized; implementation in progress |
| 3 | 5 | Capacitor overlay parity using existing bridge/state/form contracts | Not started; approval required |
| 4 | 6–7 | Timeline filters and Performance explainability | Not started; approval required |
| 5 | 8–9 | Business/Admin presentation and full application acceptance | Not started; approval required |

No later-stage UI, logic, tests or migrations may be started as part of Batch 1.

## 3. Batch 1 acceptance criteria

### Stage 1 — Shell audit
- Inventory existing shell, route, navigation, screen-host, global readiness/recovery and responsive-style files.
- Identify exact files to modify and preserve.
- Record compatibility constraints, especially the existing `Admin` route key / `Business` label.
- No source changes are required merely to complete the audit.

### Stage 2 — Visual system
- Define one shell-level token stylesheet for colour, typography, tabular numerals, spacing, radii, semantic states, shadows, viewport and safe-area values.
- Keep existing driver/overlay token contract authoritative for native overlay consumption.
- Do not rewrite existing feature CSS or individual screens in this stage.
- Keep the visual system readable at narrow Android widths and wide browser widths.

### Stage 3 — Responsive shared shell
- Preserve four destinations and existing route identities.
- Keep bottom navigation on narrow screens; use a left navigation rail on wide screens.
- Keep Settings accessible from the top header.
- Provide an optional global status/recovery content slot without inventing runtime state or a new state owner.
- Preserve startup, readiness, feature-failure and recovery presentations.
- Preserve feature-screen composition, screen contracts and URL history.
- Respect safe areas, dynamic viewport height, keyboard/scroll behaviour, keyboard focus and accessible navigation semantics.

### Batch 1 verification
- Focused shell/accessibility/responsive tests pass.
- TypeScript and production build pass.
- Existing routing and screen-host tests pass.
- Diff contains only approved shell, token, test and documentation paths.
- No domain, application, repository, storage, persistence, native bridge or feature-screen internals changed.
- CI results are reported against the exact batch commit. A full six-gate run is required before final-head delivery claims; no gate may be skipped or weakened.
- Physical-device acceptance remains separate from browser/build CI.

## 4. Non-negotiable execution guardrails

1. **Inspect before editing.** Confirm current main head, target branch head, clean baseline, exact file contents, callers, tests and existing contracts.
2. **No extra features.** Implement only frozen, explicitly approved scope. No speculative settings, screens, database fields, abstractions, or new workflows.
3. **Strict stage boundaries.** Modify only files required for the currently authorized stage. Do not preview-implement later stages.
4. **Protected ownership.** Do not rewrite or replace domain calculations, application services, repositories, persistence layers, state machines, recovery, backup/restore, lifecycle gates, security boundaries or Capacitor bridge contracts.
5. **No drive-by refactors.** Leave unrelated code and existing user work untouched.
6. **No fake wiring.** Every control changed in an authorized stage must have a real, defined action. Do not claim global status integration where only an empty/injection slot exists.
7. **No test weakening.** Never delete, skip, loosen or rewrite assertions merely to make a build pass.
8. **Preserve work.** Never use broad destructive reset commands such as `git checkout .` to recover. Inspect diffs and use targeted recovery only after confirming no user work will be lost.
9. **Review before commit.** Run focused tests/build, inspect the complete diff, confirm only approved paths changed, and verify no protected files changed.
10. **Commit safely.** Work on a dedicated batch branch. Commit only after local/available checks pass. Do not push directly to main. Use a draft PR for review where repository workflow permits.
11. **No merge without permission.** A passing CI or draft PR does not authorize merging.
12. **Exact evidence.** Report the exact commit SHA, test commands/results, CI run and gate outcomes, changed files, and unresolved limitations.
13. **Separate evidence classes.** Build/test success is not physical-device acceptance, real-record reconciliation, or user acceptance.
14. **Stop on conflict.** If a requirement cannot be implemented without violating an authoritative contract or expanding scope, stop and report the precise blocker.
15. **Wait between batches.** After a batch report, stop and wait for explicit authorization before the next batch.

## 5. Progress-report format

Keep updates concise:
- Files changed (maximum three-line summary where practical).
- What was implemented.
- Focused tests/build/CI evidence.
- Exact commit SHA and draft PR link if created.
- Remaining blockers or limitations.

Do not produce long planning essays during execution. Do not output code snippets as a substitute for changing the actual repository.

## 6. Current work record

- Baseline main head confirmed at `e990ad7e2b74459dc86ac24ae984e625ca97c8ea`.
- Batch 1 branch: uiux/batch-1-shell; commit 5d66f06c7152b214740164e3157920a2a1078d61; PR #121 remains draft and unmerged.
- Stage 1 audit documented in docs/UI_UX_SHELL_AUDIT.md.
- Batch 1 six-gate CI evidence: run 47761007918, all six jobs passed on the exact Batch 1 head.
- Batch 2 is authorized on uiux/batch-2-drive, based on the Batch 1 commit. Main remains unchanged.
- Batch 2 changes must preserve the frozen no-Undo shift contract and all ten acceptance points above.


## 7. Batch 2 acceptance — binding checklist

1. **Shift toggle:** Online starts through the existing workflow; Offline requires explicit pre-commit confirmation and existing odometer validation. Duplicate taps are blocked. A failed transition leaves the driver Online and exposes the actual failure.
2. **Trip dock:** The swipe action is pinned immediately above the four-tab navigation while Online and exposes only the action valid for the persisted workflow state. No second workflow engine is introduced.
3. **Cancel Ride:** It is secondary, stacked above the swipe action, and shown only in Going to Pickup and In Trip. It dispatches the existing state-appropriate event.
4. **Fuel:** The persistent Fuel entry is available in Offline, Online/Idle, Going to Pickup and In Trip. Opening or saving Fuel does not mutate shift or trip state and uses the existing form/persistence path.
5. **Financial strip:** Operating and Full-Cost Breakeven are separate daily outputs. Five readiness states remain distinct: fully calculated, partially configured, source unavailable, calculation incomplete and unconfigured. No false zero or invalid percentage is rendered.
6. **Forms:** Fare, Toll, Parking, Cancellation and Fuel retain their existing validation and save paths and occupy a predictable zone above the dock.
7. **Keyboard:** On numeric-keyboard open, the dock and bottom navigation collapse; the active form scrolls and its Submit remains accessible. Dynamic viewport and safe-area insets are respected.
8. **End-of-Day:** A successfully committed Shift End presents a dismissible summary. Recorded revenue, allocated costs and calculated profit are distinguished; incomplete profit is withheld. The same shift summary remains accessible from Timeline.
9. **Protected engine:** No changes to v2 shift-end events, odometer finalization, selected-driver lock handling, immutable event history, calculation engines, repository contracts or native bridge signatures. No post-commit Undo or reversal workflow.
10. **Platforms:** PWA and Capacitor use the same relative dock placement, state visibility and action contract. Pixel coordinates may adapt to each platform viewport.

### Batch 2 execution guardrails
- Adapt presentation to the authoritative workflow; do not change the workflow engine to simplify the UI.
- Do not close Batch 2 on build success alone. Review the complete diff and run all six required CI gates on the exact final head.
- Keep PR #121 draft and unmerged; do not modify main. PR #122, if created, must remain draft and target uiux/batch-1-shell so its diff is Batch 2 only.
- Do not claim physical-device acceptance from browser tests or CI.


## 8. Batch 3 — Capacitor overlay parity (authorized)

- Preserve the normative native overlay contract: shift start/end remain PWA-controlled; the overlay is visible only after a committed shift start and is dismissed only after a committed shift end; Cancel Ride remains limited to Going to Pickup (before Start Ride).
- Use the existing shared swipe/action contract and visual-token contract. Add an explicit accessible button fallback that invokes the same validated callback as the swipe.
- Provide an overlay Fuel shortcut to the existing PWA-owned Fuel entry. Do not create a native Fuel form, parallel fuel record store, alternate submission path, or bridge signature.
- Preserve the single WindowManager overlay and its touch/focus lifecycle. Keep `FLAG_NOT_FOCUSABLE` while no editable form is shown; clear it and `FLAG_ALT_FOCUSABLE_IM` while forms are available; request `SOFT_INPUT_ADJUST_RESIZE`; resize the overlay scroll viewport to visible display bounds.
- Do not force the PWA CSS keyboard/visual-viewport behavior onto the native overlay. Do not alter Kotlin/Java Capacitor bridge signatures, workflow ownership, Room schemas, or native service lifecycle.
- Verify focus/IME policy, accessible action dispatch, existing form recovery, and the full six-gate CI suite on the exact final Batch 3 head. Physical-device keyboard/focus acceptance remains a separate evidence class.
