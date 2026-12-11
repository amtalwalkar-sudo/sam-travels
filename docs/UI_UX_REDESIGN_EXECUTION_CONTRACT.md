# Sam Travels UI/UX Redesign — Frozen Product and Execution Contract

Status: product-owner-approved; frozen for the current redesign rollout.
Baseline: `e990ad7e2b74459dc86ac24ae984e625ca97c8ea`.
Delivery target: one-hour accelerated delivery objective. The time target never overrides correctness, scope gates, or truthful verification.
Current authorization: Batch 1 only (Stages 1–3). Each later batch requires an explicit user "Next" / authorization.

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
4. Admin

Compatibility detail: the existing route/screen key for the fourth destination remains `Admin`, and its visible navigation and shell identity are also **Admin**. Do not rename route IDs or break existing hashes in this redesign.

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

### Shift-end confirmation and end-of-day summary for later stages
- Before committing a manual End Shift action, present a one-step confirmation pop-up with **End Shift** and **Back** actions after required inputs and workflow prerequisites are satisfied.
- Selecting **End Shift** confirms and commits the normal shift-end transaction exactly once. Selecting **Back** or dismissing the pop-up cancels the pending intent and leaves the shift unchanged; it creates no shift-end event and triggers no shift-end GPS evidence request.
- This is a pre-commit confirmation, not a post-commit Undo. Do not show or promise a five-second Undo window, and do not add a compensating rollback solely to support this interaction.
- A successfully committed shift end should automatically present a dismissible End-of-Day Summary.
- Protect against duplicate taps and duplicate durable records. App interruption/restart/offline behaviour must follow the authoritative transaction and recovery contracts.

### Forms and native overlay for later stages
- Fare, Toll, Parking, Cancellation and Fuel use consistent field order, validation, submission feedback and relative placement.
- Fuel remains accessible in every valid duty/trip state.
- PWA and Capacitor overlay share the authoritative state/action/form contract and the existing token source. Use relative screen placement and adaptive sizing, not identical pixel coordinates.
- Do not create a second state machine or modify native bridge ownership to achieve visual parity.

### Other screens for later stages
- Timeline: chronological real events with Today, Yesterday, This Week and custom date/range filters; summary totals must derive from filtered authoritative records.
- Performance: read-only financial overview with explainable drill-downs for revenue, costs, Operating Breakeven, Full-Cost Breakeven, P&L and Driver Target. Use existing calculation outputs and provenance; do not duplicate formulas.
- Admin: sectioned existing management capabilities, including vehicle/driver compliance, maintenance, loans, commissions, traffic challans and other business information. Do not invent modules or fields.
- End-of-day summaries must distinguish recorded daily facts from allocated fixed costs and calculated profit.

## 2. Frozen delivery batches

| Batch | Stages | Scope | Current status |
|---|---|---|---|
| 1 | 1–3 | Shell audit, shared visual tokens, responsive shell/navigation | Authorized now |
| 2 | 4 | Drive, dual progress strip, readiness, consistent forms, pre-commit End Shift confirmation, end-of-day summary | Not started; approval required |
| 3 | 5 | Capacitor overlay parity using existing bridge/state/form contracts | Not started; approval required |
| 4 | 6–7 | Timeline filters and Performance explainability | Not started; approval required |
| 5 | 8–9 | Admin presentation and full application acceptance | Not started; approval required |

No later-stage UI, logic, tests or migrations may be started as part of Batch 1.

## 3. Batch 1 acceptance criteria

### Stage 1 — Shell audit
- Inventory existing shell, route, navigation, screen-host, global readiness/recovery and responsive-style files.
- Identify exact files to modify and preserve.
- Record compatibility constraints, especially the existing `Admin` route key and visible `Admin` label.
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
- Dedicated branch: `uiux/batch-1-shell`.
- Stage 1 audit documented in `docs/UI_UX_SHELL_AUDIT.md`.
- Batch 1 implementation and verification are tracked in the branch/PR and must be updated with exact evidence before the batch is declared complete.


## 7. Current authorization, stacked-branch and authority reconciliation — 2026-12-09

### Authorization remains Batch 1 only

The main-branch authorization line at the top of this contract remains controlling: Batch 1 only. No explicit user authorization for Batches 2–5 was found in the available conversation record. Batch 1 implementation authorization did not itself authorize merging PR #121: §4.11 separately requires no merge without permission, PR #121's own body says draft/unmerged pending product-owner approval, and no explicit merge approval was found. Live metadata nevertheless shows PR #121 merged to main. A CI pass, branch creation, PR description, branch-local contract edit or merge into a stacked feature branch is not user authorization. Do not start further UI/UX implementation or merge any later batch into main without explicit user authorization. Do not infer retroactive approval for PR #121.

### Live PR and branch facts

| Batch / PR | Exact PR head and CI | Live merge state | Scope / acceptance boundary |
|---|---|---|---|
| Batch 1 / PR #121 | Head 5d66f06c7152b214740164e3157920a2a1078d61; run #47761007918; all six jobs passed | Merged to main at 5674c45268c9034af26b94adf8fdb660235a86b2 | This is the only batch authorized by this contract and the only UI/UX batch included in main / PR #126 base. Physical-device and user-usability acceptance remain separate. |
| Batch 2 / PR #122 | Head 3c73c142668196066cd6377807f4ca522a6f2542; run #47773556037; all six jobs passed | Closed/merged into uiux/batch-1-shell at 3c02089332ce92bc44a64e241f32eb9d5453d32d; not merged to main | PR body says draft/unmerged and main untouched. It explicitly omits post-commit Undo, conflicting with the main Batch 2 product contract below. |
| Batch 3 / PR #123 | Head 8d5d58d60dcae48b06bbf878fefb0081fd36a409; run #47785359030; all six jobs passed | Closed/merged into uiux/batch-2-drive at 2bfddff767f18e1db29e2cc74399f4fd52b31fc7; not merged to main | PR body says draft/unmerged and “no merge authorized”. |
| Batch 4 / PR #124 | Head 9b07c60523000474956462ce307d79f6735e411d; run #47805316568; all six jobs passed | Closed/merged into uiux/batch-3-capacitor-overlay at 35edf934da505e83fed64c72f4de78109dabe96a; not merged to main | PR body describes a draft stacked branch and says final-head CI will be verified; the exact-head run above is independently confirmed here. |
| Batch 5 / PR #125 | Head 92529bbfa5d03590b1ae7a358247f0129d196ec7; run #47960542844; all six jobs passed | Closed/merged into uiux/batch-4-timeline-performance at 66488dcf2988dfd8cef391f55c6b1eeac55e3a64; not merged to main | PR body says draft/unmerged pending explicit user acceptance and merge authorization. |

The four later branches are a stacked feature chain, not main: comparison against main shows uiux/batch-2-drive ahead 19 / behind 1; uiux/batch-3-capacitor-overlay ahead 36 / behind 1; uiux/batch-4-timeline-performance ahead 94 / behind 1; uiux/batch-5-business-settings ahead 93 / behind 1. PR #126 targets main at 5674c452 and does not include Batches 2–5. All-six CI success on those branch heads is test evidence only; it does not authorize merge or establish physical-device acceptance.

The branch-local copy of this contract on uiux/batch-5-business-settings is not an owner authorization source. Its header says “Batch 2 only” and that Batch 3 and later remain gated, while §8 labels Batch 3 authorized; it has no corresponding Batch 4/5 authorization sections. This is internally inconsistent with the PR #123–#125 implementation/merge state. The PR bodies themselves repeatedly say draft/unmerged, awaiting user acceptance or no merge authorized. Preserve these facts; do not infer retroactive approval and do not merge/retarget the stacked branch chain into main.

### Product-contract reconciliation and remaining delivery boundaries

1. **Primary navigation label — resolved:** the owner confirmed **Admin** as the visible fourth destination, consistent with `UI_UX_SHELL_FOUNDATION_CONTRACT.md` Stage 4. This contract now uses Admin for both the visible label and existing route key. PR #121's Business label on main is an implementation discrepancy to correct through the normal authorized delivery path; this documentation decision does not itself authorize a merge or alter PR state.
2. **Shift End confirmation — resolved:** the owner requires a pre-commit confirmation pop-up with **End Shift** and **Back** actions. This is not a post-commit Undo. The Driver Workflow contract owns the transaction semantics; this contract owns the presentation. PR #122's no-post-commit-Undo wording is consistent with this decision, but the pre-commit confirmation requirement must be represented in the owner contract and later acceptance evidence.
The Admin navigation and Shift End confirmation owner decisions are resolved in the current contract. Later batch authorization requirements remain unchanged; documentation reconciliation does not authorize implementation of Batch 2 or later.

3. **Visual-system precedence:** the Stage 4 clean-slate decision permits a custom presentation and says no mandatory screen template/design system/component library is imposed. Direction C and Batch 1 shell tokens remain in this execution contract. Treat Stage 4 as the current shell architecture boundary; do not turn prior tokens into a mandatory feature-screen design system.

No production source, test, PR status, branch or merge was changed by this reconciliation. This section records live facts and authorization boundaries only.
