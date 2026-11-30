# UI/UX and Application Shell Modernisation — Read-only Audit

**Audit baseline:** `main` at `94ef81ba646608918b94c67504eed896a95b1042`  
**Audit date:** 30 November 2026  
**Scope:** Documentation, shell, screen composition, major feature presentation, shared forms, swipe/overlay contracts, styles, and existing automated verification inventory.  
**Changes during audit:** None to application source. The implementation branch was created only after the read-only inspection.

## 1. Repository baseline

- Repository: `amtalwalkar-sudo/sam-travels`.
- Main HEAD: `94ef81ba646608918b94c67504eed896a95b1042`.
- Recursive tree inspected: 887 paths; GitHub reported the tree was not truncated.
- Open pull requests: none returned at audit time.
- Main CI: latest run for the exact audited SHA completed successfully (Sam Travels CI, run 46393342605).
- Branch protection API reported `protected: false`; this is a repository governance observation, not a UI defect.
- Local checkout/test execution was unavailable in this environment because outbound GitHub DNS/network access from the container failed. Remote source inspection and GitHub Actions evidence were used; no claim of local test execution is made.

## 2. Existing architecture and implementation

### Shell and composition
- `apps/web/src/ui/ApplicationShell.tsx` implements the existing four-destination shell: Drive, Timeline, Performance and Admin, plus an expandable Settings control.
- `apps/web/src/ui/PrimaryScreenComposition.tsx` mounts feature-owned screens through `FeatureScreenHost` and typed context contracts.
- `apps/web/src/ui/App.tsx` owns application composition and supplies the shell with screen content and settings.
- `packages/presentation/src/shell-contracts.ts` defines a framework-neutral shell contract.
- Existing tests cover navigation identity, active destination semantics, Settings accessibility, narrow viewport CSS, safe-area styling and focus-visible behaviour.

### Feature screens
- Work: `packages/features/work/presentation/` includes Drive screen composition, workflow panel, state model, swipe action bar and scoped CSS.
- Timeline: `packages/features/timeline/presentation/` includes a feature-owned day/week shell, period navigation, chronological shift/event sections and detail layers.
- Performance: `packages/features/performance/presentation/PerformanceScreen.tsx` and scoped CSS implement period presets, date selection, KPIs, cost/category details, lifetime and other views.
- Admin: `apps/web/src/ui/AdminWorkspaceShell.tsx` provides a six-section expandable Admin workspace; section contributions remain separate.
- Feature-owned screen boundaries should be retained. The programme's visual consistency should be achieved with tokens and shared interaction conventions, not a forced common screen template.

### Forms
- `docs/FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md` is the shared form-mechanics authority.
- Existing rules distinguish automatic in-progress working-copy preservation from explicit Save/Submit business-record creation.
- Each form declares one primary completion action (Save or Submit); edit/delete and lifecycle policies remain feature-owned.
- Existing Admin and Work form CSS/components are distributed across dedicated files. Form action placement and component patterns need a control-by-control audit before deciding which shared primitive can be reused.

### Swipe and native overlay
- `contracts/driver-swipe-presentation-v1.json` is the versioned action/gesture contract.
- It defines left-to-right movement, 95% completion, 24px minimum intent travel, reset conditions, one action per gesture, keyboard completion and accessible announcements.
- The web Work screen uses `SwipeActionBar.tsx`; native Android reads the same versioned JSON through `DriverSwipePresentationContract.kt`.
- Native overlay rendering is owned by `DriverOverlayPresentation.kt`; the overlay contract explicitly keeps native rendering separate while sharing authoritative workflow semantics.
- Existing Android tests cover overlay presentation, recovery, workflow acceptance and swipe presentation contract parity.

## 3. Current presentation observations

1. The global web stylesheet `apps/web/src/ui/styles.css` contains broad legacy application styles and several older presentation patterns. Work, Timeline, Performance and Admin also maintain separate feature-scoped stylesheets.
2. Work uses a light, driver-focused card composition; Timeline uses a dark, feature-specific visual surface; Performance and Admin use lighter dashboard/workspace surfaces. Their task-specific layouts are valid, but typography, spacing, controls, action feedback and status conventions need a coherent common foundation.
3. Admin form controls and action rows use compact, form-specific CSS. Work actions use a separate larger mobile-first treatment. This is a clear candidate for consistent action placement and sizing through the existing shared form architecture.
4. Existing responsive rules are present, including narrow-width adjustments, horizontal table scrolling in Finance, safe-area rules and focus-visible states. Their presence does not prove all screens/forms behave correctly at all viewport sizes.
5. The existing tests include shell accessibility/responsive checks, Admin workspace browser acceptance, driver workflow browser acceptance, form runtime/recovery tests, Performance acceptance, and many native overlay/Room parity tests. These are valuable foundations, but they do not yet constitute proof that every interactive control across every screen has been inventoried and verified.

## 4. Existing verification inventory (not a pass claim)

Relevant web tests/scripts include:
- `tests/presentation-accessibility-responsive.test.tsx`
- `tests/presentation-shell-contracts.test.ts`
- `tests/work-screen-shell.test.tsx`
- `tests/admin-workspace-shell.test.tsx`
- `tests/admin-presentation-boundaries.test.ts`
- `tests/driver-presentation-contract.test.ts`
- `tests/driver-swipe-action.test.ts`
- `tests/shared-form-runtime.test.ts` and recovery/working-copy suites
- `tests/timeline-presentation-components.test.ts`
- `tests/performance-screen-controller.test.ts` and Performance calculation/presentation suites
- Browser acceptance scripts for driver workflow, Admin workspace, Admin forms, Fuel, Compliance, Maintenance corrections, Performance and Backup.

Relevant Android instrumentation includes:
- `DriverOverlayServicePresentationTest`
- `DriverOverlayServiceRecoveryPresentationTest`
- `DriverOverlayWorkflowAcceptanceTest`
- `DriverSwipePresentationContractTest`
- `DriverWorkflowCrossSurfaceEventParityTest`
- `DriverWorkflowParityInterruptionTest`
- `AdminFormsCapacitorAcceptanceTest`
- domain-specific backup, restore, correction and Room parity suites.

The exact coverage, execution status and missing assertions must be mapped in the implementation's functional verification matrix. File existence alone is not evidence of a passing test.

## 5. Documentation reconciliation required

The older `docs/UI_UX_SHELL_FOUNDATION_CONTRACT.md` records a Stage 4 "clean-slate" decision that says the former shell and presentation implementation may be discarded and that shared visual consistency is optional. The newly approved 30 November 2026 programme supersedes that presentation direction: retain and improve the existing shell architecture, establish a coherent shared visual baseline, and keep feature-owned custom compositions.

The supersession is limited to presentation direction. It does not waive feature ownership, form mechanics, application lifecycle, persistence, recovery, native overlay, Room/IndexedDB or security contracts. The four primary destinations and Settings placement remain unchanged.

The Admin and Timeline replacement contracts remain valid for their feature-owned compositions and boundaries. They do not authorise a competing global shell or a second shared form framework.

## 6. Initial implementation priorities

1. Reconcile the UI/UX foundation contract and documentation index with the approved programme addendum.
2. Inspect complete screen and control inventories, including forms nested inside each destination.
3. Establish shared visual tokens and common interaction/status/action primitives using the existing styling and presentation boundaries.
4. Refine shell frame/navigation and apply consistent global layout, safe-area, focus and feedback conventions.
5. Standardise action placement through the existing shared form mechanics without changing form definitions or lifecycle semantics.
6. Refine Work, Timeline, Performance and Admin presentation independently within their feature contracts.
7. Compare PWA and Android overlay swipe behaviour against the shared JSON contract and existing native ownership.
8. Build a control-by-control and end-to-end workflow verification matrix; add missing tests and execute the relevant web/Android CI.

## 7. Audit limitations and next evidence

- This is a source/documentation audit, not a complete runtime walkthrough.
- No local browser session, emulator, physical Android device or OEM-specific environment was available during this audit.
- No local tests were executed because the container could not resolve GitHub for checkout.
- Existing CI success applies only to the audited main SHA and the jobs in that run.
- No individual control is certified as working solely because its source or a related test exists.

The implementation PR must update this audit with exact changed files, verification results, failed/blocked/not-verified items, current PR head SHA and CI run links.
