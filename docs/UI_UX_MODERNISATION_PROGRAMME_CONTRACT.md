# UI/UX and Application Shell Modernisation Programme Contract

**Status:** Product-approved on 30 November 2026.  
**Delivery:** One comprehensive implementation PR, kept draft/unmerged until explicit user approval.  
**Baseline:** `main` at `94ef81ba646608918b94c67504eed896a95b1042`.  
**Authority:** This addendum records the latest approved product direction and supersedes only conflicting visual/presentation decisions in older UI documentation. It does not supersede domain, feature, form, lifecycle, persistence, transaction, recovery, security, or platform owner contracts.

## 1. Objective

Modernise the existing Sam Travels application using its existing shell, presentation boundaries and uncoupled feature architecture. Establish a consistent visual and interaction baseline across all existing screens; improve the shell and screen experiences; and verify every interactive control, submission and applicable end-to-end workflow.

This is an evolution of the existing application, not a replacement shell or a competing presentation architecture.

## 2. Architecture and precedence

1. Existing shell and feature uncoupling contracts remain the architectural foundation.
2. The existing four primary destinations remain Drive, Timeline, Performance and Admin; Settings remains outside primary navigation.
3. The shell owns global framing, navigation and shell-level presentation only. Feature screens retain their feature-owned composition and state responsibilities.
4. Presentation consumes authoritative state and invokes approved application actions. It must not own business rules, calculations, persistence, recovery, or duplicate workflow state.
5. Reuse and improve existing shared primitives and contracts before adding components.
6. The browser/PWA and native Android overlay may have different platform renderers. Their applicable action semantics and authoritative workflow behaviour must match.
7. Existing form architecture remains the sole shared form-mechanics authority. No parallel form framework, field-definition authority, persistence or recovery system may be introduced.

## 3. Visual and interaction baseline

Apply a coherent shared language across existing screens, including typography, hierarchy, spacing, alignment, colours and semantic roles, surfaces, borders, cards, section containers, icons, buttons, status indicators, validation, dialogs, feedback and responsive behaviour.

Feature-specific layouts remain appropriate where they serve different tasks. Consistency is delivered through shared tokens, interaction conventions and reusable components, not by forcing every feature into one screen template.

## 4. Shell and screen scope

Improve the existing shell's navigation presentation, header, content frame, scrolling, safe areas, focus, back-navigation coordination, responsive behaviour and global feedback. Preserve its current contracts and destination identity.

Apply the baseline to all existing destinations:
- **Drive:** authoritative state-conscious Work/Shift/Trip presentation and next-valid-action clarity.
- **Timeline:** preserve read-only chronological/day/week semantics and its feature-owned layered composition.
- **Performance:** improve metric hierarchy, provenance/status clarity and period/detail presentation without changing calculations.
- **Admin:** improve the existing six-section workspace and its forms, lists, records, history and feedback without changing capabilities or ownership.

## 5. Work swipe bar and native overlay

The Work screen and native Android overlay must use the existing versioned swipe interaction contract and authoritative driver workflow. Keep the same action meaning, label, valid-state availability, direction, completion threshold, progress/reset behaviour, one-action-per-gesture protection, pending/result semantics and an explicit accessible button alternative. Provide haptic confirmation where supported without making it the only feedback. Platform-specific rendering and touch handling are permitted. Preserve native overlay lifecycle, permission, minimize/restore, Room and bridge ownership.

## 6. Consistent form action placement

Driver forms and Admin forms/entries must place their primary and secondary actions in predictable, consistent screen locations and order. Use the existing shared form architecture and its action/feedback contracts. Long content may scroll independently where appropriate; action controls must remain reachable with keyboard and safe-area handling. Validation, loading and recoverable errors must not cause action placement to jump or hide. Preserve the form's declared single primary completion action (Save or Submit); do not introduce competing Save and Submit actions.

## 7. Practical usability, responsive behaviour and accessibility

Improve duplicate-action protection, local-save/pending/synchronized/failure feedback, loading states, inline validation, recoverable input preservation, destructive confirmations, success/failure feedback, interrupted-form recovery presentation, predictable back navigation, locale-aware date/time/km/currency formatting, keyboard/IME handling, narrow-screen tables, empty/loading/retry states, touch targets and gesture alternatives.

Verify phone, larger phone, tablet and desktop layouts, text scaling, contrast, semantic labels, logical focus, keyboard use, screen-reader announcements where supported, reduced motion and safe areas. Do not claim physical-device acceptance from automated checks alone.

## 8. Business and capability protection

No new product capability, business rule, calculation, field meaning, workflow transition, persistence model, state-management architecture, database, event bus, calculation engine, framework or unrelated Admin restructuring is authorised. Preserve offline-first operation, idempotency, recovery, backup/restore, source provenance, browser–Room parity, feature ownership and all existing financial/operational semantics.

If a defect requires a business-rule or architecture contract change, document it and request approval rather than silently expanding scope.

## 9. Mandatory functional verification — release blocking

Create a screen-by-screen inventory of all interactive controls and map each to its expected action, state preconditions, persistence effect, feedback, failure handling and verification evidence.

Verify every applicable:
- Button and action (including navigation, retry, edit, delete, confirm, toggles, selectors, date pickers, dialogs and gestures).
- Save/Submit path, validation, durable persistence, reload visibility and duplicate-submission behaviour.
- Existing end-to-end workflow, including Work/Shift/Trip, Fuel, Admin entries/corrections, Maintenance, Compliance, Finance, Performance read paths, and backup/restore interactions.
- Failure/recovery path: invalid input, repeated tap, offline operation, interrupted submission, app reload/restart where supported, failed sync, retry and stale/conflicting state.
- Applicable PWA, Android and overlay interaction, including cross-surface reconciliation and browser–Room parity.

A success message is not proof of persistence. A rendered screen is not proof of functionality. Green CI proves only the jobs and tests it ran. Classify each result as **Passed**, **Failed**, **Blocked**, **Not verified**, or **Out of scope**. Do not mark unexecuted checks as passed. Fix in-scope UI/interaction defects; obtain approval for business or architecture changes.

## 10. Delivery stages within one PR

1. Documentation reconciliation and read-only audit.
2. Shared visual/interaction foundation and existing shell refinement.
3. All-screen consistency and form action placement.
4. Work/native-overlay parity refinements.
5. Functional, responsive, accessibility and regression verification.

These are internal stages on one branch and one comprehensive PR. Do not open separate implementation PRs for individual screens. Keep the PR draft and unmerged until the user explicitly authorises merge.

## 11. Delegated design authority

The user delegates screen-level UI/UX design and in-scope implementation decisions to ChatGPT. ChatGPT may decide layouts, typography, spacing, colours, hierarchy, component presentation, form action placement, responsive behaviour, status/feedback presentation and in-scope interaction refinements without repeatedly seeking approval for minor choices.

Explicit user approval is still required for business-rule changes, new/removal of capabilities, architectural contract changes, new persistence/state systems, scope expansion, removal of existing capabilities and PR merge.

## 12. Definition of done

All existing screens have a coherent and usable presentation; the existing shell and uncoupling architecture remain intact; driver/Admin form action placement is predictable; Work and overlay swipe behaviour follows the same contract; all controls and workflows are inventoried and verified or truthfully classified; recovery/offline and cross-platform behaviour is preserved; accessibility/responsive evidence is recorded; regressions are resolved; required CI is green; limitations are explicit; and one comprehensive PR is ready for review.
