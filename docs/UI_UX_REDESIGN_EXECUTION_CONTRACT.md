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

### Undo and end-of-day summary for later stages
- A successful shift-end action should automatically present a dismissible End-of-Day Summary.
- A real five-second Undo opportunity is paired with the summary and remains visible during its recovery window.
- Undo is implemented only where the existing lifecycle and transaction contracts support a genuine reversible transition.
- Do not fake rollback with a toast, destructively delete financial records, or reverse an already irreversible external operation.
- Protect against duplicate taps and duplicate durable records.
- App interruption/restart/offline behaviour must follow the authoritative transaction and recovery contracts. Do not promise rollback beyond what those contracts prove.

### Forms and native overlay for later stages
- Fare, Toll, Parking, Cancellation and Fuel use consistent field order, validation, submission feedback and relative placement.
- Fuel remains accessible in every valid duty/trip state.
- PWA and Capacitor overlay share the authoritative state/action/form contract and the existing token source. Use relative screen placement and adaptive sizing, not identical pixel coordinates.
- Do not create a second state machine or modify native bridge ownership to achieve visual parity.

### Other screens for later stages
- Timeline: chronological real events with Today, Yesterday, This Week and custom date/range filters; summary totals must derive from filtered authoritative records.
- Performance: read-only financial overview with explainable drill-downs for revenue, costs, Operating Breakeven, Full-Cost Breakeven, P&L and Driver Target. Use existing calculation outputs and provenance; do not duplicate formulas.
- Business: sectioned existing management capabilities, including vehicle/driver compliance, maintenance, loans, commissions, traffic challans and other business information. Do not invent modules or fields.
- End-of-day summaries must distinguish recorded daily facts from allocated fixed costs and calculated profit.

## 2. Frozen delivery batches

| Batch | Stages | Scope | Current status |
|---|---|---|---|
| 1 | 1–3 | Shell audit, shared visual tokens, responsive shell/navigation | Authorized now |
| 2 | 4 | Drive, dual progress strip, readiness, consistent forms, real Undo, end-of-day summary | Not started; approval required |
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
- Dedicated branch: `uiux/batch-1-shell`.
- Stage 1 audit documented in `docs/UI_UX_SHELL_AUDIT.md`.
- Batch 1 implementation and verification are tracked in the branch/PR and must be updated with exact evidence before the batch is declared complete.
