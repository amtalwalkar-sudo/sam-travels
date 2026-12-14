# UI Foundation Preparation and File-Ownership Map

**Status:** Preparation only — UI implementation remains deferred until architecture closeout and explicit owner authorization.  
**Prepared:** 2026-12-14  
**Repository:** `amtalwalkar-sudo/sam-travels`  
**Inspection baseline:** `main` at `5674c45268c9034af26b94adf8fdb660235a86b2`  
**Related deferred contract:** [UI Foundation Readiness and Presentation Independence Contract](UI_FOUNDATION_READINESS_AND_PRESENTATION_INDEPENDENCE_CONTRACT.md)

## 1. Purpose and boundary

This document completes only the preparation tasks authorized while architecture work continues:

1. Preserve the deferred UI-foundation contract.
2. Review the existing UI audit and presentation documentation.
3. Prepare a repository-grounded ownership and dependency map for later use.

It does **not** activate UI implementation. No production source, tests, runtime contracts, CI workflows, application behaviour, or visual design are changed by this preparation. No component refactor, screen replacement, form-runtime change, or visual polishing is authorized here.

The map is a point-in-time navigation and ownership aid, not a new architecture authority. Existing feature, form, lifecycle, persistence, recovery, security, native-platform and product contracts remain authoritative. Re-inspect the live repository and current exact heads when the UI contract is activated; do not assume this snapshot remains current.

## 2. Reviewed documentation and source evidence

The preparation review inspected the following current-main material and selected source/test files:

- `docs/UI_FOUNDATION_READINESS_AND_PRESENTATION_INDEPENDENCE_CONTRACT.md` (on the preparation branch).
- `docs/APPLICATION_WIDE_VISIBLE_CONTROL_INVENTORY_AND_FEEDBACK_MAP.md`.
- `docs/UI_UX_SHELL_FOUNDATION_CONTRACT.md`.
- `docs/UI_UX_REDESIGN_EXECUTION_CONTRACT.md`.
- `docs/FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md`.
- `docs/FEATURE_MODULE_CONTRACT.md`.
- `docs/ARCHITECTURE_ENFORCEMENT.md` and root `ARCHITECTURE.md`.
- `docs/SAM_TRAVELS_SYSTEM_BLUEPRINT.md`, `docs/PERMANENT_APPLICATION_ARCHITECTURE.md`, and `docs/CONTRACT_INDEX.md`.
- `docs/PWA_LIFECYCLE_CONTRACT.md`, `docs/ANDROID_NATIVE_CONTRACT.md`, and `docs/ADMIN_FUNCTIONAL_SPECIFICATION.md`.
- `packages/application/src/form-definition-inventory.ts`, `admin-form-definitions.ts`, `driver-form-definitions.ts`, and `shared-form-runtime.ts`.
- `apps/web/src/ui/ApplicationShell.tsx`, `PrimaryScreenComposition.tsx`, `FeatureScreenHost.tsx`, and `AdminWorkspace.tsx`.
- Public feature entry points for Work, Timeline, Performance and Admin.
- `tests/production-screen-replacement.test.ts`, `scripts/check-architecture.mjs`, and `scripts/assert-visible-controls.mjs`.
- Android `DriverOverlayService.kt` as a distinct native presentation/runtime boundary.

The source inventory and control audit are substantial existing assets. They should be reconciled and extended only where evidence demonstrates a real gap; do not create a second form registry or duplicate the visible-control inventory.

## 3. Existing UI readiness evidence

### 3.1 Existing strengths to preserve

- The application already has explicit shell, composition and feature-screen hosting seams. `ApplicationShell.tsx` declares the primary shell contract; `PrimaryScreenComposition.tsx` composes screen contexts; `FeatureScreenHost.tsx` validates feature presentation context and provides a screen failure boundary.
- The feature presentation boundary is not uniform in every feature, but Work, Timeline and Performance expose public typed presentation contracts or screen contexts. Admin currently has an application-level workspace composition in `apps/web/src/ui/AdminWorkspace.tsx`, while its feature module exposes the Admin presentation context contract.
- `tests/production-screen-replacement.test.ts` provides production-composition replacement evidence. This is stronger than a mock-only design exercise, but it does not by itself prove that every meaningful leaf component, form group, dialog, list or feedback region is independently replaceable.
- The architecture gate already checks important dependency rules: inward layer direction, presentation-to-persistence restrictions, React restrictions on direct Dexie/Capacitor imports, public feature entry-point use, and cross-feature dependency cycles. Extend this enforcement where necessary; do not create a competing architecture checker.
- `scripts/assert-visible-controls.mjs` and the application-wide visible-control inventory provide an existing accessible-name and action-evidence foundation.
- Shared form definitions and runtime mechanics already exist. The UI work must preserve their ownership and lifecycle rather than introduce a second form system.

### 3.2 Canonical form inventory

The existing `ALL_FORM_DEFINITIONS` registry is the single discoverable inventory. The inspected inventory contains these 19 form identities:

1. `admin.business-setup`
2. `admin.vehicle`
3. `admin.driver`
4. `admin.compliance`
5. `admin.maintenance-visit`
6. `admin.maintenance-expense`
7. `admin.maintenance-rate`
8. `admin.loan-details`
9. `admin.loan-payment`
10. `admin.loan-prepayment`
11. `admin.loan-settlement`
12. `admin.platform-fee`
13. `admin.misc-business-expense`
14. `admin.traffic-challan`
15. `admin.performance-driver-target`
16. `admin.pre-business-cost`
17. `work.trip-cancellation-fee`
18. `work.trip-completed-financials`
19. `work.fuel-entry`

The form-definition registry, form runtime, and feature-owned business semantics must remain separate responsibilities. Do not rename IDs, duplicate definitions, or change persisted working-copy semantics as part of future presentation work.

### 3.3 Visible-control audit status reconciliation

The visible-control inventory is detailed and contains a final control-instance crosswalk. Its history includes earlier A15 sections marked partially evidenced, followed by a later final crosswalk/status overlay that explicitly supersedes the earlier evidence rows and records **A15 as passed for the automated visible-control evidence scope**. That final overlay separately keeps physical phone/OEM acceptance, live Dropbox acceptance, and live geocoder/provider acceptance deferred and unpassed.

The document's opening status line still says A15 is partially evidenced. That header conflicts with the later final overlay. Before relying on the audit as a single current status statement, reconcile the header with the final overlay and preserve the distinction between automated visible-control evidence and the separate physical/external acceptance gates. Do not downgrade or upgrade evidence by reading an earlier historical paragraph in isolation.

The audit remains the primary control inventory. Its existing production-composed, controlled-harness, domain/Room and external-acceptance evidence classifications must be retained.

## 4. Repository file-ownership map

This table records the observed responsibility of key paths. It is not blanket authorization to edit them.

| Area / paths | Current responsibility and owner boundary | Future UI-work rule |
|---|---|---|
| `apps/web/src/ui/ApplicationShell.tsx` | Browser/PWA shell contract, route identity and navigation presentation. Current source uses the `Admin` screen key with the visible `Business` label. | Shell presentation may eventually be replaceable, but route identity, navigation semantics and approved product decision must be reconciled first. |
| `apps/web/src/ui/PrimaryScreenComposition.tsx` | Application composition root: connects typed feature contexts, services, registered screens and the shell. | Keep it as wiring/composition. Do not move feature business rules, persistence or calculations into it. Shared edits require explicit coordination. |
| `apps/web/src/ui/FeatureScreenHost.tsx` | Feature presentation host: validates declared context identity/version and provides screen-level failure isolation/retry. | Preserve fail-closed context validation and lifecycle-safe error handling. |
| `apps/web/src/ui/AdminWorkspace.tsx` and `apps/web/src/ui/Admin*` | Current Admin/Business workspace and section presentation composition. | Presentation ownership only. Business rules, authoritative validation and persistence remain with feature/application owners. |
| `packages/features/work/presentation/**` and `packages/features/work/index.ts` | Work-owned presentation contracts and public feature capability exports. | Feature-owned UI may evolve behind public typed contracts; do not import private implementation from other features. |
| `packages/features/timeline/presentation/**` and `packages/features/timeline/index.ts` | Timeline screen, presentation models and public screen/context exports. | Preserve read-only projection semantics and application-owned data loading. |
| `packages/features/performance/presentation/**` and `packages/features/performance/index.ts` | Performance presentation and typed screen context; calculation service/controller adapters are separately owned. | Presentation may format and display authoritative results; it must not recreate calculation rules or source completeness logic. |
| `packages/features/admin/index.ts` and Admin runtime contracts | Public Admin feature identity and presentation context contract. The current visible workspace composition is in the web UI layer. | Reconcile feature ownership and current composition before moving files; do not assume a file move is required. |
| `packages/features/logbook/**` | Trip-history/logbook capability and presentation/data contracts used by composition. | Keep read-model ownership with the feature/application boundary. |
| `packages/presentation/src/**` | Shared presentation contracts, including shell contracts imported by the web shell. | Own reusable presentation contracts only; avoid a catch-all shared UI module. |
| `packages/core/src/**` | Feature registry, presentation contribution/context contracts and runtime validation. | Own extension/registration contracts, not feature screen internals or business behaviour. |
| `packages/application/src/form-definition-inventory.ts`, `admin-form-definitions.ts`, `driver-form-definitions.ts` | Canonical versioned form definitions and the discoverable form registry. | Treat as protected form-contract ownership. No duplicate registry or casual ID/schema edits. |
| `packages/application/src/shared-form-runtime.ts` and related form submission ports | Shared working-copy, lifecycle and submission mechanics. | Architecture/form-contract owner. Presentation work must consume this contract, not fork it. |
| `apps/web/src/ui/**` form renderers and feature adapters | Browser form rendering and interaction adapters (specific renderer files must be re-inventoried at activation). | Presentation-only. Do not add persistence, domain validation, retry policy or duplicate durable state here. |
| `android/app/src/main/java/in/samtravels/app/**`, including `DriverOverlayService.kt` | Native Android overlay, Room/bridge integration and OS-specific lifecycle/presentation. | Separate native presentation surface. Do not force it into React abstractions or alter Room/bridge ownership for visual reuse. |
| `packages/storage-browser/src/**` | Browser-only PWA IndexedDB persistence adapter. | Protected persistence owner; no UI imports or presentation-driven direct access. |
| Android Room database/store files under `android/app/src/main/java/in/samtravels/app/**` | Installed Android authoritative persistence and native repository adapters. | Protected persistence owner; never edit as a presentation shortcut. |
| `scripts/check-architecture.mjs`, `docs/ARCHITECTURE_ENFORCEMENT.md` | Executable dependency-boundary checks and their documented proof limits. | Extend existing enforcement deliberately; do not weaken checks or add a duplicate gate. |
| `tests/production-screen-replacement.test.ts`, browser acceptance tests, Android instrumentation | Existing replacement, rendered workflow, native lifecycle and cross-runtime evidence. | Add focused evidence only after activation; keep production-composed, controlled-harness, unit and physical-device evidence clearly distinguished. |

The table is intentionally a responsibility map, not an exhaustive list of every UI file. The fresh activation audit must enumerate the current source tree and identify leaf components, renderers, shared state owners, callbacks, contexts and test coverage before any source edits.

## 5. Dependency and authority map

The intended direction is:

```text
Browser PWA shell / screen composition
        |
        v
Feature screen host + typed presentation contexts
        |
        v
Feature presentation adapters
        |
        | typed queries / approved actions
        v
Application use cases, services and read models
        |
        v
Feature domain rules, calculations and validation
        |
        | repository / integration ports
        v
Authoritative platform adapters
   |                         |
   v                         v
PWA IndexedDB              Android Room
(browser-only)             (installed app)
                              ^
                              |
Native Android overlay / typed bridge
```

Rules for this graph:

- Presentation may depend on typed presentation/application contracts; it must not import concrete persistence adapters, database tables, native plugins or another feature's private implementation.
- Application services coordinate approved use cases and ports. They do not become a second UI state store.
- Feature domain/application owners retain business meaning, calculations, authoritative validation and state transitions.
- Browser-only PWA uses IndexedDB as its authoritative local business store. Installed Android uses Room as its authoritative local business store. Android WebView must not silently fall back to browser IndexedDB for business data.
- The native overlay remains a distinct Kotlin presentation/runtime surface and uses the authoritative Android application/Room boundary. It must not create a second business state machine or a React dependency.
- UI state is transient and reconstructible. Durable pending, committed, failed, retryable and recovery states must come from their authoritative owners.

## 6. Existing enforcement and evidence map

| Concern | Existing evidence | What it does not automatically prove |
|---|---|---|
| Layer and feature dependency direction | `scripts/check-architecture.mjs`, required architecture CI gate | Every runtime interaction or every component's semantic responsibility. |
| Shell/production screen replacement | `tests/production-screen-replacement.test.ts` | Independent replacement of every leaf component, form field group, dialog, list, KPI or feedback region. |
| Visible control naming and action evidence | `scripts/assert-visible-controls.mjs` and the application-wide visible-control inventory | Physical usability, all device/OEM states, or every possible platform lifecycle. |
| Form definition and shared mechanics | Canonical form inventory and shared form runtime tests | That every visual renderer is independently replaceable or that platform-specific forms have identical presentation. |
| PWA/Android behaviour | Browser acceptance, Android instrumentation, cross-runtime tests and platform contracts | Physical-device/OEM acceptance unless the named manual test was actually performed. |
| Lifecycle and recovery | Application/PWA/Android lifecycle contracts and owner-specific recovery tests | That a screen may invent its own pending/success/failure state or bypass authoritative action gates. |

## 7. Documentation conflicts and activation questions

These are recorded for later reconciliation; this preparation does not decide product policy.

1. **Admin versus Business visible label:** `UI_UX_SHELL_FOUNDATION_CONTRACT.md` Stage 4 names the fourth bottom destination Admin. `UI_UX_REDESIGN_EXECUTION_CONTRACT.md` specifies the visible label Business while retaining the Admin route/screen key. `ADMIN_FUNCTIONAL_SPECIFICATION.md` says Admin, while current `ApplicationShell.tsx` renders Business for the Admin key. The owner-approved visible label must be made unambiguous across the contracts before visual redesign.
2. **A15 status header:** the visible-control inventory's opening status conflicts with its later final crosswalk/status overlay. Reconcile the header against the final overlay; preserve separate A16/A17/A18 physical/external acceptance status.
3. **Historical versus live audit baselines:** older UI audit paragraphs refer to earlier PR heads and evidence. They are historical snapshots, not current CI claims. Activation must use the then-current exact repository/PR head and CI.
4. **Admin presentation location:** current Admin workspace composition is in `apps/web/src/ui`, while the Admin feature has its own public context contract. Determine whether this is an acceptable composition boundary or a real ownership gap from the full current dependency graph; do not move files merely to make directories look uniform.
5. **Native overlay independence:** native Android overlay and PWA screens are distinct surfaces. Shared semantics are required; pixel-identical UI or a shared React implementation is not.

## 8. Architecture-workstream isolation snapshot

At preparation time, the current open architecture review surface PR #148 changes Android overlay/runtime, Timeline application enrichment, persistence/recovery tests and architecture/acceptance documentation. Its inspected changed-file list did not include `apps/web/src/ui/**` or feature presentation directories. PR #149 is a separate execution-policy documentation PR.

This is only a snapshot of the inspected PR file lists. It is not a guarantee that future architecture commits will never touch presentation contracts or shared files. The preparation branch is based on the current `main` snapshot plus the deferred UI contract; it is not stacked on an unfinished architecture branch. If architecture work later changes a shared contract, the UI map must be refreshed after architecture closeout.

No active architecture PR was edited, rebased, retargeted, merged, closed or otherwise changed by this preparation.

## 9. Activation sequence after architecture closeout

1. Verify architecture closeout and required CI gates on the exact final architecture head.
2. Obtain explicit owner authorization to activate UI-foundation work.
3. Re-run the UI audit against the then-current repository and update this map.
4. Reconcile the listed documentation conflicts with the product owner and owning contracts.
5. Produce a precise screen/control/input/output/action/state inventory, form crosswalk, dependency map, component replacement map and platform/accessibility evidence matrix.
6. Establish a separately approved UI-foundation implementation PR and file ownership boundaries.
7. Close only evidence-backed UI-foundation gaps. Keep visual polishing and layout redesign deferred.
8. Verify UI-foundation exit criteria and exact-head CI before requesting visual-polish authorization.

## 10. Preparation completion statement

Completed in this preparation slice:

- Deferred UI readiness contract preserved and clarified to allow preparation-only documentation work.
- Existing UI audit, shell/redesign/form/feature/platform/architecture documentation reviewed.
- Existing canonical form inventory, shell/composition/feature-host source, screen-replacement test, visible-control helper and native overlay boundary inspected.
- Repository-grounded file-ownership and dependency map recorded.
- Existing evidence limitations and documentation conflicts made explicit.

Not performed:

- No production source or test changes.
- No UI component or screen implementation/refactor.
- No form runtime, form definition, business rule, calculation, persistence, recovery or native bridge changes.
- No visual polishing or layout rearrangement.
- No merge, phase closure or architecture acceptance claim.
- No CI run initiated by this preparation activity.
