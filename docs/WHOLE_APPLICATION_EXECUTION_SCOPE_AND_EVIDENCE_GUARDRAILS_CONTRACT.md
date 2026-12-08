# Whole-Application Execution, Scope and Evidence Guardrails Contract

**Document ID:** ST-WHOLE-APPLICATION-EXECUTION-GUARDRAILS  
**Status:** Owner-directed working contract for repository changes on the active implementation branch  
**Applies to:** The complete Sam Travels application and every audit, documentation, test, implementation, refactor, migration, release-readiness or acceptance activity undertaken toward the approved end goal  
**Initial working branch:** `fix/driver-workflow-independent-gps` (PR #126; draft and unmerged)  
**Authority:** This contract governs execution discipline only. It does not create, replace, reinterpret or weaken product requirements, technical owner contracts, acceptance matrices or previously approved scope decisions.

## 1. Purpose and end goal

The objective is to deliver the already-approved Sam Travels product as one complete, dependable and maintainable system:

- the complete driver and business workflows work from initial app launch and setup through daily operation, financial capture, recovery, reporting and downstream calculations;
- every source capability and downstream consumer has one clear owner and a correct, traceable data path;
- architecture is sound and independently verifiable at layer, application, feature, component and presentation boundaries;
- Android, browser/PWA, native overlay and shared application services behave consistently wherever the contracts require parity;
- the application lifecycle, persistence, recovery, platform bridges, forms, navigation, replaceable shell, UI/UX and accessibility meet their existing contracts;
- documentation, implementation, tests and acceptance evidence remain aligned.

This is a whole-product outcome. It must not be reduced to the current PR's immediate GPS/driver-workflow slice, a single phase, a green CI run, or a checklist of screens.

## 2. Authority and scope precedence

This document is an execution guardrail, not a new product or architecture authority.

Before every implementation or material test change, identify and follow the current authority map in `docs/CONTRACT_INDEX.md` and the inventory/roles in `docs/DOCUMENTATION_CATALOG.md`.

Apply the repository's established precedence:

1. Approved product specifications own product behaviour and business decisions within their scope.
2. Normative technical owner contracts govern architecture, data, calculations, persistence, transactions, recovery, security, platform, forms, shell and acceptance within their assigned responsibilities.
3. Machine-readable contracts are authoritative for the fields and rules they define.
4. Shared foundation and integration contracts establish cross-cutting requirements without taking ownership away from source capabilities.
5. Acceptance matrices define required proof and closure conditions; execution plans govern only the workstream for which they were approved.
6. Audits, gap registers and progress reports are evidence snapshots at their stated commit/baseline. They do not silently change normative policy or establish current status without reinspection.
7. Historical, proposed, superseded or unratified documents must not be treated as current approval.

When documents appear inconsistent, stop the affected work, identify the exact passages and their authority, record the conflict, and resolve it through the owning contract/owner decision. Do not choose the easiest interpretation, silently reconcile conflicting rules in code, or use this execution contract to override them.

No requirement may be invented from general engineering preference, assistant inference, convention, convenience or an imagined future product. A newly discovered technical issue may be fixed only when it is necessary to satisfy an existing approved requirement or prevent a demonstrated in-scope regression. Otherwise it is a proposal requiring owner approval before implementation.

## 3. Mandatory read-before-change protocol

This protocol also applies before giving the owner a material recommendation, proposed implementation plan, scope estimate, architecture suggestion, sequencing proposal or claim that work should begin. Advice must be grounded in the current repository contracts, decisions, implementation state and authorized phase. Do not present an inferred preference or generic engineering practice as an existing requirement. Clearly distinguish:
- an existing approved requirement;
- a verified repository finding;
- a proposed option that requires owner approval;
- an unresolved question or conflict.

A recommendation must identify its source requirement, current evidence, scope impact, dependencies and whether owner approval is required. If the relevant authority has not been read or current state has not been checked, do not make a definitive repository-specific recommendation.


This protocol is compulsory before **every** code, test, configuration, schema, migration, workflow, acceptance-matrix or normative-document change. A previous reading, remembered conversation, summary, or earlier commit does not satisfy it.

### 3.1 Establish the actual working baseline

- Read the active PR, branch, base branch and exact current head SHA from the repository.
- Inspect the current diff and working-tree/change context available through the repository tools.
- Confirm the target file and its current contents at that exact branch/head.
- Confirm PR state and all explicit branch/merge restrictions.
- Never assume a previously reported SHA is still current.

### 3.2 Read the governing documents for the affected responsibility

At minimum, reread:
- this contract;
- `docs/CONTRACT_INDEX.md` and the relevant portions of `docs/DOCUMENTATION_CATALOG.md`;
- the applicable product/feature owner contract(s);
- applicable architecture, data, calculation, persistence, transaction, recovery, lifecycle, runtime, platform, security and integration contracts;
- applicable UI/UX, shell, navigation, form, overlay and accessibility contracts;
- the applicable acceptance matrix, execution guardrails and current gap/evidence register;
- relevant prior decisions/addenda and machine-readable contracts.

For a cross-cutting change, read every affected owner contract, not merely the nearest document. For a whole-application audit, enumerate and reconcile the full current document inventory, including referenced contracts and machine-readable specifications. Follow links and references until the applicable authority set is understood. Do not claim a complete document audit from a partial sample.

### 3.3 Record the pre-change decision

Before editing, write down in the working gap/change record:
- the approved requirement and exact source section(s);
- why the current behaviour/evidence is insufficient;
- the existing production owner and code path;
- the smallest in-scope correction;
- affected workflows, platforms, components, schemas and downstream consumers;
- required positive, negative, boundary, concurrency, interruption/recovery and parity tests as applicable;
- dependencies, risks and explicit exclusions/deferrals.

If these cannot be identified, do not start implementation. Continue the read-only investigation or ask for an owner decision.

## 4. Exhaustive requirement reconciliation — no omissions

The 19-point end-to-end checklist supplied by the owner is a mandatory baseline and must remain fully represented. Its items must not be deleted, collapsed so their distinct meaning is lost, or marked complete by implication.

The reconciliation must also include every applicable requirement found in the repository's current normative documents and approved decisions, including (without limiting the source audit):

- business ownership, identity, Driver/Vehicle setup, assignment and immutable operational attribution;
- all approved vehicle, business-settings, Admin and source-record workflows;
- complete driver operation from app launch/readiness through shift, trip, cancellation, fare, toll, parking, odometer, fuel and shift end;
- operational dates, time zones, 04:00 boundaries, event ordering, corrections and historical attribution;
- GPS capture, event identity, evidence validity, permissions, retry, offline capture and independent reverse-geocoding enrichment;
- all relevant forms, field rules, working copies, Save/Submit/Edit/Delete semantics, validation, failure recovery and lifecycle persistence;
- native overlay, WebView, navigation, shell, screen replacement, gestures, swipe interactions, focus, safe areas and every user-visible control;
- application startup/resume/shutdown, runtime capability detection, native bridge versioning, permissions and platform limitations;
- source-owned calculations and the complete source → application coordination → calculation → presentation/reporting data flow, with provenance, completeness and snapshot consistency;
- Finance, Compliance, Fuel, Business Expenses, Maintenance, Work/Shift, Trip Financial, Business Start Date allocation, Operating Breakeven, Full-Cost Breakeven and Performance/Driver Target requirements where defined by their owner contracts;
- authoritative persistence, schema/version compatibility, migrations, transactions, idempotency, concurrency, outbox/inbox, recovery, backup/restore and rollback;
- browser/Android parity and the distinctions between automated, emulator, physical-device and live external-provider acceptance;
- security, privacy, diagnostics, accessibility, localisation, performance, compatibility, release and documentation governance;
- layer, application composition, feature, extension, component and presentation independence.

This list is a coverage reminder, not permission to add or redefine product behaviour. The authoritative document audit determines the exact applicable requirements. If any additional requirement is found in an owner contract, it must be added to the traceability register with its source. If a proposed item has no approved source, label it **proposal / owner decision required** and do not implement it.

### 4.1 Atomic traceability

Every distinct requirement must have a stable ID and a traceable record containing:

1. exact requirement text/meaning;
2. authoritative source document and section (and version where applicable);
3. owning capability/component and accountable production boundary;
4. end-to-end workflow stage and upstream/downstream dependencies;
5. applicable runtime/surface (Android, Room, WebView/overlay, browser/PWA, IndexedDB, shared service, shell);
6. actual production source path(s) and public contract;
7. verification method and named test(s), including failure/boundary cases where required;
8. evidence reference tied to an exact commit and execution environment;
9. status, open defect, blocker or explicit deferral and its authority.

Split compound statements into separately verifiable requirements. Do not allow a broad heading such as "GPS works", "forms work", "backup works" or "architecture is clean" to conceal unverified subrequirements.

### 4.2 Two-way reconciliation

Perform both directions:
- **Contract → register:** every applicable requirement in every governing document is represented.
- **Register → contract:** every normative register entry has an approved source or explicit owner decision.

Then reconcile:
- **Register → production code:** identify the actual implementation owner/path.
- **Production code → tests:** identify tests that exercise that production path and its observable outcome.
- **Tests → evidence:** record the exact head, command/workflow, environment and result.

A document mention, class name, UI element, test name, isolated unit pass or CI badge is not sufficient proof by itself.

## 5. Three mandatory coverage levels

All acceptance work must cover all three levels; success at one level cannot substitute for another.

### A. Whole-product and end-to-end workflow
Trace complete user and business journeys, including normal, rejected, interrupted, offline, duplicate, stale, recovery and boundary paths, through durable source facts and every required downstream consumer.

### B. Feature and component independence
For every relevant feature/component/form/screen/overlay, verify ownership, public API, state lifecycle, validation, persistence access, error semantics, recovery, dependency direction, replaceability and test isolation. Inspect actual source/dependency paths; do not infer independence from folder names or architecture CI alone.

### C. Application, architecture, platform and presentation foundation
Verify layer boundaries, composition roots, feature registration/extension lifecycle, runtime capability contracts, persistence adapters, native bridges, startup/resume/shutdown, shell/navigation/screen replacement, global overlays, forms, UI/UX, accessibility, security, performance and release compatibility.

## 6. Fixed execution guardrails

1. **Scope anchor:** every change must close a named, source-backed open requirement or a demonstrated regression against one.
2. **One owner:** repair the existing responsible capability or coordinator. Do not introduce duplicate business ownership, duplicate source of truth, parallel persistence, ledgers, event buses, registries, recovery systems, formula engines or form frameworks.
3. **Smallest sufficient change:** make the narrowest correction that fully satisfies the approved requirement and its regression proof. Do not use a valid defect as a pretext for broad cleanup.
4. **No opportunistic refactor:** no mass file moves, wholesale bootstrap/persistence rewrite, unrelated Admin restructuring, visual redesign, new expense category, predictive feature, multi-driver/fleet capability or speculative abstraction unless explicitly approved.
5. **Preserve product rules:** do not change formulas, inclusions/exclusions, statuses, labels, transitions, accounting semantics, timestamps, tolerances or user-visible behaviour without the relevant owner authority.
6. **Preserve source truth:** do not reconstruct another capability's canonical output from raw records or duplicate its calculation.
7. **Preserve durable semantics:** do not weaken atomicity, idempotency, revision fencing, recovery, audit history, source preservation or fail-closed compatibility.
8. **No test weakening:** do not delete, skip, quarantine, dilute or relax meaningful assertions; lower coverage; widen suppressions; reduce architecture limits; or alter valid fixtures to make CI green. Correct a fixture only with evidence that it violates documented preconditions.
9. **Root-cause before correction:** recover the actual failure, reproduce it, inspect the production owner and test/environment assumptions, identify the causal defect, then implement the smallest fix. Do not make speculative changes or cycle through arbitrary CI reruns.
10. **No false parity:** separate Android and browser results do not prove parity. Verify shared business outcomes, revision/identity and interchange semantics where the contracts require it.
11. **No false recovery claim:** test interrupted writes, restart/reopen/replay and preserved source data at the actual authoritative boundary. UI state or an in-memory assertion is not durable recovery proof.
12. **No false architecture claim:** inspect concrete dependency edges and component boundaries. A green architecture gate proves only the rules and paths it checks.
13. **No false UI claim:** inventory all relevant visible controls and verify their real actions, disabled/pending/success/failure states, focus/keyboard/assistive use and lifecycle behaviour.
14. **No false CI claim:** only required jobs completed successfully on the same exact final SHA count as a passing gate set. Skipped, cancelled, stale-head or unrelated workflow results are not passes.
15. **No silent deletion:** never remove a requirement, test, source record, migration path, historical decision or open gap to make a matrix appear complete.
16. **No phase skipping:** follow the currently authorized phase/batch order and its exit criteria. Do not begin downstream work while required blockers or predecessor gates remain open.
17. **No completion by documentation:** documentation must match reality; writing a requirement or test does not implement it.
18. **No completion by code presence:** implementation without the required production-path acceptance evidence remains open.

## 7. Change-control and stop protocol

Stop before implementation if:
- the requirement has no authoritative source;
- two applicable contracts conflict or the owner decision is ambiguous;
- the change would expand product scope or alter an approved user-facing rule;
- the existing owner/boundary is unclear and a new owner/framework appears necessary;
- a proposed shortcut weakens a contract, test, migration, compatibility or recovery guarantee;
- required evidence cannot be produced or a prerequisite is not met;
- the requested work conflicts with an explicit phase, branch, PR or deferral restriction.

When stopping, record the observed issue, source/evidence, affected requirement and owner, why it cannot be safely resolved in scope, smallest proposed resolution and exact owner decision required. Continue unrelated already-authorized work only if it does not depend on the unresolved decision.

No scope expansion is authorized by discovering a defect. Raise it for approval first. Do not quietly proceed and seek forgiveness afterward.

## 8. Implementation and verification sequence

Use this dependency-aware sequence unless the current owner-authorized phase plan explicitly establishes a different order:

1. Read-only baseline: establish exact branch/head, contract hierarchy, full document inventory, current source paths, existing tests, gaps and restrictions.
2. Requirement reconciliation: preserve the 19-point checklist; extract all additional applicable contractual requirements; create atomic two-way traceability and identify conflicts.
3. Workflow blockers: finish the currently prioritized driver workflow blockers and Android workflow verification before moving to parity or architecture closeout, as directed by the owner.
4. Cross-runtime end-to-end parity: prove equivalent outcomes and recovery where required.
5. Feature/component/layer architecture conformance: close documented gaps with focused changes.
6. Shared foundation and presentation: lifecycle, capabilities, forms, shell/navigation, overlay, UI/UX and accessibility acceptance.
7. Source-to-consumer calculations and data integrity: verify provenance, completeness, corrections, snapshots, reporting, migrations and populated backup/restore.
8. Whole-application regression and final acceptance: run all required tests and CI gates on the frozen exact final head; produce the evidence report.

This is not permission to skip any requirement assigned to a stage. The master register remains complete from the first audit; sequencing only controls implementation order.

## 9. Status and evidence vocabulary

Use only precise, non-interchangeable states:

- **Not audited:** source/code/evidence has not yet been inspected.
- **Not implemented:** required production behaviour is absent.
- **Partially implemented:** some, but not all, required behaviour exists.
- **Implemented, verification open:** code exists; required acceptance evidence is incomplete.
- **Blocked:** a specific dependency or reproducible failure prevents verification.
- **Verified (automated):** required automated production-path evidence passes on the recorded commit/environment.
- **Verified (manual):** required manual acceptance has been performed and recorded with device/provider/build details.
- **Deferred by explicit decision:** acceptance is intentionally postponed by a recorded owner decision; it remains visible and is not complete.
- **Not applicable:** supported by a specific contract/scope reason, not convenience.

A requirement is closed only when its stated production behaviour, verification and evidence are all satisfied. For a multi-surface or multi-case requirement, every applicable case must pass. A partial result stays partial.

Maintain reconcilable totals for all requirements: total identified, verified, open, blocked, deferred and not applicable. IDs must remain stable through edits. Every new contract-derived requirement increments the register; no entry may disappear without a documented source-backed reason and history.

## 10. Explicit project restrictions and deferrals

The following restrictions remain binding unless the owner changes them explicitly:

- Work on the authorized PR #126 branch only for this workstream; keep PR #126 draft and unmerged.
- Do not change `main`.
- Keep PRs #116 and #117 untouched, draft and unmerged. Preserve any other existing PR restriction recorded in the current repository/owner instructions (including #118 where its existing workstream restriction applies).
- Do not merge, close, retarget or mark a PR ready for review without explicit owner authorization.
- Fuel historical backfill remains deferred.
- Physical phone/OEM acceptance remains a distinct final-stage manual gate; emulator/CI evidence cannot satisfy it.
- Live Dropbox account/OAuth operations and owner-run real restore remain distinct external/manual acceptance gates where deferred by the governing contract.
- Live production geocoder verification remains distinct from deterministic/mock geocoder tests where the workflow/contract separates them.
- Deferrals do not remove the requirement from the master register. Record the exact deferred acceptance, reason, owner authority and condition for reopening.

The current PR's immediate GPS/driver-workflow purpose does not authorize unrelated whole-product implementation. Whole-product requirements must be inventoried now, while implementation remains limited to the currently authorized phase and acceptance gaps.

## 11. Documentation and evidence maintenance


- Update the canonical acceptance matrix/gap register as evidence is gained; do not create competing matrices or duplicate authorities.
- Link each matrix row to its normative owner contract and exact production/test evidence.
- Update the Contract Index and Documentation Catalog whenever a normative document is added, moved, superseded or changes authority.
- Preserve historical audit baselines and prior CI results. Add a new dated/exact-head section rather than rewriting old results as current.
- Keep implementation status, automated CI, emulator, physical-device, live-provider and owner acceptance separate.
- Record every material implementation change with requirement IDs, source owner, tests run, exact commit and remaining limitations.
- Run documentation link/catalog checks required by the repository.
- If a requirement or decision changes, update its owning contract through the repository's authority process before changing implementation.

- Update the canonical acceptance register **as part of the same work sequence in which evidence is produced**. A requirement may move to Verified/Closed only after all acceptance conditions for that requirement pass; record the exact commit, tests, environment, evidence links and reviewer/owner acceptance where required.
- When a gap is closed, update its register row, implementation-gap entry, linked evidence and all affected summary counts immediately. Do not wait until the end of a phase, and do not leave a stale "open" entry after closure or a "closed" entry after a regression.
- When a test fails or a regression reopens a previously closed requirement, restore its open/blocked status and preserve the prior closure evidence as history. Never overwrite the historical record.
- At the start of the whole-application audit, identify the repository's existing canonical acceptance matrix/register and its authority. If none covers this whole-product scope, propose one canonical extension or one new register for owner approval; do not create parallel competing matrices.
- Keep a durable work ledger linked from the canonical register: current authorized batch, requirement IDs in scope, completed IDs, open IDs, blockers, deferred gates, last verified SHA, current CI state and the next dependency-safe action. Update it at each meaningful checkpoint and before handing work back.

## 12. Final acceptance and completion gate

Do not declare the whole application, a phase, a batch or a requirement complete until all applicable conditions are met:

1. Full document/contract reconciliation is complete for the declared scope and baseline.
2. Every applicable requirement has a stable traceability entry; the two-way reconciliation has no unexplained omissions.
3. Every closed requirement maps to its production owner and actual source path.
4. Required normal, negative, boundary, concurrency, offline, interruption, recovery and correction paths are tested as applicable.
5. Required browser/Android/platform parity is evidenced, not assumed.
6. Architecture and UI/UX/component independence are inspected at all required levels.
7. Data-flow, calculation, provenance, persistence, migration, backup/restore and rollback obligations are verified as applicable.
8. All required automated tests and architecture checks pass.
9. All six required CI gates pass on the exact same final head SHA when the repository's required workflow defines those six gates: Architecture, Web/PWA, Android, Cross-platform encrypted backup/restore, Production geocoder verification and Integrated regression. If the workflow changes, use its current authoritative required-gate definition and document the change; never silently omit a gate.
10. Every manual/external limitation is explicitly listed and not represented as passed.
11. The PR/branch restrictions remain satisfied.
12. A final evidence report records exact SHA, workflow/run URLs, individual job conclusions, test/environment details, closed/open/deferred counts and remaining risks.

A green CI run is necessary where required, but never sufficient by itself to claim whole-product completion.

## 13. Binding operating commitment


For every subsequent repository task in this workstream, the assistant must:

- read this contract and all affected owner contracts/guardrails **before making any change**;
- inspect the actual current branch/head and repository state rather than rely on memory;
- stay strictly within the approved requirement and authorized phase;
- preserve every existing requirement and deferral in the traceability register;
- diagnose root causes before changing production code or tests;
- make focused changes with regression evidence;
- update the canonical documentation and acceptance evidence;
- stop and request an owner decision whenever scope or authority is unclear;
- report truthfully what is implemented, tested, verified, blocked and deferred.

If any guardrail cannot be met, work stops at that boundary. Speed, convenience, a green CI badge or a desire to finish the phase does not override this contract.

The commitment covers recommendations as well as repository mutations. Before suggesting that the owner proceed, change direction, expand a batch, refactor, defer, or accept a result, the assistant must perform the applicable read-before-advice checks in Section 3 and state the evidence and authority. No recommendation may quietly redefine scope.


## 14. Continuous execution, progress control and handoff

The assistant is responsible for maintaining the execution ledger and keeping work on the approved dependency path; the owner must not be expected to repeatedly ask what remains or detect drift.

For each authorized batch, maintain this operating loop:
1. Re-read the current branch/head, this contract, the active phase plan, canonical register and affected owner contracts.
2. Select the next open requirement only when its dependencies and phase authorization are satisfied.
3. State internally and record the requirement ID, exact scope boundary, production owner, planned smallest change and required proof before editing.
4. Implement only that bounded change; inspect the resulting diff for unrelated modifications.
5. Run the targeted tests first, diagnose failures at their root cause, then run the required broader checks for the affected surface.
6. Update the canonical register, gap record and work ledger with exact evidence and current SHA.
7. Reconcile remaining dependencies and automatically continue to the next already-authorized requirement when safe. Do not stop after each trivial item to ask the owner to re-authorize work that is already within the approved batch.
8. Stop and ask only when a genuine owner decision, scope conflict, missing authority, external access, destructive action or blocked dependency requires it.

At every handoff or interruption, leave a concise, durable checkpoint containing:
- exact branch and head SHA;
- governing contract/phase and authorized scope;
- requirement IDs completed in the current batch and their evidence;
- requirement IDs still open, blocked or deferred, with reasons;
- tests/CI run and their exact results;
- changed files/commits and any uncommitted state that can be established;
- the single next dependency-safe action.

On resumption, read that checkpoint and verify it against the live repository before continuing. A checkpoint or prior conversation is a navigation aid, not a substitute for rereading current authority and repository state.

Do not claim background execution, continuous monitoring or autonomous progress between messages when no such execution is actually running. Work proceeds through available repository operations and execution sessions. Within an authorized session, however, do not create unnecessary pauses, ask the owner to track routine progress, or make the owner repeat known instructions. Report material milestones, blockers and scope decisions clearly and truthfully.

A batch is not considered orderly or complete merely because its code change is committed. Its register updates, regression evidence, documentation links, remaining dependencies and handoff checkpoint are part of the batch.
