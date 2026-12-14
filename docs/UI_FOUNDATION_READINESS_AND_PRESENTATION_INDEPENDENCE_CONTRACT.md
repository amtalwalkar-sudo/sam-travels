# UI Foundation Readiness and Presentation Independence Contract

**Status:** Deferred — record and preserve; do not start execution now  
**Purpose:** Make the complete Sam Travels UI structurally complete, independently replaceable and acceptance-proven before any visual polishing or layout rearrangement begins.  
**Applies to:** The entire application: Drive/Work, Timeline, Performance, Business/Admin, all canonical forms, navigation and Settings/Backup, PWA, Capacitor/WebView, and the native Android driver overlay.

## 1. Scheduling and activation — mandatory

This contract is intentionally recorded ahead of the work so that a future ChatGPT session can resume it without interrupting the current architecture effort.

**Do not begin UI implementation while architecture gaps remain open.** A narrowly scoped, documentation-only preparation activity is permitted when separately authorized: preserve this contract, review existing UI audit/documentation, and prepare a source-grounded file-ownership/dependency map. This preparation does not activate the UI workstream and must not change production source, tests, runtime contracts, workflows, or application behaviour.

The order is:

1. Finish the currently authorized architecture work and close its outstanding architecture gaps.
2. Verify the architecture closeout against its own acceptance criteria and required CI gates on the exact final head.
3. Only after that closeout, bring this contract into the active plan and perform a fresh UI readiness audit against the then-current repository.
4. Close the UI-foundation gaps identified by that audit, within a separately authorized and controlled scope.
5. Prove the UI-foundation exit criteria in this contract.
6. Only then begin visual polishing, screen rearrangement or presentation redesign.

This document remains a deferred implementation contract. Its existence does not authorize UI implementation, scope expansion, merging, or changes to the active architecture plan. A separately authorized preparation-only documentation PR is allowed under the narrow exception above. Obtain explicit user authorization before beginning UI implementation after architecture closeout.

If a future session encounters this contract while architecture work is still active, it must acknowledge the deferred implementation status and continue the authorized architecture work. It may consult or update preparation documentation only when separately authorized; it must not begin UI implementation.

## 2. Desired outcome

Sam Travels must have a stable UI foundation, comparable in discipline to its application architecture.

The UI must be complete in its declared inputs, outputs and interactions. Its presentation must be independently rearrangeable, replaceable and restylable without changing authoritative application behaviour.

A future visual change should be able to move, resize, restyle, regroup or replace a screen or component without rewriting:

- Business rules or calculations.
- Application services or workflow state machines.
- Data ownership or read-model authority.
- Persistence, schemas, repositories or database transactions.
- Retry, idempotency, recovery or backup behaviour.
- Cross-platform business semantics.
- Unrelated screens or feature implementations.

The goal is not to invent a new UI framework or abstract every visual element. Reuse the architecture already present and add only the boundaries and evidence that are genuinely missing.

## 3. Application scope

The audit and any later authorized gap closure cover all of the following:

### 3.1 Drive / Work
Shift and trip lifecycle, driver/vehicle context, odometer and 04:00 operational-date handling, pickup and ride transitions, fares, tolls, parking, cancellation and cancellation fees, Fuel Entry, GPS feedback, pending operations and recovery.

### 3.2 Timeline
Day/week and date navigation, refresh, event and shift detail, activity projections, status and integrity information, unavailable/pending source data, and all associated interactions.

### 3.3 Performance
Period presets and custom dates, refresh, tabs and drilldowns, revenue/cost outputs, Operating Breakeven, Full-Cost Breakeven, Driver Target, distance/fuel information, source readiness, provenance and incomplete-data states.

### 3.4 Business / Admin
Business Setup, Vehicle, Driver, Compliance, Finance and Maintenance sections, including every form, record action, correction, review, confirmation, status and history surface.

### 3.5 Settings, Backup and recovery
Settings navigation, Dropbox connection, backup and restore, backup history, recovery keys, retention, checkpoint lifecycle, Device Readiness and Settings handoff/return.

### 3.6 Android presentation
Capacitor/WebView presentation, native driver overlay, native forms and actions, service lifecycle, Room/bridge interaction, process recreation and recovery. Emulator, browser and physical-device evidence must be labelled separately.

### 3.7 Shared shell and system UI
Primary navigation, selected states, global status/feedback, dialogs, sheets, banners, empty/loading/error states, responsive shell, keyboard and safe-area behaviour.

## 4. Required inventory and traceability

Reconcile existing inventories and contracts into one authoritative, maintained UI inventory. Do not create a competing form registry or duplicate an existing canonical source.

Every screen, section and interactive control must be traceable to:

- Stable screen/section/control identity.
- Owning feature and owning component.
- Input, output or action classification.
- User-visible label and accessible name.
- Preconditions and enabled/disabled rules.
- Authoritative application action or read-model source.
- Validation and business ownership, where applicable.
- Observable result and feedback.
- Applicable pending, success, failure, retry and recovery states.
- PWA/Android surfaces on which it appears.
- Automated tests and manual acceptance evidence.
- Known dependencies, limitations and deferred acceptance.

The inventory must include more than form fields. It must account for buttons, links, selectors, tabs, date/period controls, swipe actions, dialogs, confirmations, filters, refresh actions, drilldowns, read-only values, calculated outputs, warnings, errors, progress, empty states and unavailable states.

For each screen, explicitly account for:
1. Inputs and editable values.
2. Outputs and read-only values.
3. User actions.
4. Validation and preconditions.
5. State transitions.
6. Feedback and error handling.
7. Interruption and recovery behaviour.
8. Accessibility and touch/keyboard behaviour.

### Existing form baseline

The current repository has a canonical inventory of 19 versioned form definitions in `packages/application/src/form-definition-inventory.ts`. Preserve and reconcile those definitions; do not replace them with a second inventory.

The current definitions include the Admin business, vehicle, driver, compliance, maintenance, loan, platform-fee, expense, challan, driver-target and pre-business-cost forms, plus Work cancellation-fee, trip-financials and Fuel Entry forms.

Re-verify the canonical inventory on the future activation head. Do not assume the count or membership has remained unchanged.

## 5. Presentation independence requirements

A screen or component must receive only the typed presentation data and actions it needs.

Presentation components must not become owners of business logic, application state, persistence or platform integration.

Enforce the appropriate boundaries:

- Domain and application rules remain outside presentation.
- Read models and application services remain authoritative.
- Leaf components do not reach into repositories, databases, Room, Dexie, network clients or native plugins.
- Feature presentation does not depend on another feature's private implementation.
- UI state does not silently become a second source of business truth.
- Business calculations are not duplicated in screen code.
- Styling is scoped so replacing one feature's presentation does not unexpectedly affect another.
- Shell composition and navigation do not own feature-specific business behaviour.

The architecture must support independently replacing or rearranging, where meaningful:

- The application shell and navigation.
- Each production screen.
- Major screen regions and panels.
- Form layouts and field groups.
- Lists, rows and detail presentations.
- Summary/KPI groups.
- Dialogs and confirmations.
- Loading, empty, unavailable and error presentations.

Do not demand a separate abstraction for every trivial element. Choose component boundaries based on independent responsibility, ownership and meaningful replacement.

Use typed props, models and callbacks. Keep leaf components independently renderable with fixtures. Verify that visual replacement does not require changing application services or persistence.

## 6. Forms and interaction contract

Reuse the existing shared form runtime and canonical form definitions.

Each form must preserve its own business meaning, fields, requiredness, validation, date/time semantics, lifecycle and primary completion action.

The UI must make clear the distinction between:
- An unsaved working copy.
- A retained draft.
- A pending submission.
- A saved or submitted record.
- An edited or corrected record.
- A deleted or finalized record.
- A failed operation that can or cannot be retried.

For applicable asynchronous operations, prove:
- Pending feedback is visible.
- Duplicate submission is prevented.
- Controls are disabled or safely guarded while pending.
- Success is reported only after authoritative completion.
- Failure is visible and actionable.
- Entered values and operation identity are preserved where required.
- Retry is safe and does not create duplicate durable effects.
- Interruption, backgrounding, process death and recreation behave according to the owning application contract.

Errors must identify the affected field or operation and explain the next action. Do not silently rewrite user-entered values. Destructive actions require explicit confirmation. Keyboard Done/Next must not accidentally submit or delete.

Synchronous local controls (such as a tab selection or date arithmetic) do not need artificial network-style pending/error states. Record such states as not applicable only when the owning contract justifies that classification.

## 7. Cross-platform consistency

PWA and Android may use different layouts and platform-appropriate controls. They must preserve the same authoritative business meaning and operation semantics.

The audit must distinguish:
- Shared domain/application behaviour.
- Shared form definitions and validation semantics.
- PWA rendering.
- Capacitor/WebView rendering.
- Native overlay rendering.
- Android bridge and Room persistence.
- Emulator acceptance.
- Physical phone/OEM acceptance.

A browser test does not prove Android native behaviour. An emulator test does not prove physical-device/OEM behaviour. A controlled component harness does not prove production persistence. A mocked provider does not prove live provider integration.

Do not claim parity without identifying which layer and behaviour the evidence actually proves.

## 8. Accessibility, responsive and device requirements

Verify the actual rendered UI, not just the shell contract.

Coverage must include, where applicable:
- Accessible names, roles, labels and descriptions.
- Keyboard navigation and visible focus.
- Focus order and restoration after dialogs/sheets.
- Screen-reader announcement of important state changes.
- Touch target size, spacing and swipe alternatives.
- Android keyboard/IME behaviour and field navigation.
- Safe areas, scrolling and dynamic viewport behaviour.
- Text scaling and content expansion.
- Narrow and wide layouts, supported orientations and WebView differences.
- No required field, error, output or primary action hidden behind the keyboard or viewport.
- No accidental destructive or submit action from keyboard navigation.

Record supported device/viewport coverage and the limits of automated checks. Physical phone/OEM testing remains a separate acceptance item where required.

## 9. Evidence standard

Every claim must be classified accurately:

- **Implemented:** Present in the current production code.
- **Automated-tested:** A named test exercises the relevant behaviour.
- **Rendered-tested:** The real production composition is rendered and the visible behaviour is asserted.
- **Platform-tested:** The specified Android/Web/PWA path is exercised.
- **Manually accepted:** A human completed the defined acceptance on the specified device/provider.
- **Deferred:** Explicitly postponed, with owner and conditions.
- **Not proven:** Evidence is insufficient.
- **Missing:** Required implementation or acceptance is absent.
- **Blocked:** A named dependency prevents completion.

Do not treat a contract or documentation statement as proof of implementation. Do not treat a component harness as production-composition proof. Do not treat green CI as proof of every manual or external acceptance.

Preserve historical evidence. Reconcile it against the future activation head and close only genuine gaps. Do not duplicate tests that already provide sufficient current evidence.

## 10. Required audit deliverables when activated

After architecture closeout and explicit authorization, produce:

1. A fresh repository and branch/PR/head baseline.
2. An authoritative screen/section/control/input/output/action inventory.
3. A traceable 19-form (or then-current canonical count) and field crosswalk.
4. A screen-by-screen dependency and presentation-boundary map.
5. A component replacement/rearrangement evidence map.
6. A PWA/Android parity and platform-evidence matrix.
7. An accessibility/responsive/device acceptance matrix.
8. A gap register with severity, owner, dependency, evidence and closure criteria.
9. A sequenced implementation plan using the largest safe coherent slices.
10. A final UI-foundation acceptance report tied to the exact final commit SHA.

The audit must begin read-only. No implementation should begin until the audit findings, scope and proposed closure sequence are reported and explicitly authorized.

## 11. UI-foundation exit criteria

Do not declare the UI foundation complete until all applicable conditions are met:

1. The full application screen and control inventory is reconciled and traceable.
2. Every required input, output, action and state has an owner and defined behaviour.
3. Every canonical form and field maps to its authoritative definition.
4. Major screens and meaningful internal regions can be replaced or rearranged through stable presentation contracts.
5. Presentation dependency boundaries are enforced by tests or equivalent evidence.
6. Business rules, calculations, persistence and recovery remain outside presentation.
7. PWA and Android preserve authoritative behaviour, with platform-specific acceptance clearly distinguished.
8. Applicable pending/success/failure/retry/recovery paths are proven.
9. Accessibility, responsive, touch and keyboard requirements have evidence.
10. Manual and external acceptance is either completed or explicitly deferred with no false pass.
11. The required six CI gates pass on the exact final documentation-inclusive head, where those gates apply to the approved scope.
12. The final gap register and acceptance matrix agree with the actual code and test evidence.
13. The user has reviewed the closeout and explicitly authorized the transition to visual presentation work.

If a gate is skipped, unavailable or deferred, report it as such. Do not call it passed.

## 12. Scope protections

During the future UI-foundation work:

- No visual polishing or layout redesign until foundation exit.
- No unrelated feature work.
- No business-rule, calculation or workflow changes unless a separately approved defect requires them.
- No persistence, schema, repository or ownership changes as a UI shortcut.
- No second form framework.
- No weakening, skipping or deleting tests to obtain green CI.
- No broad rewrites where focused boundary work is sufficient.
- No merging, closing, or changing draft status of protected PRs without explicit authorization.
- Keep the active architecture workstream separate and do not alter its PRs or branch to stage this deferred contract.
- Use large, coherent implementation slices, focused tests during development and full required gates at stable checkpoints/final freeze.
- Report exact commit SHAs and distinguish code evidence from manual/external acceptance.

## 13. Visual polishing entry condition

Visual polishing, layout rearrangement and presentation redesign may begin only after:

- Architecture gaps are closed and accepted.
- This UI-foundation contract has been activated and completed.
- UI-foundation exit criteria are met.
- The user explicitly approves moving into the presentation phase.

Visual work may then change visual hierarchy, spacing, typography, layout, navigation arrangement and component composition while preserving the already-proven presentation contracts and authoritative application behaviour.

**The governing principle: First make the UI structurally complete, independently replaceable and acceptance-proven. Then polish it.**

---

## Initial audit context — historical only

A read-only audit was performed on 14 December 2026. It found substantial existing foundations, including the canonical form registry, shared form runtime, production screen replacement tests, feature presentation boundaries, Timeline/Admin separation and responsive shell tests.

The audit also identified areas requiring fresh verification at activation: inventory reconciliation, fine-grained component replacement evidence, dependency-boundary completeness, cross-platform evidence, accessibility/device acceptance, and reconciliation of the shell navigation contracts.

These are historical observations, not a frozen statement of future repository status. The activating session must inspect the then-current repository and must not assume that any listed gap remains open or has been closed.
