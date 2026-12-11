# Sam Travels UI/UX Shell Audit — Batch 1

Status: completed source audit; no business, calculation, persistence, or native bridge changes.
Audit baseline: `e990ad7e2b74459dc86ac24ae984e625ca97c8ea` (main).
Scope: Stage 1 only — existing shell, navigation, presentation entry points, responsive rules, and relevant contracts.

## Owner-decision supersession — 2026-12-11

This audit's baseline and its statement that the visible fourth destination is Business are historical observations from `e990ad7e2b74459dc86ac24ae984e625ca97c8ea`. The owner subsequently confirmed that the intended visible destination is **Admin**, consistent with the Stage 4 Shell Foundation Contract. The existing `Admin` route identity remains unchanged. Do not treat the older Business label or the old audit recommendation as current product authority.

## Executive findings

The application already has a replaceable React shell and four primary destinations. The current route identity for the fourth destination is `Admin`, while its user-facing label is `Business`. Keep this compatibility mapping: the user-facing product area is Business, with the Admin hub as its internal management experience.

The current shell already provides:
- Four bottom-navigation controls: Drive, Timeline, Performance, Business.
- A Settings gear with an expandable panel.
- Hash-based route restoration and browser history handling in `App.tsx`.
- Feature screen mounting through typed presentation context contracts.
- Per-feature screen failure isolation and retry.
- A global Android phone-readiness prompt outside the shell.
- A top-level application error boundary and a startup-failure fallback.
- Safe-area and `100dvh` handling, focus-visible styles, and minimum navigation touch targets.

The primary presentation gap is wide-screen use. The shell is currently capped at 560px and keeps the bottom navigation at the bottom at every viewport width. It therefore leaves desktop/tablet space unused and presents a phone frame rather than a responsive application workspace.

## Existing files — modify versus preserve

| File / area | Decision | Reason |
|---|---|---|
| `apps/web/src/ui/ApplicationShell.tsx` | Modify narrowly | Existing shell renderer; retain route identities, four destinations, Settings and feature children; add an optional global status/recovery content slot |
| `apps/web/src/main.tsx` | Modify narrowly | Import the shared shell theme after existing feature styles; bootstrap and service wiring remain untouched |
| `apps/web/src/ui/shell-theme.css` | Add | Single shell-level visual token and responsive layout stylesheet; no feature-screen internals |
| `tests/presentation-accessibility-responsive.test.tsx` | Modify | Verify status slot, four destinations, safe-area, viewport and wide-screen navigation rules |
| `docs/UI_UX_SHELL_AUDIT.md` | Add | Record Stage 1 source inventory and findings |
| `docs/UI_UX_REDESIGN_EXECUTION_CONTRACT.md` | Add | Record frozen product decisions, scope and execution guardrails |
| `apps/web/src/ui/App.tsx` | Leave untouched | Route resolution, browser history, runtime composition and lifecycle wiring are already in place |
| `apps/web/src/ui/PrimaryScreenComposition.tsx` | Leave untouched | Existing feature host composition is outside shell scope |
| `apps/web/src/ui/FeatureScreenHost.tsx` | Leave untouched | Existing feature boundary and failure isolation are preserved |
| `apps/web/src/ui/styles.css` | Leave untouched | Large existing feature stylesheet; new shell overrides are isolated in the imported theme file |
| `apps/web/src/ui/DeviceReadinessPrompt.tsx` | Leave untouched | Android readiness is already a global, runtime-backed affordance outside the shell |
| `apps/web/src/ui/ApplicationErrorBoundary.tsx` and bootstrap fallback | Leave untouched | Preserve existing application/startup failure behaviour |
| `packages/domain/**`, `packages/application/**`, `packages/core/**`, `packages/storage-browser/**` | Protected | No calculation, business rule, repository, persistence or lifecycle changes |
| `contracts/driver-presentation-v1.json` and `contracts/driver-swipe-presentation-v1.json` | Protected | Existing shared driver/overlay presentation contracts remain authoritative |
| `docs/DRIVER_OVERLAY_CONTRACT.md` and Android native overlay sources | Protected | Overlay implementation and bridge parity belong to Stage 5, not Batch 1 |

## Existing navigation and routing

- Shell navigation definition: `primaryShellDefinition` in `ApplicationShell.tsx`.
- Route identity: `Drive`, `Timeline`, `Performance`, `Admin`.
- Fourth destination label: `Business` (preserved).
- Initial destination: `Drive`.
- Route/hash resolution and `hashchange` / `popstate` listeners: `App.tsx`.
- Feature mounting: `PrimaryScreenComposition.tsx` through `FeatureScreenHost.tsx`.
- Settings content: currently the existing Backup panel. No new settings feature is introduced.

## Existing lifecycle and recovery presentation

- Android device readiness: `DeviceReadinessPrompt.tsx`, rendered outside the shell; preserve it.
- Feature-level rendering failure: `ScreenFailureBoundary` in `FeatureScreenHost.tsx`.
- Application-level render failure: `ApplicationErrorBoundary`.
- Bootstrap failure: explicit startup error panel in `main.tsx`.
- The new shell status slot is an optional presentation injection point only. It does not create or infer runtime readiness, offline, recovery, or synchronization state. No new status authority is introduced in Batch 1.

## Responsive implementation decision

- Narrow screens retain bottom navigation with the existing four destinations.
- At 760px and above, the shell becomes a full-height, width-constrained workspace with a left navigation rail and a flexible content column.
- The top header and Settings trigger remain global.
- The layout uses dynamic viewport height and system safe-area insets.
- Feature content remains opaque to the shell and keeps its existing contracts.
- The PWA shell stylesheet does not replace the native overlay's token source. The native overlay continues to use `contracts/driver-presentation-v1.json`; shared interaction semantics remain in the existing overlay contract.

## Stage 1 exit decision

The current shell is suitable for incremental replacement at its existing composition boundary. No route, feature registration, screen internals, application services, business rules, calculations, storage or native bridge needs to change to deliver Batch 1.
