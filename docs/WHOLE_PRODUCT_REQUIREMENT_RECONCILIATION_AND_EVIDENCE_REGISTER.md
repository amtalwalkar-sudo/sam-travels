# Whole-Product Requirement Reconciliation and Evidence Register

**Document ID:** ST-WHOLE-PRODUCT-RECONCILIATION-REGISTER  
**Status:** Canonical whole-product register — initial baseline recorded; atomic reconciliation is IN PROGRESS and no requirement is closed by this document alone.  
**Owner direction:** Owner-directed documentation and audit control. This register does not authorize product implementation or change any product rule.  
**Baseline branch:** `fix/driver-workflow-independent-gps`  
**Baseline commit inspected:** `c6dc57e3ad2464f04438ab2620c3c1a207847b53`  
**PR:** #126, draft and unmerged; base `main`.  
**Last baseline inspection:** 2026-12-09.

> This is the single whole-product traceability and evidence register. Existing phase, feature, architecture, calculation, platform and historical matrices remain source-specific evidence records. They are linked and reconciled here; they are not competing whole-product registers and are not deleted or rewritten.

## 1. Purpose and authority

This register exists to prevent omissions across the complete Sam Travels product. It joins the owner's 19-point end-to-end checklist with every applicable approved requirement in the repository's normative product, calculation, architecture, persistence, platform, UI/UX, security, integration and machine-readable contracts.

The register is subordinate to the normative owner contracts. It does not create product semantics, amend calculations, supersede an owner contract, or convert a proposal or historical plan into approval. If this register and an owner contract disagree, the owner contract controls and the discrepancy must be recorded and resolved through the established authority process.

Execution discipline is governed by [Whole-Application Execution, Scope and Evidence Guardrails Contract](WHOLE_APPLICATION_EXECUTION_SCOPE_AND_EVIDENCE_GUARDRAILS_CONTRACT.md). The [Contract Index](CONTRACT_INDEX.md) defines the authority map; the [Documentation Catalog](DOCUMENTATION_CATALOG.md) is the repository document-role inventory.

## 2. Baseline facts and audit limits

At the inspected baseline:

- At the historical baseline commit c6dc57e3ad2464f04438ab2620c3c1a207847b53, the recursive Git tree contained **1,028 entries**, was **not truncated**, and included **122 Markdown/JSON/YAML files under docs/ and contracts/**. This is a historical baseline count, not the current count.
- The six versioned machine-readable contracts are:
  - `contracts/operational-truth-v1.json`
  - `contracts/driver-presentation-v1.json`
  - `contracts/driver-swipe-presentation-v1.json`
  - `contracts/trip-financial-facts-v1.json`
  - `contracts/trip-financial-source-link-v1.json`
  - `contracts/work-distance-rules-v1.json`
- The separate `docs/PHASE_4B_PERSISTENCE_OWNERSHIP_INVENTORY.json` is a machine-readable persistence inventory, not a seventh product interaction/state contract.
- PR #126 was confirmed open, draft, unmerged, based on `main`, with head SHA `c6dc57e3ad2464f04438ab2620c3c1a207847b53`.
- At this historical baseline, PRs #116 and #117 were recorded as protected, untouched, draft and unmerged. Their current state is reconciled in Section 12.3; the earlier restriction is preserved as history and is not retroactively treated as merge authorization.
- No application code, tests, schemas, migrations, workflow configuration or PR state is changed by this audit record.

**Important limitation:** the repository-wide file inventory and major contract families have been identified, but the contract-by-contract, section-by-section atomic extraction, two-way register reconciliation, source/test mapping and evidence classification are not yet complete. Therefore this document deliberately does **not** publish final atomic requirement totals, claim that all 19 points are fully reconciled, or mark any new requirement Verified. Counts must be calculated only after every applicable obligation is atomized and deduplicated.

### 2.1 Current inventory reconciliation — 2026-12-09

The live recursive tree at PR #126 documentation checkpoint bf0a7965722c27e27dc578f2a0cf41eb36ea55ee contains **1,029 entries** and is not truncated. Current scoped inventory:

- docs/: **117 files** — **116 Markdown** and **1 JSON** persistence ownership inventory.
- contracts/: **6 JSON machine-readable product contracts**.
- Total in docs/ plus contracts/: **123 Markdown/JSON/YAML files**.
- The difference from the 122-file historical baseline is exactly this canonical register, docs/WHOLE_PRODUCT_REQUIREMENT_RECONCILIATION_AND_EVIDENCE_REGISTER.md, added after the old baseline; no other scoped document was added or removed.
- DOCUMENTATION_CATALOG.md now links **116/116** tracked Markdown files under docs/, with no missing or duplicate primary catalog entries. The Phase 4B persistence inventory JSON and all six contracts/*.json files are listed separately as machine-readable references.
- Catalog coverage is an inventory/navigation check. It does **not** mean every normative section has been atomized or every requirement has implementation/test evidence.

The current inventory count is exact. Atomic requirement totals remain unpublished until the requirement extraction and deduplication process in Sections 4 and 11 is complete.

## 3. Mandatory owner checklist — all 19 points retained

Each point remains independently visible. A point may expand into many atomic requirements; it may not be marked complete merely because a related screen or broad journey works.

| Owner ID | Required coverage | Primary owner-contract families to reconcile | Required proof dimensions |
|---|---|---|---|
| WP-01 | App launch, readiness, identity and Driver/Vehicle setup | Application Lifecycle; Android Device Readiness; Single-Car/Single-Driver Ownership; Admin Capability/Functional Specification; Feature Module | First launch, returning launch, missing/invalid setup, readiness gates, ownership/attribution, assignment and recovery on each applicable runtime |
| WP-02 | Shift start, odometer confirmation and shift recovery | Driver Workflow; Work/Shift Odometer and Daily Distance; Form Architecture; Transaction and Recovery; Operational Truth | Validation, durable working copy, confirmed odometer, atomic transition, interruption/reopen/retry, duplicate/stale commands |
| WP-03 | Trip creation and pickup approach | Driver Workflow; Location and State Timing; Work/Driver/Trip Snapshot Integration; Operational Truth | Manual trip creation, immutable identity snapshot, pickup approach/presentation, no implicit GPS-created trip or invented arrival event |
| WP-04 | Start Ride, active ride and End Ride | Driver Workflow; Operational Truth and `operational-truth-v1.json`; Location and State Timing; Driver Overlay; Trip Financial Continuation | Valid transition order, event identity, GPS evidence independence, active-ride recovery, terminal transition and consumer updates |
| WP-05 | Cancellation, cancellation fee and continuation | Driver Workflow; Trip Financial Continuation and Recovery; Trip Financial Facts and Source Link machine contracts | Cancellation semantics, fee obligation, zero-fee validity, pending-fee blocking, retry/idempotency, continuation rules |
| WP-06 | Fare, Toll, Parking, payer validation and financial recovery | Driver Workflow; Trip Financial Continuation; machine-readable Trip Financial Facts/Source Link; Form Architecture | Per-component amounts/payer validation, zero Fare validity, durable submit/recovery, financial readback and source linkage |
| WP-07 | Manual shift end and distinct pending-Fare rule | Driver Workflow; Trip Financial Continuation; Work/Shift Odometer | Manual end path, pending Fare permits Offline where approved, required odometer, no conflation with cancellation-fee blocking |
| WP-08 | Automatic 04:00 rotation and deferred confirmation | Driver Workflow; Work/Shift Odometer; Location and State Timing; `work-distance-rules-v1.json` | Asia/Kolkata operational date, active-trip/financial prerequisite handling, deferred confirmation, idempotent rotation, unallocated distance |
| WP-09 | GPS acquisition, accuracy, age, event identity and recovery | Location and State Timing; Driver Workflow; Android Native; Runtime Capability and Bridge; Operational Truth | Event-scoped evidence, original event timestamp vs fix timestamp, 50m/30s acceptance, bounded retries, stale/poor/missing fix, process recovery |
| WP-10 | Reverse geocoding, durable queues, retries and address-enrichment failure | Network Access; Offline Connectivity/Cross-Runtime Parity; Location and State Timing; Fuel owner contract; Transaction and Recovery | Durable/idempotent enrichment, provider proxy, bounded retry, non-blocking source commit, immutable GPS facts, honest pending/failed status |
| WP-11 | Swipe bar, gestures, form interaction and all visible controls | Driver Swipe machine contract; Driver Presentation machine contract; Form Architecture; UI/UX Shell; Visible Control Inventory | Every control's real action, enabled/disabled/pending/success/failure feedback, gesture/focus/keyboard/accessibility and lifecycle |
| WP-12 | Native overlay permissions, lifecycle, minimize, dock and restore | Driver Overlay; Android Native; Application Lifecycle; Runtime Capability and Bridge; WebView Security/Release Compatibility | Permission independence, service lifecycle, WebView recreation, insets/IME, dock/restore, unavailable overlay fallback and device constraints |
| WP-13 | Fuel entry and independent GPS/evidence lifecycle | Fuel Entry and Business Expense; Location and State Timing; Form Architecture; Network Access; Trip/Work evidence policies | Purchase timestamp vs GPS fix timestamp, non-blocking offline submit, Fuel-scoped evidence, status/retry, interval derivation, downstream cost use |
| WP-14 | Offline operation, app interruption, reboot and device limitations | Transaction and Recovery; Local Persistence; Persistence Schema; PWA Lifecycle; Android Native; Network Access; Platform Acceptance | Offline command capture, atomicity, close/reopen/process death/reboot, replay/ack loss, stale revisions, bounded failure and physical-device limitations |
| WP-15 | Odometer and financial corrections, history and auditability | Forgiving Data Entry and Historical Correction; Work/Shift Odometer; feature-specific Finance/Compliance/Fuel/Maintenance/Trip contracts | Immutable source preservation, correction lineage, effective dates, recalculation, history/readback and audit events |
| WP-16 | Timeline, reports, operational-day assignment and downstream calculations | Timeline Presentation Replacement; Central Engines and End-to-End Data Flow; Breakeven and Driver Target; Performance Passbook addendum; Work/Shift Odometer | Timeline event truth, operational date, financial readback, source-to-consumer provenance, completeness, snapshot consistency and rendered presentation |
| WP-17 | Browser/Android parity, backup/restore and migrations | Platform Acceptance; Local Persistence; Persistence Schema; Dropbox Backup; Android Native; Offline/Parity addendum; Phase 4B persistence inventory | Same business outcome and identity/revision semantics, Room/IndexedDB boundaries, schema migration, populated backup/restore, rollback and compatibility |
| WP-18 | Accessibility, diagnostics, security and failure feedback | UI/UX Shell; Form Architecture; Security and Compatibility; Stage 5 Diagnostics; Android Device Readiness; Platform Acceptance | Accessibility, privacy/redaction, non-interference, actionable errors, secure bridges/storage, compatibility and failure-path feedback |
| WP-19 | Component-level and layer-level architectural independence | Architecture Foundation; Shared Foundation Enforcement; Feature Module; Feature Extension Lifecycle; Architecture Enforcement; Authority/Responsibility map | Ownership, narrow public API, dependency direction, replaceability, test isolation, persistence gateway, registration and enforcement positive/negative tests |

The owner checklist's documentation, traceability, automated guardrails and regression-evidence requirement applies across **all** WP-01 through WP-19. It is not a twentieth substitute item and does not reduce the 19-point coverage.

## 4. Atomic requirement record schema

Every atomic requirement receives a stable ID: `WPR-####`. IDs are assigned only after its acceptance meaning has been separated from compound text. IDs are never recycled or silently renumbered.

Each atomic row must contain:

1. **ID and concise title.**
2. **Normative requirement:** exact obligation in faithful paraphrase or a short quotation; preserve conditions, exclusions, thresholds and distinct outcomes.
3. **Authority:** exact document path, section/subsection, version/addendum and approval status.
4. **Owner:** capability and accountable production owner; do not assign ownership based only on presentation location.
5. **Checklist links:** one or more WP-01…WP-19 links. One requirement can support several points without being counted multiple times.
6. **Workflow/dependency:** trigger, preconditions, upstream facts, transition, durable output and downstream consumers.
7. **Runtime/surface:** browser/PWA + IndexedDB; Android + Room; WebView; native overlay; shared service; shell; external provider, as applicable.
8. **Production mapping:** exact source path, public API/port, coordinator and persistence boundary. Identify source owner separately from consumers.
9. **Verification mapping:** exact test path/name and what production path/assertion it exercises. Separate unit, integration, rendered browser, Android instrumentation/emulator, physical device and live-provider evidence.
10. **Evidence:** exact commit SHA, workflow/run/job or command, environment/device/provider/build, result, artifact/log and date.
11. **Classification:** one status from Section 8, plus a separate acceptance-evidence state where useful.
12. **Gap/blocker/decision:** reproducible finding, dependency, conflict, deferral authority or owner decision required.
13. **History:** previous state, evidence and reason for change; never overwrite a prior closure.

### 4.1 Atomicity rules

Split requirements whenever they have independently pass/fail-able:
- preconditions, transitions or terminal states;
- source facts, validation rules, thresholds or timestamps;
- failure, retry, recovery, interruption or concurrency cases;
- runtime/platform/surface obligations;
- persistence, migration, backup/restore or rollback obligations;
- presentation controls or feedback states;
- downstream consumers or calculation outputs with separate correctness;
- manual, emulator, automated or external-provider acceptance gates.

Do not split one acceptance condition into artificial duplicate rows merely because multiple tests cover it. Use linked evidence records and many-to-many source/test mappings. One normative requirement referenced by several checklist points remains one atomic requirement unless its acceptance conditions differ.

### 4.2 Required two-way reconciliation

The audit is not complete until all four directions are accounted for:

- **Contract → register:** every applicable normative obligation and approved addendum is represented.
- **Register → contract:** every normative register row has an exact approved authority or explicit owner decision.
- **Register → implementation:** every row has a production owner/path, or a clear finding that implementation is absent/unknown.
- **Implementation → verification → evidence:** every relevant path is mapped to meaningful tests and exact-head evidence; test names alone do not prove coverage.

Also reconcile every existing matrix/gap ID to one or more WPR IDs, or explicitly classify it as historical, duplicate evidence, superseded, proposal, not applicable or deferred. Preserve its original meaning and baseline.

## 5. Existing evidence registers and matrices — preserve and reconcile

The following are distinct evidence sources and must remain intact. The master register links their IDs and evidence; it does not flatten them into one vague status.

| Existing artifact | What it owns / records | Reconciliation treatment |
|---|---|---|
| `PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md` | 16 shared-foundation acceptance groups, implementation evidence and final gates | Preserve all 16 groups separately; map each sub-obligation to WPR IDs; retain exact-head and manual-gate distinctions |
| `PHASE_4B_GAP_REGISTER.md` | Phase 4B implementation gaps, owner paths, batch sequencing and blockers | Preserve every gap ID, owner, scope and batch; link to WPR rows without silently closing or rewording |
| `PHASE_4B_EXECUTION_AND_SCOPE_GUARDRAILS.md` and `PHASE_4B_BATCH_2_EXECUTION_PLAN.md` | Authorized execution scope, order, stop conditions and batch plan | Treat as workstream execution controls, not product authority or independent whole-product registers |
| `APPLICATION_WIDE_FUNCTIONAL_ASSURANCE_AND_END_TO_END_TESTING_CONTRACT.md` | Normative application-wide assurance method | Preserve its acceptance levels and requirements as contract-derived rows |
| `APPLICATION_WIDE_FUNCTIONAL_ASSURANCE_PHASE_A_BASELINE_AND_GAP_MATRIX.md` | Phase A baseline and A-series workflow/evidence rows | Historical exact-baseline evidence; re-inspect current head before current status claims |
| `APPLICATION_WIDE_VISIBLE_CONTROL_INVENTORY_AND_FEEDBACK_MAP.md` | Visible controls and feedback states | Map every control/action/state separately; do not treat screen presence as control acceptance |
| `APPLICATION_WIDE_OFFLINE_CONNECTIVITY_AND_CROSS_RUNTIME_PARITY_ADDENDUM.md` | Offline, network, and cross-runtime obligations | Preserve independent parity and offline conditions |
| `REPOSITORY_WIDE_ARCHITECTURE_FOUNDATION_GAP_REGISTER.md` | G-01 onward architecture, calculation, composition, recovery and evidence gaps | Keep original G IDs and baseline history; classify current status only after reinspection |
| `DRIVER_WORKFLOW_CONTRACT_RECONCILIATION.md` | Driver workflow contract-to-code reconciliation and documented workflow gaps | Retain original section/gap references and verify current production path |
| `PR_99_IMPLEMENTATION_EVIDENCE_MATRIX.md` | Historical PR #99 end-to-end evidence | Historical evidence only; reuse test design, not current-head closure |
| `PR_99_WHOLE_CONTRACT_EXECUTION_PLAN.md` and `PR_99_END_TO_END_DATA_CALCULATION_PERSISTENCE_BACKUP_CONTRACT.md` | Historical workstream scope and contract/evidence plan | Preserve baseline and original acceptance meaning |
| `CONSOLIDATED_PRODUCT_FOUNDATION_IMPLEMENTATION_CONTROL.md` | Cross-workstream implementation control history | Reconcile each retained obligation; do not promote historical status into current verification |
| `STAGE_5_DIAGNOSTICS_AND_CHANGE_IMPACT.md` | Diagnostics/change-impact evidence snapshot | Preserve privacy, correlation and non-interference evidence separately |
| `FORM_CONFORMANCE_AUDIT.md` | Form-level implementation/conformance evidence | Map each form, field/action/lifecycle and runtime condition to atomic rows |
| `BUSINESS_EVENT_RELIABILITY_AUDIT.md`, `RELIABILITY_AUDIT.md`, `DRIVER_LOCATION_RELIABILITY_IMPLEMENTATION.md` | Event/GPS/reliability findings at recorded baselines | Historical evidence; inspect current code and tests before status promotion |
| `CALCULATION_IMPLEMENTATION_TRACEABILITY.md`, calculation audits and central-engine records | Calculation source/consumer and provenance evidence | Preserve source owner, consumer and formula-specific acceptance separately |
| `PHASE_2_FOUNDATION.md`, `PHASE_3_WORKFLOW.md`, historical stage/PR audits | Historical phase/implementation records | Never rewrite history as current acceptance; link only reusable, baseline-qualified evidence |

The documentation catalog and recursive tree are the inventory controls. The table above is the known matrix/gap-register family identified in this pass; discovery of another register requires adding it here before final totals are declared.

## 6. Approved decisions and non-negotiable product rules captured so far

These are preserved as known decisions from the current owner contracts and prior explicit owner directions. During atomic extraction, each must be linked to its exact current authority section; if an authority passage cannot be confirmed, classify that mapping as unresolved rather than assuming.

### 6.1 Driver workflow and operational truth

- Manual trip creation is distinct from Start Ride. GPS must not create a trip automatically; do not invent a pickup-arrival event.
- A completed trip with Fare pending blocks creation of the next trip, but may permit the driver to go Offline under the approved continuation rule.
- A cancelled trip with cancellation fee pending blocks both next-trip creation and going Offline.
- ₹0 Fare and ₹0 cancellation fee are valid values where the relevant obligation exists.
- Financial submission returns the workflow to ready; the driver explicitly starts the next trip.
- The 04:00 Asia/Kolkata rotation does not interrupt an active trip and waits for the required terminal/financial conditions and odometer confirmation under the current owner contracts.
- Active-working-day classification derives from Work/Shift plus assigned completed rides and follows the 04:00 operational-date rule.

### 6.2 GPS and reverse geocoding

- Six user-triggered GPS evidence snapshots are associated with the defined transitions: shift start, shift end, trip creation, Start Ride, End Ride and cancellation.
- The 04:00 system `shift_rotate` event is not a seventh user GPS snapshot.
- Evidence acceptance uses the approved accuracy and freshness constraints: accuracy no worse than 50 metres and fix no older than 30 seconds relative to the original transition timestamp. Event timestamp and fix timestamp are distinct facts.
- GPS retry policy is bounded (12 attempts at 10-second intervals); retries do not make stale evidence acceptable.
- Reverse geocoding is optional enrichment. It uses durable/idempotent bounded retry and the approved server-side provider boundary. It must not block source-event commit or mutate original GPS evidence.
- Evidence-capture status and address-enrichment status are separate facts and must not be conflated in UI or Timeline.

### 6.3 Driver economics and calculations

- Operating Breakeven and Full-Cost Breakeven are separate outputs.
- Paid traffic challans are excluded from Operating Breakeven and included in Full-Cost Breakeven.
- A challan-source failure must not withhold an otherwise complete Operating Breakeven; a shared required-source failure blocks both outputs.
- Driver Target achievement uses the real Full-Cost Breakeven, not a placeholder or inferred total.
- Driver Target is a fixed monthly surplus above Full-Cost Breakeven. Active days affect classification and averages; they do not prorate the monthly target.
- The earlier register checkpoint recorded Fuel historical backfill as deferred. That statement is no longer current repository state: PR #116 contains the historical interval-to-daily-kilometre projection, Full-Cost integration, correction/retry coverage and browser/Room backup-restore parity, and PR #116 is now merged. This conflicts with the earlier explicit deferral and draft/unmerged restriction. Record the implementation and merge as facts, but do not treat the merge as retroactive owner authorization; the owner disposition/acceptance history must be reconciled. Fuel purchase source facts remain distinct from consumption cost derived from valid intervals and applied under the current Fuel/Calculation contracts.
- Maintenance remains independently owned; Fuel/odometer projection must not silently become a Maintenance source of truth.

### 6.4 Identity, ownership and bounded scope

- The current Single-Car/Single-Driver ownership contract is authoritative for business ownership, attribution and the removal of an Admin person/account/role.
- The bounded Driver profile and Driver-to-Vehicle assignment history exception approved by the Feature Module owner must not be expanded into fleet dispatch, multi-driver shifts or tenancy.
- A presentation destination or workspace called Admin does not reinstate a separate Admin identity.
- Historical Admin identity/setup wording must be classified as superseded where it conflicts with the current ownership contract.

### 6.5 Forms, persistence and correction semantics

- Save/Submit are business-record actions as defined by the current Form Architecture contract; automatic working-copy preservation is not business-record creation.
- Edit and Delete remain governed by the owning feature's rules.
- Working copies must survive the lifecycle required by the form contract; transient React state is not durable evidence.
- Corrections preserve immutable source facts and lineage; they do not silently overwrite history.
- Android Room and browser IndexedDB remain distinct authoritative stores for their respective runtimes, with the approved shared contracts and interchange/backup semantics.

## 7. Authority conflict and supersession ledger

The following conflicts were already identified during the audit and must remain visible until the exact source sections and reconciliation disposition are recorded in the atomic rows.

| Conflict ID | Topic | Current controlling direction | Conflicting/stale source treatment | State |
|---|---|---|---|---|
| AUTH-01 | Admin identity/person/account/role | Current Single-Car/Single-Driver Ownership Contract (2026-12-04) removes separate Admin identity/role | Older Admin Functional Specification identity/setup language is superseded to the extent it conflicts; Admin workspace/navigation may remain a presentation destination | Reconciliation required at exact section level |
| AUTH-02 | Admin setup and Driver assignment | Current ownership and feature contracts control bounded setup and attribution | Legacy instructions to create/link an Admin identity are stale where inconsistent | Reconciliation required |
| AUTH-03 | Finance Loan payment allocation ratification | Finance Loan Payment Workflow Contract records owner ratification dated 2026-11-22 | Contract Index description saying proposal pending ratification is stale and must be corrected in a separate authorized index update | Confirmed stale index wording; no product change |
| AUTH-04 | App-level Internet Access toggle | Owner-approved offline/parity addendum dated 2026-12-02 removes app-level Internet Access master toggle and Timeline opt-in | Older Network Access toggle language is superseded where inconsistent | Reconciliation required |
| AUTH-05 | Breakeven single-output legacy wording | Current Breakeven contract and Addendum K establish separate Operating and Full-Cost outputs | Older single-output text is superseded; preserve all distinct input failure and inclusion/exclusion semantics | Reconciliation required |
| AUTH-06 | PR #99 / PR #111 historical status | Current-head source/tests and current acceptance evidence govern present status | Historical baseline evidence is reusable only with its exact SHA/runtime limits | Historical, not current verification |
| AUTH-07 | Single-driver profile/assignment exception | Feature Module contract's bounded exception applies within single-driver Work flow | Must not be misread as fleet, dispatch, multiple concurrent drivers or tenancy authority | Reconciliation required |
| AUTH-08 | Fuel and expense effective dates | Current Fuel/Business Expense and allocation contracts control immutable source dates, paid/business dates and derived consumption costs | Older PR 1/PR 2 wording is historical where amended by later owner decisions | Reconciliation required |
| AUTH-09 | Challan failure isolation | Addendum K: paid challans excluded from Operating and included in Full-Cost; challan-only failure does not block complete Operating output | Do not reintroduce shared failure for challan-only source | Reconciliation required |
| AUTH-10 | Admin specification / index/catalog stale statements | Current owner contracts control; indexes must accurately describe them | Correct navigation/description documents only after the source reconciliation is complete and authorized | Open documentation reconciliation |

A conflict is not resolved merely by choosing one interpretation in this register. Record both passages, their authority/date, the controlling approved decision and the exact documents requiring later correction. Never silently edit a historical audit to hide the conflict.

## 8. Evidence status vocabulary — use exactly

Requirement implementation and acceptance evidence are separate dimensions. Do not conflate “code exists” with “verified.”

### 8.1 Requirement status

- **Not audited** — the applicable source, implementation or evidence has not yet been inspected.
- **Not implemented** — the required production behaviour is absent.
- **Partially implemented** — some, but not all, approved behaviour exists.
- **Implemented, verification open** — code appears present, but required acceptance proof is incomplete.
- **Blocked** — a named dependency, reproducible failure, missing access or unresolved owner decision prevents verification.
- **Verified (automated)** — required automated production-path tests pass on the recorded exact commit and environment.
- **Verified (manual)** — required manual acceptance has been performed and recorded with device/provider/build details.
- **Deferred by explicit decision** — acceptance is intentionally postponed by a recorded owner decision; it remains an open acceptance obligation, not a pass.
- **Not applicable** — an authoritative contract/scope rule proves the condition does not apply; cite the exact reason and authority.

### 8.2 Evidence maturity

Record independently:
- requirement located;
- authority reconciled;
- production owner/path mapped;
- test mapped;
- automated evidence passed;
- rendered workflow evidence passed;
- emulator evidence passed;
- physical-device evidence passed;
- live-provider/account evidence passed;
- owner acceptance recorded.

A single requirement may have multiple evidence states. An automated pass does not imply rendered UI, emulator, physical device, live account/provider or owner acceptance.

### 8.3 Closure rule

A requirement closes only when every applicable acceptance condition and runtime/case has passed and the exact evidence is attached. If one applicable case is open, the requirement remains open/partial. A deferred external/manual gate stays visible and is not silently converted into a verified result. A regression reopens the requirement while preserving prior closure evidence in history.

## 9. Deferrals and external gates — remain visible

These are known constraints, not deletions from scope:

| Gate | Current treatment | What does not satisfy it |
|---|---|---|
| Fuel historical backfill | Earlier explicit deferral is contradicted by merged PR #116, which implements the historical projection and automated acceptance. Record actual code/merge evidence; retain the earlier owner restriction as a historical authority conflict pending owner disposition. | Physical-device acceptance, owner disposition of the earlier deferral/merge restriction, or release acceptance cannot be inferred from PR merge or automated CI alone |
| Physical Android phone/OEM acceptance | Distinct final-stage manual gate | CI, unit tests, browser tests or emulator results |
| Live Dropbox account/OAuth and owner-run real restore | Deferred external/manual gate where required by the Dropbox contract | Deterministic package tests or mocked account operations |
| Live production geocoder/provider acceptance | Deferred external gate where specified | Deterministic/mock geocoder tests or queue tests alone |
| PR #126 merge/readiness | PR stays draft and unmerged | Green CI or documentation completion |
| PRs #116 and #117 | Both are now closed/merged (PR #116 merge commit 3f014e616b816356d6fc975d671e2c4c9e4714ec; PR #117 merge commit e0bee203d85483ceeb1149ced7e4c4b68d9e9e29). This contradicts the earlier explicit draft/unmerged restriction. Do not modify or reverse them; preserve the discrepancy and seek owner disposition for any remaining decision. | Historical restriction was not satisfied by current repository state; no retroactive authorization is inferred |

When an owner-authorized decision changes a deferral, update this table with the decision/date and the affected WPR IDs. Do not change application scope merely because a deferred condition is discovered.

## 10. Required evidence chain and row format

For each WPR row, evidence must identify:

- exact branch and commit SHA;
- source contract revision and section;
- production source path and owner;
- test file and exact test name or rendered script;
- command/workflow, run ID, job name and outcome;
- runtime/environment (browser, Android API/device, emulator, Room/IndexedDB, WebView/overlay);
- external provider/account state where relevant;
- logs/artifacts and assertion observed;
- known exclusions and remaining acceptance;
- reviewer/owner acceptance where required.

Example row (illustrative schema only; not an assertion of current passing evidence):

| WPR ID | Requirement / authority | Production owner/path | Test/evidence | Runtime/SHA | Status | Open point |
|---|---|---|---|---|---|---|
| WPR-0000 | Example only — replace with an actual extracted requirement and exact section | Exact source path required | Exact test name + observed assertion required | Exact SHA + environment required | Not audited | Placeholder; not a real requirement |

No fabricated test names, guessed source paths, assumed evidence, or generic “CI green” entries are allowed.

## 11. Canonical counts and deduplication rules

Publish totals only after atomic extraction and deduplication are complete. Required totals:

1. unique atomic requirements identified;
2. authority mappings complete / unresolved;
3. production mappings complete / missing;
4. test mappings complete / missing;
5. Verified (automated);
6. Verified (manual);
7. Not implemented;
8. Partially implemented;
9. Implemented, verification open;
10. Blocked;
11. Deferred by explicit decision;
12. Not applicable;
13. Not audited;
14. reopened after regression.

All requirement-status totals must reconcile to the unique atomic requirement total. Evidence maturity totals are separate and may overlap; never add overlapping evidence counts as though they were unique requirements.

Deduplication rules:
- same normative obligation referenced by multiple checklist points = one requirement with multiple checklist links;
- same requirement repeated in several documents = one row with all source references, unless the passages impose independently testable obligations;
- separate runtime obligations = separate rows only where acceptance can independently pass/fail or the contract requires distinct platform proof;
- separate failure/recovery cases = separate rows where each has its own acceptance outcome;
- matrix/gap IDs remain preserved as source references and do not inflate the unique requirement count;
- historical/proposed/superseded text is not counted as a current approved requirement unless a current authority explicitly retains it;
- Not applicable requires positive authority; absence of evidence is Not audited, not Not applicable.

## 12. Work ledger and next dependency-safe actions

| Field | Current value |
|---|---|
| Authorized activity | Read-only contract/register reconciliation and documentation of its method/findings |
| Implementation authorization | **None in this audit task** |
| Branch / PR | `fix/driver-workflow-independent-gps` / PR #126 draft, unmerged |
| Baseline SHA | `c6dc57e3ad2464f04438ab2620c3c1a207847b53` |
| Latest source/test inspection head | `f6305583bd7601150cf9f09bc6783f3d8303a3a5` (application source unchanged by the subsequent documentation checkpoint) |
| Latest repository head after lean checkpoint | `5cd6009e7b39232024cbbf1e34927bae52ee612f` (documentation-only) |
| Focused reconciliation slice | WP-01…WP-04 and only their required identity, odometer, trip, GPS and recovery dependencies |
| Tests / CI in this audit | Not run; source and assertion mapping only |
| Latest documentation-only checkpoint before this ledger refresh | `21ce9295978be6e2dc41393e1f74f0a0fa25d49e` |
| 19-point checklist | All 19 retained in Section 3; detailed atomic decomposition pending |
| Normative inventory | 122 docs/contracts Markdown/JSON/YAML files enumerated; full section-by-section reconciliation pending |
| Machine-readable contracts | Six versioned product contracts plus separate Phase 4B persistence inventory identified |
| Existing registers/matrices | Known family listed in Section 5; complete row-level crosswalk pending |
| Authority conflicts | AUTH-01…AUTH-10 recorded; exact passage mapping and disposition pending |
| Production/test mapping | Partial findings exist; complete per-WPR mapping pending |
| Exact unique totals | **Not yet established**; do not estimate or infer |
| CI state for this documentation baseline | Not re-run as part of this audit; no new CI claim |
| Deferred gates | Section 9; remain open/deferred, not passed |
| PR restrictions | #126 draft/unmerged; #116/#117 untouched, draft/unmerged; main unchanged |
| Next action | Finish source-by-source atomic extraction, then two-way register/matrix reconciliation, then production/test/evidence classification; only after that publish deduplicated totals |

### 12.1 Required audit order

1. Enumerate all normative owner contracts, approved addenda, referenced authorities and machine-readable contracts from the exact branch/head.
2. Follow references and links to their owning documents; classify each document as normative, supporting, execution plan, evidence snapshot, historical, proposal or superseded.
3. Extract every applicable normative section into atomic obligations; retain exact source section/version.
4. Reconcile the full 19-point checklist against those obligations without dropping or merging distinct acceptance meaning.
5. Reconcile every existing matrix/gap ID in both directions and preserve its historical baseline.
6. Map each atomic obligation to production owner/source path, consumers and applicable runtime.
7. Map production paths to named tests and inspect the assertions/coverage rather than trusting test titles.
8. Classify evidence by exact SHA, workflow, environment and acceptance type.
9. Resolve authority conflicts through the existing authority process; do not make product decisions by inference.
10. Deduplicate and publish exact totals only when the inventory is complete and every count is reproducible.
11. Update the Contract Index and Documentation Catalog when the canonical register and authority references are added.
12. Only after this audit is complete may an implementation batch be proposed, and it must still obey the current phase/PR/scope restrictions and explicit owner authorization.

### 12.2 Owner-directed lean reconciliation checkpoint — 2026-12-09

The owner has directed that the remaining reconciliation stay limited to what is necessary to deliver the approved application. The 122-file inventory in Section 2 is an inventory boundary, **not** a requirement to read every file with equal priority or atomize every paragraph.

Operating method for the remaining audit:

- Start from the 19 retained workflow areas and the existing source-specific acceptance/gap records. Reuse their IDs and evidence; do not create a competing matrix or duplicate requirement IDs.
- Read the current normative owner contract, approved addendum and machine-readable rule only where it governs an applicable workflow or a dependency needed for that workflow. Follow a reference further only when needed to establish authority, production ownership or acceptance.
- Exclude historical narrative, rationale, implementation suggestions and superseded/proposed text from current requirement extraction unless a current approved authority explicitly retains the obligation.
- Create or refine a traceability entry only for a distinct, independently testable approved obligation that is not already represented. Do not split tests into artificial requirements or pursue unrelated cleanup.
- For each in-scope obligation, inspect the current production owner and the actual assertions in existing tests. Record only genuine unproven behaviour, missing production paths, unresolved authority or explicit external/manual acceptance.
- Keep this activity read-only for application source, tests, schemas, migrations and PR state. A later implementation batch requires its own explicit authorization and must remain within the approved phase and PR restrictions.

**Current focused slice: WP-01 through WP-04**, including only their necessary identity/setup, shift/odometer, trip-transition, GPS evidence and recovery dependencies. This follows the owner's immediate Android workflow verification priority; it does not authorize moving to parity or architecture closeout ahead of those workflow blockers.

#### Exact-head observations (source inspected; tests not executed in this checkpoint)

| Area | Current source/test observation | Classification |
|---|---|---|
| WP-01 operating Driver/Vehicle setup | Android `WorkDriverContextResolver.resolve` validates one selected Driver, exactly one active Driver and Vehicle, exactly one active assignment, matching Driver/Vehicle pair and assignment effective time. `DriverWorkflowV2Test.missingWorkSelectionDoesNotPartiallyCommitShiftStart` checks fail-closed missing selection; `v2CapturesShiftAndTripContextAndLocksSelectedDriverUntilShiftEnd` exercises successful context capture. Ambiguous/invalid assignment negative branches were not established by the inspected test cases. | Implemented; acceptance mapping partial, verification open |
| WP-02 shift odometer input | `DriverWorkflowPanel.tsx` keeps shift-start, shift-end and boundary odometer drafts in component-local React state and resets them on workflow projection changes. This conflicts with the durable shared working-copy requirement in the Work/Shift Odometer and Form Architecture contracts. The existing reconciliation log already records this gap; no duplicate ID is created. | Partially implemented; confirmed open gap |
| WP-03/04 trip lifecycle | Android `DriverWorkflowStore` owns the Room command/event/state/outbox/evidence transaction. `DriverWorkflowV2Test` exercises trip creation, Start Ride, End Ride, cancellation and financial continuation using an in-memory Room database. `DriverWorkflowProcessRestartTest` separately exercises durable active-shift/pending-trip recovery across its process/reboot test boundary. These do not alone prove the rendered end-to-end driver screen/action path. | Implemented; end-to-end presentation/recovery evidence remains partial |
| GPS dependency for WP-02/04 | `DriverWorkflowGpsEvidenceTest.businessActionsCommitAndAllowNextActionWhileGpsEvidenceIsPending` checks that pending evidence does not block the next valid business action. `DriverWorkflowNativeGpsBridgeAcceptanceTest.sixSequentialCapacitorGpsCapturesUseIndependentNativeFixes` checks six distinct native capture requests and listener cleanup. These are source-level test mappings only; no current-head test result is claimed. | Test mapping present; exact-head verification open |
| Optional native overlay | `DriverWorkflowPlugin.enableOverlay` currently checks location permission before starting the overlay. `DRIVER_OVERLAY_CONTRACT.md` explicitly documents this Android foreground-service coupling and requires the PWA/business workflow to remain usable independently. Physical-device/OEM acceptance remains deferred. | Documented platform limitation; no inferred redesign authorized |

**Evidence boundary:** the PR head inspected was `f6305583bd7601150cf9f09bc6783f3d8303a3a5`. No test command or CI workflow was run for this checkpoint. The observations above are source inspection and test-assertion mapping, not Verified (automated), emulator or physical-device acceptance.

**Next dependency-safe action:** finish the focused WP-01…WP-04 Android workflow audit by checking the remaining relevant negative/recovery assertions and the actual rendered driver action path; then classify only the real residual blockers. Do not expand to other workflow areas until this priority slice is reconciled.


### 12.3 Live repository and acceptance reconciliation — 2026-12-09

This checkpoint supersedes stale current-state statements in earlier ledger rows. It does not rewrite their historical baselines or convert an observed merge into owner approval.

**Exact repository state**

| Item | Live observation |
|---|---|
| Repository | amtalwalkar-sudo/sam-travels |
| PR #126 | Open, draft, unmerged; base main at 5674c45268c9034af26b94adf8fdb660235a86b2 |
| PR #126 source/test head before documentation reconciliation | 930e1e9ed5b2f41f64de30dc1670d9f368684cac |
| Documentation commits added in this checkpoint | 415b065e895442d5710d355e0bd07814e1ccd7fc (catalog inventory); bf0a7965722c27e27dc578f2a0cf41eb36ea55ee (missing normative-owner links in Contract Index) |
| PR #126 head after those two documentation commits | bf0a7965722c27e27dc578f2a0cf41eb36ea55ee; exact-head CI is pending |
| PR #126 changed files / commits | 129 changed files; 503 commits ahead of its base according to live PR metadata. The changed-file list is concentrated on driver workflow, GPS/evidence, Fuel evidence, Timeline and their tests/docs; retain the exact diff as the scope boundary. |
| Main | 5674c45268c9034af26b94adf8fdb660235a86b2 |
| Current tree inventory | 1,029 entries; 117 files under docs/ (116 Markdown + 1 JSON) and 6 JSON contracts under contracts/; 123 scoped docs/contracts files total |
| Catalog | 116/116 tracked docs/*.md files have exactly one catalog entry; no missing or duplicate Markdown entries |

**Actual PR state — do not rely on stale PR bodies or earlier ledgers**

- PR #111 was merged to main on 2026-12-03 (merge commit 077a06b3079f7483b7f1c59d90483e9ac010eed7). Its recorded A15 automated visible-control scope was closed on the final PR head; physical-device/OEM, live Dropbox account/restore and separate live-provider acceptance were not thereby passed.
- PR #116 was merged to main on 2026-12-07 (merge commit 3f014e616b816356d6fc975d671e2c4c9e4714ec). It implements Fuel historical maturation/backfill and records all six automated gates passing on PR head ecfecff777976fe739cba70587102d7b018bd3e7, run [#47582143758](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47582143758). This conflicts with the earlier explicit Fuel-backfill deferral and PR #116 draft/unmerged restriction; record the fact without inferring retroactive authorization.
- PR #117 was merged to main on 2026-12-07 (merge commit e0bee203d85483ceeb1149ced7e4c4b68d9e9e29). Its dual-output Operating/Full-Cost Breakeven implementation records six-gate CI passing on head dcaccf1869be291da523bd6ba2743deda666c2f0, run [#47600180096](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47600180096). This conflicts with the earlier PR #117 draft/unmerged restriction.
- PR #118 was merged to main on 2026-12-07 (merge commit 7cefdfca6c988145bdead2ee8585d3474626fc01). Its body records Phase 4 implementation and six-gate validation on code-bearing head aab373c4e184ebc58a200b669c4310003b4942d0, run [#47683502805](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47683502805); its own final documentation-head rerun status must not be inferred from that code-bearing-head result.
- PRs #119 and #120 were merged to main on 2026-12-07 (merge commits 12605d7a2b3e51debdf9e0b4d46ffc568fbc0cd2 and a06df8970375b0270198c6280f4ff7b0bf24d971). Their recorded six-gate runs passed on heads 7f23642d40ff7cfd1a4d21f264e00e314305a2f5 (run [#47738000078](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47738000078)) and a5b2880700e985f0e58b94daa400f11e86136cd7 (run [#47749925462](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47749925462)). This does **not** close Phase 4B: the current gap register still records Group 10 owner-specific rollback evidence as partial/open, and Batch 4/remaining group acceptance has not been demonstrated closed. Their PR bodies and Phase 4B docs contain stale draft/unmerged and in-progress statements that must be reconciled against actual state and exact group evidence.
- PR #121 was merged to main (merge commit equals current main SHA 5674c45268c9034af26b94adf8fdb660235a86b2); its six-gate run [#47761007918](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47761007918) passed on its exact head.
- PR #122–#125 are closed/merged into a stacked UI/UX feature-branch chain, not into main. Their heads each have passing six-gate runs: #122 [#47773556037](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47773556037), #123 [#47785359030](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47785359030), #124 [#47805316568](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47805316568), #125 [#47960542844](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47960542844). The #125 head 92529bbfa5d03590b1ae7a358247f0129d196ec7 and PR #126 head 930e1e9... are diverged; UI/UX Batch 2–5 changes are not included in PR #126 or current main. Do not claim those batches are integrated into main, and do not merge/retarget them without explicit authorization.
- PR #110 is closed without merge. It remains a historical UI/UX workstream restriction/evidence item, not an open draft PR.

**Exact-head automated evidence for PR #126 before documentation-only updates**

- On source/test head 930e1e9ed5b2f41f64de30dc1670d9f368684cac, CI run [#48162303221](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48162303221) completed successfully with all six required jobs: Architecture, Web/PWA, Android, Production geocoder verification, Cross-platform encrypted backup/restore and Integrated regression.
- Separate Android driver GPS workflow [#48162303308](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48162303308) passed on that same source/test head.
- These runs predate the documentation commits above. They are not exact-head evidence for bf0a796...; the current PR head requires a fresh six-gate run before a new exact-head pass can be recorded.
- PR #126's current body still says CI has not run and that PRs #116/#117 remain draft/unmerged. Both statements are stale; correct the PR body only after the final documentation-head CI result is available, without changing its draft/unmerged state.

**Focused WP-01…WP-04 source/test reconciliation at source/test head 930e1e9...**

| Area | Exact source/test finding | Current classification |
|---|---|---|
| WP-01 startup operating configuration | apps/web/src/main.tsx ensureSingleOperatorSetup silently returns unless exactly one active Driver and Vehicle exist; it does not emit a typed missing/duplicate/invalid readiness state. use-driver-workspace.ts refreshWorkDriverSelection sets hasWorkDriverSelection from the presence of any selected Driver ID. Android WorkDriverContextResolver.resolve independently validates one selected Driver, one active Driver, one active Vehicle, exactly one active assignment, matching IDs and effective time. | Android commit boundary is fail-closed; user-visible setup readiness remains incomplete. Android resolver negative-case coverage is not yet exhaustive. |
| WP-01 readiness policy | DeviceReadinessPolicyTest.kt exists and covers precise-location readiness, overlay-required gating, background-location API level, notification permission gating, settings-launch fallback and location-service API selection. | Automated policy unit evidence exists; rendered startup/resume readiness acceptance still needs mapping to the whole workflow. |
| WP-02 odometer drafts | DriverWorkflowPanel.tsx stores shift-start, shift-end and 04:00 boundary odometer values in component-local React state and resets them when workflow projections change. This conflicts with the Work/Shift Odometer and Form Architecture durable shared-working-copy requirement. Existing authoritative commit/calculation tests do not prove unsubmitted draft survival. | Confirmed implementation gap; open. |
| WP-03/04 rendered Android WebView path | DriverWorkflowCrossSurfaceEventParityTest.kt pwaCommittedTripCreationRefreshesOverlayAndOverlayRideStartRefreshesPwa renders the PWA inside WebView but commits trip creation by directly invoking the Capacitor queueIntent/completeIntent API from JavaScript; it does not perform the rendered swipe gesture. driver-workflow-browser-acceptance.mjs exercises the actual rendered PWA swipe in browser, not the Android WebView. | Business transition and cross-surface refresh have evidence; actual Android WebView rendered gesture acceptance remains open. |
| WP-04 Room workflow | DriverWorkflowV2Test.kt covers missing-selection fail-closed behavior, Driver/Vehicle/assignment context capture, trip_create → start_ride → end_ride, Fare-pending gate, cancellation and zero-fee continuation, shift-end odometer and daily distance facts. | Strong Android Room transition evidence; not a substitute for rendered Android WebView swipe acceptance or physical-device acceptance. |

No tests were executed in this documentation reconciliation. The CI results above are fetched existing GitHub workflow evidence, not tests run interactively in this session.

**Remaining work order**

1. Complete atomic extraction and deduplication across all 19 owner workflow areas, reusing the Phase A A-series, Phase 4B 16-group matrix, PR #99 B-series, form/control inventories and calculation evidence IDs rather than creating duplicates.
2. Complete the two-way crosswalk from every current normative contract section and approved addendum to the atomic inventory, and from every existing matrix/gap ID back to the same atomic requirement(s).
3. Map every atomic requirement to current production owner/source paths, relevant consumers and named test assertions; classify historical evidence separately from current exact-head proof.
4. Close the known WP-01 readiness, WP-02 durable draft and WP-03/04 Android WebView gesture evidence gaps through the already-authorized driver workflow scope before declaring those areas accepted.
5. Reconcile Phase 4B Group 10 partial status and Batch 4/remaining groups against the merged PR #119/#120 state; do not claim Phase 4B complete from merge or CI alone.
6. Keep UI/UX Batch 2–5 integration into main as a separate owner-controlled integration decision; their passing stacked-branch CI does not prove main contains them.
7. Run all six required CI gates on the final frozen PR #126 head after the documentation reconciliation; retain physical-device/OEM, live Dropbox/owner-run restore and any separately required owner acceptance as distinct gates.


## 13. Documentation change history

The following documentation-only commits were created on the authorized PR #126 branch for this register and its navigation/authority reconciliation:

- `95b6119040c6b2903f001f88bdc30d6de881e992` — added this canonical whole-product reconciliation/evidence register.
- `93b205cc223e312164de64309f531015c02e9e6e` — indexed the register in the Contract Index.
- `ad280dc4f3e7571e35888596bf05173b998824ca` — added the register to the Documentation Catalog.
- `49d744b8df4337e47336496373a71f4b21ebd0c9` — corrected the Contract Index to reflect the Finance Loan Payment Workflow Contract's recorded 2026-11-22 owner ratification.
- `21ce9295978be6e2dc41393e1f74f0a0fa25d49e` — corrected the Documentation Catalog's stale description of the same ratified contract.
- `5cd6009e7b39232024cbbf1e34927bae52ee612f` — recorded the owner-directed lean WP-01…WP-04 source/test reconciliation checkpoint; no application or test files changed.

These commits changed documentation only. They did not change application source, tests, schemas, migrations, CI workflows, branch protection, PR merge/readiness state or deferred acceptance. CI was not run as part of this documentation-only audit; no CI result is claimed.

## 14. Session execution rules — mandatory for every continuation

Before any repository-specific answer, recommendation, estimate, plan, implementation or test change:
- reread this register and the [Whole-Application Execution, Scope and Evidence Guardrails Contract](WHOLE_APPLICATION_EXECUTION_SCOPE_AND_EVIDENCE_GUARDRAILS_CONTRACT.md);
- reread the current [Contract Index](CONTRACT_INDEX.md) and relevant sections of the [Documentation Catalog](DOCUMENTATION_CATALOG.md);
- re-establish the actual PR head SHA and PR state rather than relying on this recorded baseline;
- read the current applicable owner contracts, addenda, machine-readable contracts, existing matrix/gap rows and current source/test files;
- state what is approved, what is verified, what is proposed and what remains unresolved;
- do not implement during a reconciliation-only instruction;
- do not skip a source or claim completeness because the document inventory is large;
- if a source cannot be fetched or a reference cannot be followed, record it as an explicit audit limitation and leave the affected requirements Not audited/Blocked;
- never use a remembered summary as a substitute for rereading the current repository authority.

This register must be updated as the atomic reconciliation and evidence classification progress. Its baseline history must remain intact. A later exact-head audit is a new checkpoint, not a rewrite of this one.


### 12.4 Current exact-head checkpoint — 2026-12-09

- PR #126 remains open, draft and unmerged. Current head: `8edc9cc455dc26deb3d098b6867dc6101d8df8d3`; base `main` at `5674c45268c9034af26b94adf8fdb660235a86b2`.
- The recursive tree at this head has 1,029 entries and is not truncated. Scoped inventory is 117 files under `docs/` (116 Markdown + 1 JSON) and 6 JSON files under `contracts/`, total 123. The catalog lists all 116 Markdown documents; this does not prove atomic extraction.
- Current exact-head Sam Travels CI run [#48168905286](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48168905286) passed all six required jobs: architecture, web, android, cross-platform encrypted backup/restore, production geocoder verification and integrated regression. Separate Android driver GPS acceptance run [#48168905276](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/48168905276) also passed on the same SHA.
- These automated results do not prove physical-device/OEM acceptance, owner-operated live Dropbox restore, or every manual workflow condition.

**Focused WP-01…WP-04 source/test traceability rechecked on this head**

| Provisional atomic ID | Obligation and authority | Production mapping | Test/evidence mapping | Classification |
|---|---|---|---|---|
| WPR-0001 | Before Start Shift, validate exactly one active Driver, exactly one active Vehicle and one valid active compatibility assignment; show specific repair guidance and fail closed on ambiguity. Authority: `DRIVER_WORKFLOW_CONTRACT.md` §1; `WORK_DRIVER_TRIP_SNAPSHOT_INTEGRATION_CONTRACT.md` §§1,3; Single-Car/Single-Driver Ownership contract. | `apps/web/src/main.tsx` `ensureSingleOperatorSetup` silently returns unless active Driver and Vehicle counts are each exactly one. `apps/web/src/ui/use-driver-workspace.ts` sets `hasWorkDriverSelection` from presence of any selected `driverId`. `packages/features/work/presentation/DriverWorkflowPanel.tsx` shows only a generic incomplete-setup warning when that boolean is false. Android `WorkDriverContextResolver.resolve` validates selected Driver, active Driver/Vehicle, assignment identity and effective time at commit. | `android/app/src/androidTest/java/in/samtravels/app/DriverWorkflowV2Test.kt` includes `missingWorkSelectionDoesNotPartiallyCommitShiftStart` and successful context capture/lock coverage. The inspected evidence does not establish every duplicate/malformed Driver, Vehicle and assignment negative branch or rendered specific readiness feedback. | Partially implemented; user-visible readiness and exhaustive negative acceptance open. |
| WPR-0002 | Unsubmitted shift-start, shift-end and 04:00 odometer drafts survive navigation, background/close, WebView recreation and supported process/device recovery without becoming authoritative facts. Authority: `WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md`; `FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md`. | `packages/features/work/presentation/DriverWorkflowPanel.tsx` stores all three drafts in component-local React state and clears them when workflow projection dependencies change. The owner contract requires a durable shared working copy. | Existing committed odometer/distance tests do not prove unsubmitted draft survival across interruption. No test execution is claimed in this checkpoint. | Confirmed implementation gap; open. |
| WPR-0003 | Trip creation and Start Ride are separate explicit transitions; no pickup-arrival event and no GPS-created trip. Authority: `WORK_DRIVER_TRIP_SNAPSHOT_INTEGRATION_CONTRACT.md` §2; `DRIVER_WORKFLOW_CONTRACT.md`; `contracts/operational-truth-v1.json`; `contracts/driver-swipe-presentation-v1.json`. | Work/Shift owns transition validation and immutable context; `DriverWorkflowPanel.tsx` renders state-mapped swipe actions. | `DriverWorkflowV2Test.kt` asserts distinct `trip_create` and `start_ride` events and transitions. Browser acceptance covers rendered PWA swipe. | Business transition evidence mapped; Android WebView rendered PWA gesture proof remains open. |
| WPR-0004 | Actual rendered PWA swipe/action path must be exercised inside Android WebView, not replaced by a direct bridge call. Authority: application-wide assurance, Driver Overlay and Platform Acceptance contracts. | `DriverWorkflowCrossSurfaceEventParityTest.kt` renders the PWA in WebView but creates the PWA trip via programmatic Capacitor `queueIntent/completeIntent`; it then performs an actual native overlay swipe for Start Ride and verifies PWA refresh/stale-write rejection. | `android/app/src/androidTest/java/in/samtravels/app/DriverWorkflowCrossSurfaceEventParityTest.kt`; browser acceptance's rendered swipe runs in browser, not Android WebView. | Partially evidenced; WebView rendered PWA gesture acceptance open. |

These four IDs are provisional focused-slice entries, not final whole-product totals. They must be deduplicated against existing A-series, Phase 4B, PR #99, form/control, calculation and other source-specific IDs before totals are published.

**Status and next action**
- Six CI gates and separate Android GPS workflow: Verified (automated) on exact SHA `8edc9cc455dc26deb3d098b6867dc6101d8df8d3`.
- WP-01: readiness feedback and complete invalid/ambiguous negative-case proof open.
- WP-02: durable odometer working-copy implementation and interruption proof open.
- WP-03/04: business transitions and overlay gesture have evidence; rendered PWA gesture inside Android WebView remains open.
- No tests were run interactively during this documentation checkpoint.
- Continue atomic extraction and implementation/test mapping through WP-01…WP-19, preserving existing IDs and historical evidence. Whole-application acceptance remains open until every applicable requirement has exact evidence or an explicit owner-authorised deferral.
- PR #126's body is stale: it says CI has not run and that #116/#117 remain draft/unmerged. Treat repository/PR state and exact-head workflow evidence as authoritative; do not change PR state.


### 12.5 Atomic traceability continuation — WP-05 to WP-10 — 2026-12-09

This is a focused continuation, not a declaration that the whole-product inventory is complete. IDs below are provisional until the full cross-register deduplication is complete. Existing source-specific IDs and their historical evidence remain authoritative in their own matrices.

| Provisional atomic ID | Distinct acceptance obligation and authority | Production owner/path inspected | Existing test/evidence mapping | Current classification / remaining proof |
|---|---|---|---|---|
| WPR-0005 | A pickup-approach trip can be cancelled only before Start Ride; cancellation is a distinct event with its own timestamp and GPS evidence; the resulting mandatory Cancellation Fee must be submitted (₹0 is valid) before another trip or manual shift end. Authority: `DRIVER_WORKFLOW_CONTRACT.md` §§2–3; `TRIP_FINANCIAL_CONTINUATION_AND_RECOVERY_CONTRACT.md`; `contracts/trip-financial-facts-v1.json`. | Work/Shift command pipeline owns cancellation transition; `packages/application/src/trip-financial-service.ts` owns fee obligation and idempotent submission; `packages/features/work/presentation/DriverWorkflowPanel.tsx` presents fee draft/submission. | `tests/trip-financial-service.test.ts`, `tests/trip-financial-rules-parity.test.ts`, `tests/trip-financial-continuation-recovery.test.ts`; Android `DriverOverlayServicePresentationTest.kt`, `DriverOverlayServiceRecoveryPresentationTest.kt`, `CancellationFeeBackupRoundTripTest.kt`. | Core source/validation/recovery paths have mapped evidence. Full rendered PWA + Android overlay negative matrix (active ride cancellation rejection, fee pending blocks both gates, ₹0 accepted, interrupted submit/replay) must be verified together on current exact head; no tests were executed in this audit. |
| WPR-0006 | Completed ride financial form must preserve separate Fare, Toll, Toll payer, Parking and Parking payer facts; validate payer/amount rules; ₹0 Fare is valid; submission is idempotent and does not auto-create the next trip. Authority: `DRIVER_WORKFLOW_CONTRACT.md` §3; `TRIP_FINANCIAL_CONTINUATION_AND_RECOVERY_CONTRACT.md`; `contracts/trip-financial-facts-v1.json`; `contracts/trip-financial-source-link-v1.json`; shared Form contract. | `packages/features/work/presentation/DriverWorkflowPanel.tsx` owns rendered fields/drafts; `packages/application/src/trip-financial-service.ts` owns financial obligation submission and source links; Android `DriverTripFinancialPanel.kt` / `DriverTripFinancialStore.kt` own native overlay path. | `tests/trip-financial-rules-parity.test.ts`, `tests/trip-financial-service.test.ts`, `tests/trip-completed-financials.test.ts`, `tests/trip-financial-continuation.test.ts`, `tests/trip-financial-continuation-recovery.test.ts`, `tests/completed-trip-financials-backup-restore.test.ts`; Android `DriverTripFinancialPanelPresentationTest.kt` and `DriverOverlayServicePresentationTest.kt`. | Strong rule/service and presentation evidence is mapped. Must still reconcile every field's visible validation/error feedback, shared-copy recovery and backup/restore on both runtimes against the form contract. |
| WPR-0007 | Manual End Shift requires a valid shift-end odometer and is blocked by active ride, unresolved pickup cancellation fee or due 04:00 boundary; pending completed-trip Fare alone does not block End Shift/Offline and remains durable after shift end. Authority: `DRIVER_WORKFLOW_CONTRACT.md` §2; `TRIP_FINANCIAL_CONTINUATION_AND_RECOVERY_CONTRACT.md`; odometer contract. | Work/Shift command validator and coordinator own transition gates; `packages/application/src/trip-financial-service.ts` owns durable Fare obligation; `DriverWorkflowPanel.tsx` renders end-shift and financial states. | `tests/driver-workflow-fare-after-shift-end.test.ts` explicitly ends shift with pending Fare, submits ₹0 Fare later, and asserts Work remains idle with no new event; `tests/trip-financial-continuation-recovery.test.ts`; Android `DriverWorkflowV2Test.kt` and overlay presentation tests. | Distinct Fare-vs-fee policy has direct browser integration evidence. Need current-head Android negative gate matrix and interruption/reopen proof to close the complete cross-surface requirement. |
| WPR-0008 | At 04:00 Asia/Kolkata, durably mark a due boundary; do not silently end/start shifts; wait for active ride/Fare, pickup cancellation/fee and shared odometer confirmation; commit one idempotent `shift_rotate`; do not capture GPS for the system rotation. Authority: `DRIVER_WORKFLOW_CONTRACT.md` §2; `WORK_SHIFT_ODOMETER_AND_DAILY_DISTANCE_CONTRACT.md`; `LOCATION_AND_STATE_TIMING_CONTRACT.md`; `contracts/work-distance-rules-v1.json`. | Work/Shift rotation coordinator and odometer rule implementation own boundary; browser persistence/outbox in Work/Shift repository and Android Room equivalents; Timeline enrichment explicitly excludes new rotation events without GPS. | `tests/work-shift-rotate-logbook-integration.test.ts` covers real Dexie outbox replay through Maintenance/Log Book after acknowledgement loss; Android rotation/Room workflow test family and shared work-distance fixture; `tests/timeline-enrichment-queue.test.ts` asserts no enrichment for a new rotation without GPS; `tests/timeline-event-display.test.ts` distinguishes GPS-not-required. | Core boundary and downstream integration mapping exists. Complete clock-change, delayed-start/reboot, all financial deferrals and browser/Room idempotency evidence still needs cross-matrix reconciliation. |
| WPR-0009 | Six user-triggered events (shift start/end, trip creation, Start Ride, End Ride, cancellation) each require event-scoped GPS evidence with ≤50m accuracy and ≤30s age against original transition time; evidence is an independent durable sidecar and never gates/rolls back a valid business transition. `shift_rotate` is not a new GPS event. Authority: `LOCATION_AND_STATE_TIMING_CONTRACT.md`; `DRIVER_WORKFLOW_CONTRACT.md`; location evidence domain policy. | `packages/domain/src/location-evidence` validates event-bound evidence; Work/Shift command pipeline persists independent evidence; `packages/features/timeline/application/timeline-enrichment-queue.ts` reads event/evidence sidecar and does not mutate original Work event. Android native capture/worker and Room evidence repository are separate platform owner paths. | `tests/location-evidence.test.ts` covers exact 50m/30s boundaries, over-limit accuracy/age, future time, invalid coordinates/provider and pending→verified; `tests/timeline-enrichment-queue.test.ts`; Android `DriverWorkflowGpsEvidenceTest.kt`, `DriverLocationCaptureWorkerAcceptanceTest.kt`, `DriverOverlayWorkflowAcceptanceTest.kt`. | Policy and multiple automated paths mapped. Need verify all six trigger identities, the 12-attempt/10-second bounded retry contract, exact failure reasons, permission/reboot and no duplicate event/outbox on current head. |
| WPR-0010 | Reverse geocoding is optional enrichment after GPS evidence; durable/idempotent queue and bounded retries use server-side proxy; provider/network failure cannot block event commit, mutate original GPS/business facts or be misrepresented as missing GPS evidence. Fuel enrichment remains purchase-scoped and separate. Authority: `LOCATION_AND_STATE_TIMING_CONTRACT.md`; `FUEL_ENTRY_AND_BUSINESS_EXPENSE_CALCULATION_CONTRACT.md`; Timeline owner contract; geocoder service contract. | `packages/features/timeline/application/timeline-enrichment-queue.ts`, `timeline-reverse-geocoding.ts`, Fuel location queue; `services/geocoder/src/index.ts` is the provider proxy. | `tests/timeline-enrichment-queue.test.ts`, `tests/timeline-enrichment-reconciliation.test.ts`, `tests/timeline-reverse-geocoding.test.ts`, `tests/fuel-location-evidence.test.ts`; Android `TimelineEnrichmentStoreTest.kt`; `services/geocoder/index.test.ts`. | Durable queue, proxy, source immutability and Fuel-scoped queue have test mapping. Current Timeline rendered status distinctions, provider retry exhaustion/recovery and live provider availability must be separately verified; CI production geocoder gate is automated evidence only. |

**WP-05…WP-10 reverse-map notes**
- The inspected tests are named production-relevant tests, but this documentation pass did not execute them. Their presence is not a current-pass claim.
- The register currently contains 10 provisional focused-slice IDs (WPR-0001…WPR-0010), not 10 as a final whole-product requirement count. Compound acceptance obligations still need splitting where distinct outcomes/failure modes require separate stable IDs.
- Do not duplicate existing matrix rows. During deduplication, record the existing matrix ID(s) beside the canonical WPR ID and retain each matrix's own scope/history. If one existing row contains multiple independently verifiable outcomes, split only in the canonical register and cross-reference the original row; do not rewrite historical evidence.
- WP-05…WP-10 are not closed by green CI alone. Exact-head workflow status, UI-visible acceptance, interruption/recovery, platform distinctions and any external/manual gates remain separate evidence dimensions.


### 12.6 Atomic traceability continuation — WP-11 to WP-15 — 2026-12-09

The following entries map the next five owner checklist areas. They are provisional canonical IDs pending complete deduplication against existing matrix identifiers. The visible-control inventory and form inventory are existing evidence sources and must not be replaced by this table.

| Provisional atomic ID | Distinct acceptance obligation and authority | Production owner/path inspected | Existing test/evidence mapping | Current classification / remaining proof |
|---|---|---|---|---|
| WPR-0011 | PWA and overlay swipe/action controls must preserve the versioned state→action mapping, one action per gesture, reset/cancel, pending/disabled feedback and accessible interaction; every visible control must have a real effect and truthful feedback. Authority: `DRIVER_WORKFLOW_CONTRACT.md`; `contracts/driver-swipe-presentation-v1.json`; `FORM_ARCHITECTURE_AND_BEHAVIOUR_CONTRACT.md`; `APPLICATION_WIDE_VISIBLE_CONTROL_INVENTORY_AND_FEEDBACK_MAP.md`. | `packages/features/work/presentation/DriverWorkflowPanel.tsx`, `SwipeActionBar` and `driver-swipe-action.ts`; native overlay presentation/action adapter. | `driver-workflow-browser-acceptance.mjs`; `DriverOverlayWorkflowAcceptanceTest.kt`; `DriverWorkflowCrossSurfaceEventParityTest.kt`; form definition inventory/conformance tests; visible-control inventory maps each surface/action to acceptance harness. | Existing browser and native overlay evidence mapped, but the inventory itself explicitly says A15 is partially evidenced/not closed at its 2026-12-04 baseline. Current exact-head complete control-by-control production-composed proof remains open; do not claim all visible controls accepted. |
| WPR-0012 | Native overlay is optional and user-enabled; its permission/lifecycle/visibility must project durable Work state, survive service/WebView recreation and restore/minimize, must not own shifts or block PWA/GPS/business transitions when unavailable. Authority: `DRIVER_OVERLAY_CONTRACT.md`; Android Native, Runtime Capability/Bridge, Application Lifecycle and Platform Acceptance contracts. | Android overlay service, `DriverOverlayServicePresentationTest.kt`, `DriverOverlayServiceRecoveryPresentationTest.kt`, `DriverOverlayService` recovery/permission path; PWA remains shift start/end owner. | `DriverOverlayWorkflowAcceptanceTest.kt`, `DriverOverlayServicePresentationTest.kt`, `DriverOverlayServiceRecoveryPresentationTest.kt`, `OverlayBootRestartPolicyTest.kt`, `DriverWorkflowCrossSurfaceEventParityTest.kt`. | Service recreation, minimize/restore and overlay action paths have automated evidence. Contract also documents Android foreground-service location permission coupling; overlay can be unavailable if location permission denied, while PWA must remain usable. Full OEM/API-level physical-device matrix and proof that overlay unavailability never blocks PWA remain external/manual acceptance gates. |
| WPR-0013 | Fuel form is available independent of shift state; uses shared versioned form working copy; submission commits immutable purchase facts offline first; GPS is triggered only by Submit, independently and asynchronously; Fuel GPS and locality enrichment remain purchase-scoped. Authority: `FUEL_ENTRY_AND_BUSINESS_EXPENSE_CALCULATION_CONTRACT.md`; Form contract; Location/Time contract; Offline/Parity addendum. | `apps/web/src/ui/FuelEntryPanel.tsx` uses shared form runtime; Timeline `FuelLocationEvidenceQueue` and `TimelineEnrichmentQueue` handle purchase-scoped evidence/enrichment; Android Fuel capture worker and Room persistence. | `tests/business-expense-form-submission.test.ts`, `tests/fuel-location-evidence.test.ts`, `tests/shared-form-runtime-recovery.test.ts`; Android `FuelLocationCapturePolicyTest.kt`, `TimelineEnrichmentStoreTest.kt`; `fuel-entry-browser-acceptance.mjs`. | Purchase, shared form and Fuel-specific evidence queues have test mapping. Need verify the rendered current-head Fuel status/driver feedback and retry exhaustion/restart behaviour across both runtimes; historical Fuel maturation/backfill has its own merged PR #116 implementation record and must not be described as unstarted. |
| WPR-0014 | Offline, navigation, background/close, WebView recreation, process death and supported reboot recovery must preserve authoritative business facts, pending intents, drafts, queues and truthful failure states without duplicate business actions; no unconditional OS execution promise. Authority: Offline/Parity addendum; Transaction and Recovery; Application/PWA Lifecycle; Android Native; Form; Dropbox Backup contracts. | Browser IndexedDB repositories and shared form runtime; Android Room repositories, native durable intent journal/WorkManager; Timeline and Fuel durable enrichment queues. | `tests/shared-form-runtime-recovery.test.ts`, `tests/shared-form-dexie-recovery.test.ts`, `tests/trip-financial-continuation-recovery.test.ts`, `tests/timeline-enrichment-reconciliation.test.ts`; Android `DriverWorkflowGpsEvidenceTest.kt`, `DriverLocationCaptureWorkerAcceptanceTest.kt`, overlay recovery tests; backup/restore suites. | Multiple component-specific recovery paths are evidenced. A single complete interruption matrix across all workflow stages, every form and all supported lifecycle boundaries is not yet demonstrated. Android force-stop/OEM scheduling limits must remain explicit; no test should claim guaranteed execution under OS/user force-stop. |
| WPR-0015 | Corrections must be append-only/auditable, preserve original source facts and immutable Work/GPS/odometer/identity lineage, validate actor/field authority and project corrected values consistently downstream. Authority: `FORGIVING_DATA_ENTRY_AND_HISTORICAL_CORRECTION_CONTRACT.md`, feature owner contracts, Transaction/Recovery and relevant calculation/source contracts. | Feature-owned correction services including `packages/application/src/trip-financial-correction-service.ts`, `historical-trip-backfill-correction-service.ts` and source-specific Compliance/Finance/Fuel/Maintenance correction services; downstream adapters project correction chains. | `tests/trip-financial-correction-service.test.ts`, `tests/historical-trip-backfill-correction-service.test.ts`, plus feature-specific correction tests and calculation downstream read-model tests. | Trip financial and historical trip append-only correction paths have direct evidence. Complete all-feature correction inventory, actor/field permission matrix, correction-chain backup/restore and downstream recalculation/snapshot consistency remain to be reconciled. |

**WP-11…WP-15 reverse-map notes**
- The 2026-12-04 Visible Control Inventory explicitly reports A15 as partially evidenced/not closed; this is a baseline-qualified finding and requires a current-head rerun/inspection before changing its status.
- Fuel historical maturation/backfill is not an untouched deferral: Documentation Catalog identifies automated backfill as implemented in merged PR #116; physical-device acceptance remains separate. Reconcile its detailed acceptance record and exact merged head before assigning final status.
- The Offline/Parity addendum is owner-approved and supersedes older conflicting network wording. Do not reintroduce removed app-level Internet Access master toggles or Timeline opt-in.
- No tests were executed in this documentation pass. Test paths are mappings to inspect/run under an authorized verification batch, not current pass claims.


### 12.7 Atomic traceability continuation — WP-16 to WP-19 — 2026-12-09

| Provisional atomic ID | Distinct acceptance obligation and authority | Production owner/path inspected | Existing test/evidence mapping | Current classification / remaining proof |
|---|---|---|---|---|
| WPR-0016 | Timeline, reports and downstream calculations must consume canonical source-owned events/projections with operational-date allocation, immutable provenance, correction references, completeness and consistent snapshots; no consumer may reconstruct another feature's business truth. Authority: `CENTRAL_ENGINES_AND_END_TO_END_DATA_FLOW_CONTRACT.md`; Work/Shift, Maintenance, Fuel/Expense, Finance, Compliance, Breakeven/Driver Target and Performance owner contracts. | Work/Shift owns daily business distance; source-specific adapters and application services compose trip financials, fuel, maintenance, Finance/Compliance and performance outputs. Timeline uses `packages/features/timeline`; calculation adapters live under `packages/application/src`. | `tests/work-shift-rotate-logbook-integration.test.ts`, `tests/trip-financial-downstream-read-models.test.ts`, `tests/performance-calculation-driver-target-service.test.ts`, `tests/performance-readiness-source-failures.test.ts`, `tests/business-start-date-cost-allocation.test.ts`, Performance parity tests. | Multiple source→consumer paths have direct tests. Full reverse map of every engine output to every consumer, provenance/snapshot consistency and all correction-triggered downstream refreshes remains open. |
| WPR-0017 | Browser IndexedDB and Android Room remain distinct authoritative stores for their runtime; migrations, transactions, idempotency, backup/restore and recovery preserve source identity, revisions, references and checksums; cross-runtime comparison proves semantic parity without pretending stores share one transaction. Authority: Local Persistence, Persistence Schema, Transaction/Recovery, Dropbox Backup, Platform Acceptance and Offline/Parity addendum. | `packages/storage-browser` IndexedDB/Dexie adapters; `android/app` Room repositories and migration chain; browser/native backup participants and restore validators. | `tests/performance-room-parity.test.ts`, `tests/completed-trip-financials-backup-restore.test.ts`, `tests/backup-location-evidence.test.ts`, `tests/historical-trip-backfill-backup.test.ts`; Android Room migration, encrypted backup/restore and cross-runtime acceptance suites. | CI run on prior exact head included cross-platform encrypted backup/restore gate; dedicated browser/Room and feature backup tests are mapped. Need latest documentation-head CI rerun and full schema migration/restore inventory, including interrupted restore, populated data, correction chains and user-run Dropbox account acceptance. |
| WPR-0018 | Accessibility, diagnostics, security, localisation, performance and failure feedback must meet their owner contracts; controls/permission/provider failures must be distinguishable and recoverable; secrets and private business records must not leak. Authority: Security/Compatibility, UI/UX Shell, Form, Android Native/Device Readiness, Platform Acceptance, visible-control inventory and diagnostics contracts. | Shared shell/form components, Android runtime capability/permission services, diagnostics and geocoder proxy/security boundary. | Visible-control accessible-name harness and browser acceptance suites; form conformance tests; architecture/security CI; Android device-readiness and overlay presentation test families; `services/geocoder/index.test.ts`. | The relevant test families and CI gates exist, but complete field-level accessibility, TalkBack/keyboard/focus, API/OEM, privacy/logging and performance acceptance is not certified by a green CI result. Must reconcile each owner contract's concrete acceptance rows. |
| WPR-0019 | Layer, application composition, feature, extension, component and presentation boundaries must be independently owned, replaceable and testable; dependency direction and public contracts must be enforced without duplicate business ownership or persistence. Authority: Architecture Foundation, Feature Module, Feature Extension/Lifecycle, Shared Foundation Enforcement, UI/UX Shell, Central Engines and Repository-Wide Architecture Gap Register. | Core/domain/application/features/storage/platform/presentation composition roots and architecture enforcement scripts/workflows. | Architecture CI gate and existing architecture boundary/conformance suites; `REPOSITORY_WIDE_ARCHITECTURE_FOUNDATION_GAP_REGISTER.md` G-01…G-08; `PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md` (16 distinct groups). | Architecture CI passed on prior code head but does not itself prove every boundary. G-01…G-08 and the 16 Phase 4B groups remain separate evidence families; inspect each concrete dependency edge and closure proof before claiming independence. |

**WP-16…WP-19 reverse-map notes**
- These are broad checklist headings that must be decomposed further wherever a source contract contains independently testable obligations. The four rows above are navigation anchors, not permission to treat each heading as one indivisible acceptance test.
- Keep the Operating Breakeven and Full-Cost Breakeven outputs distinct. Paid challans remain excluded from Operating Breakeven and included in Full-Cost Breakeven; a challan-only read failure must not withhold otherwise complete Operating Breakeven. Shared prerequisites can block both. Driver Target uses the actual Full-Cost Breakeven and the fixed monthly surplus rule.
- Preserve the Finance Loan Payment Workflow owner ratification dated 2026-11-22. Do not regress to stale pre-ratification wording.
- Fuel historical maturation/backfill implementation is recorded under merged PR #116; do not count its implementation as deferred. Keep any still-open physical-device or external acceptance separate.
- No tests were executed in this documentation pass. Existing test names/CI workflows are evidence candidates until fetched at the current head and their actual assertions, environment and outcomes are recorded.


### 12.8 Existing matrix-ID crosswalk — first-pass deduplication map — 2026-12-09

This crosswalk maps existing identifiers to the provisional canonical WPR rows. It is deliberately many-to-many: an A/G/group row may cover several atomic requirements, and one WPR may be evidenced by several source-specific rows. The original matrix row, wording, baseline and status remain unchanged. This is a **first-pass crosswalk**, not final reverse closure.

**Application-wide A-series (18 stable rows)**

| Existing ID | Existing row subject | Canonical WPR mapping |
|---|---|---|
| A01 | Initial Admin operating configuration | WPR-0001; additional WP-01 setup requirements to be atomized |
| A02 | Work shift and trip lifecycle | WPR-0003, WPR-0005, WPR-0007, WPR-0008, WPR-0009 |
| A03 | 04:00 boundary, odometer allocation and Maintenance accrual | WPR-0002, WPR-0008, WPR-0016 |
| A04 | Fuel form, draft, offline submit and fuel interval | WPR-0013, WPR-0014, WPR-0010, WPR-0016 |
| A05 | Compliance create, renewal, overlap and correction | WPR-0015, WPR-0016, WPR-0017 |
| A06 | Loan, EMI payment/reversal, prepayment and settlement | WPR-0015, WPR-0016, WPR-0017 |
| A07 | Platform Fees, Challans and Miscellaneous Expenses | WPR-0015, WPR-0016 |
| A08 | Maintenance visits, expenses, rates, corrections and accruals | WPR-0015, WPR-0016 |
| A09 | Performance outputs and provenance | WPR-0016, WPR-0017 |
| A10 | PWA ↔ native overlay Work parity | WPR-0003, WPR-0004, WPR-0012, WPR-0017 |
| A11 | Timeline rendered controls and read behaviour | WPR-0010, WPR-0011, WPR-0016 |
| A12 | All 19 form definitions and field-level conformance | WPR-0002, WPR-0005, WPR-0006, WPR-0011, WPR-0013, WPR-0014 |
| A13 | Deterministic populated backup/restore and post-restore calculation | WPR-0014, WPR-0015, WPR-0016, WPR-0017 |
| A14 | Dependency security gate and reproducible install | WPR-0018, WPR-0019 |
| A15 | Full visible-control inventory and feedback/failure semantics | WPR-0011, WPR-0012, WPR-0013, WPR-0018 |
| A16 | Physical phone/OEM lifecycle and device-specific acceptance | WPR-0012, WPR-0014, WPR-0018; manual gate |
| A17 | Live Dropbox account integration | WPR-0017; external/manual gate |
| A18 | Live geocoding provider/network acceptance | WPR-0010, WPR-0013; external/manual gate |

A-series status caution: A04/A11/A12/A14 rows have later additive evidence/status updates in the same matrix than their original Phase A baseline. A15 is explicitly partially evidenced/not closed in the 2026-12-04 current section. A16-A18 are external/manual gates, not automated CI passes. Use the latest dated section in that matrix, not the first table row, when determining its latest historical disposition; still revalidate exact current head before promoting any status.

**Repository architecture gap IDs**

| Existing ID family | Subject range / scope | Canonical WPR mapping | Deduplication treatment |
|---|---|---|---|
| G-01…G-08 | Work ownership/presentation, composition, Performance presentation, bootstrap, shell/overlay, feature code placement, Trip Financial composition, feature presentation typing | WPR-0001, WPR-0004, WPR-0011, WPR-0012, WPR-0019 | Preserve all eight separate architecture findings; inspect current source before changing status |
| G-09…G-12 | Architecture enforcement, feature/backup registry, recovery matrix, diagnostics/privacy | WPR-0014, WPR-0017, WPR-0018, WPR-0019 | Preserve each gap and its own evidence boundary |
| G-13…G-18 | Finance manifest parity, manifest metadata, validator parity, complete restore, restore transaction portability, populated cross-feature/correction-chain round-trip | WPR-0015, WPR-0017 | These are six distinct backup/restore gaps; do not collapse into one generic backup row |
| G-19…G-21 | Maintenance, Business Expense, Compliance correction/provenance and dependency closure | WPR-0015, WPR-0016, WPR-0017 | Retain feature-specific source ownership and downstream projection obligations |
| G-22 | Driver assignment history to Vehicle referential integrity | WPR-0001, WPR-0017 | Keep identity/assignment integrity distinct from general backup coverage |
| G-23 | Performance source/recovery/correction provenance | WPR-0015, WPR-0016, WPR-0017 | Preserve source/recovery lineage as a distinct gap |
| G-24 | Work intents/outbox and Log Book integrated event-history recovery | WPR-0008, WPR-0009, WPR-0014, WPR-0016, WPR-0017 | Keep event history, sidecar, outbox and restore obligations separately traceable |

The architecture register contains later dated addenda and gap references beyond G-24; this crosswalk covers only the stable G-01…G-24 IDs confirmed in its titled gap sections. Any later numbered gap must be added after inspecting its exact title, source section and current status. The many dated subheadings (9.34 onward) are not themselves G IDs.

**Phase 4B Shared Foundation Conformance Matrix — 16 groups**

| Group | Scope | Canonical WPR mapping |
|---|---|---|
| 1 | Authoritative store and boundary | WPR-0017, WPR-0019 |
| 2 | Atomic durability | WPR-0005, WPR-0006, WPR-0007, WPR-0008, WPR-0014, WPR-0017 |
| 3 | Idempotency, stale revisions and concurrency | WPR-0005, WPR-0006, WPR-0008, WPR-0009, WPR-0014, WPR-0017 |
| 4 | Startup, resume and interruption | WPR-0002, WPR-0012, WPR-0013, WPR-0014, WPR-0017 |
| 5 | Event-scoped GPS | WPR-0009, WPR-0010, WPR-0013 |
| 6 | UTC time and 04:00 operational date | WPR-0002, WPR-0008, WPR-0016 |
| 7 | Offline-first and network gateway | WPR-0009, WPR-0010, WPR-0013, WPR-0014, WPR-0017 |
| 8 | PWA/native overlay parity | WPR-0003, WPR-0004, WPR-0012, WPR-0017 |
| 9 | Feature registration and compatibility | WPR-0017, WPR-0019 |
| 10 | Backup participant discovery and safe restore | WPR-0014, WPR-0015, WPR-0017 |
| 11 | Diagnostics privacy and non-interference | WPR-0018 |
| 12 | TS/Kotlin architecture enforcement | WPR-0019 |
| 13 | Migration and backup compatibility | WPR-0014, WPR-0017 |
| 14 | Full required regression | All applicable WPR rows; release evidence gate, not a separate product behaviour |
| 15 | Native overlay ergonomics and parity | WPR-0011, WPR-0012, WPR-0018 |
| 16 | Form schema, lifecycle and cross-runtime conformance | WPR-0002, WPR-0005, WPR-0006, WPR-0011, WPR-0013, WPR-0014, WPR-0017 |

Phase 4B Gap Register Groups 1–16 align to the matrix groups above. Keep its batch status and execution sequencing as a separate workstream control; the group number is not a new WPR requirement ID.

**PR #99 evidence matrix / execution-plan families**
- B0/B0a/B0b are source/entry-path and audit backlogs; map to whichever WPR rows their individual named findings affect. They are not 3 independent product requirements.
- B1 covers Driver Workflow persistence/lifecycle and maps primarily to WPR-0001…WPR-0009 and WPR-0014.
- B2 covers browser/Android data and backup coverage and maps primarily to WPR-0014, WPR-0015, WPR-0017.
- B3/B4/B5/B6 are stage/batch execution and evidence sequencing labels in the PR #99 workstream. They are not atomic product IDs; link their individual acceptance rows to WPR-0015…WPR-0019 as applicable and preserve each exact historical SHA/run.
- G-13…G-24 are already mapped above. PR #99's repeated references to those same G IDs are cross-references, not new gap instances.

**Other retained evidence families**
- `DRIVER_WORKFLOW_CONTRACT_RECONCILIATION.md`: sections 1–16 map to WPR-0001…WPR-0010, WPR-0014 and WPR-0015; its sections are reconciliation findings, not a competing requirement ID series.
- `FORM_CONFORMANCE_AUDIT.md`: form inventory/recovery findings map to WPR-0002, WPR-0005, WPR-0006, WPR-0011, WPR-0013 and WPR-0014; retain per-form IDs from the canonical form registry when adding the complete 19-form matrix.
- `BUSINESS_EVENT_RELIABILITY_AUDIT.md` and `RELIABILITY_AUDIT.md`: source/event/GPS/actor/recovery rows map to WPR-0001…WPR-0015 and WPR-0017; they are historical audit evidence unless re-run on current head.
- `CALCULATION_IMPLEMENTATION_TRACEABILITY.md` and central-engine/calculation audits: map source-read, Operating/Full-Cost, Fuel maturation, Driver Target, provenance and Performance requirements to WPR-0015…WPR-0017. Preserve their phase/PR and formula-specific evidence; do not count phase headings as separate requirements.
- Historical Phase 2/Phase 3 and PR/stage reports are baseline evidence, not current requirement authorities. Map their retained obligations to WPR rows; never count historical status lines as current acceptance.

**Deduplication limitation:** This pass has mapped the stable A01–A18, G-01–G-24 and Phase 4B Groups 1–16 identifiers. It has not yet completed row-by-row reconciliation of every sub-row and numbered finding in the 471-line A matrix, 1,091-line architecture register, 185-line Phase 4B matrix, 123-line Phase 4B gap register, 1,024-line PR #99 matrix, or the remaining owner-specific audits. Therefore no final deduplicated atomic requirement total is published here.


### 12.9 Canonical form inventory and reverse test mapping — 2026-12-09

The current production registry `packages/application/src/form-definition-inventory.ts` composes 14 Admin form definitions with Performance, pre-business cost, Fuel and the two Work/Trip financial forms. `tests/form-definition-inventory.test.ts` asserts exactly 19 unique, versioned definitions. The exact current IDs are:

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
17. `work.fuel-entry`
18. `work.trip-completed-financials`
19. `work.trip-cancellation-fee`

**Shared form foundation reverse map**
- Definition inventory and generic field validation: `packages/application/src/form-definition-inventory.ts`, `packages/application/src/shared-form-runtime.ts`, `tests/form-definition-inventory.test.ts`.
- Generic per-field valid/invalid/required/max-length and runtime lifecycle over all 19 definitions: `tests/form-definition-conformance.test.ts`.
- Persistent browser working-copy reopen using Dexie record repository: second conformance case in `tests/form-definition-conformance.test.ts`.
- Commit failure, retained pending intent and retry after runtime recreation: `tests/shared-form-runtime-recovery.test.ts`, `tests/shared-form-runtime-failure.test.ts`.
- Driver financial form-to-workflow gates: `packages/features/work` form gate and `tests/driver-form-workflow-gate.test.ts`.
- Visible-control names and current family-level rendered evidence: `scripts/assert-visible-controls.mjs` and `docs/APPLICATION_WIDE_VISIBLE_CONTROL_INVENTORY_AND_FEEDBACK_MAP.md`.

**Limits of this mapping**
- The generic 19-form loop proves shared field schema and generic working-copy mechanics against the form definitions. It does not prove every feature's authoritative business validator, actual production submission handler, durable source record, error feedback, duplicate-submit handling, edit/correction path, backup participation or native Android presentation.
- The form conformance test's first in-memory runtime loop is not durable persistence evidence; its separate Dexie test proves browser persistence/reopen for the generic shared repository path.
- The visible-control helper checks accessible names in the rendered states where called; it does not prove the action works, all disabled/pending/failure states are visible, keyboard/assistive behaviour is complete, or every screen/control was traversed.
- Phase 4B Group 16 independently requires per-form native presentation, draft reopen, Save/Submit action, authoritative Room owner and browser/native parity. Its explicit loan-settlement gap must remain open until a current-head native acceptance path proves it.
- Therefore A12's generic form-field/lifecycle subclaim can be reported as automated evidence, but whole-form production conformance and native parity are not closed.

**Current PR #126 CI scheduling**
- On head `96be1c4c035839b1f691d1db90ff432fdc2fe800`, GitHub Actions has started Sam Travels CI run #48173922014 and Android driver GPS acceptance run #48173921458. At the time this checkpoint was written both were still running/pending; no result is claimed yet.
- The prior six-gate green result on `8edc9cc455dc26deb3d098b6867dc6101d8df8d3` remains valid only for that exact earlier head. The new run must be checked job-by-job on the latest frozen head after documentation updates stop.


### 12.10 Atomic decomposition — Driver/Work/Trip/GPS/financial workflow — 2026-12-09

The following child IDs split the broad WP-01…WP-10 navigation anchors into separately verifiable outcomes. The earlier WPR-0001…WPR-0010 rows remain parent coverage anchors; they are not additional acceptance outcomes when calculating deduplicated totals. These child IDs are provisional until all source-specific matrices are reconciled.

| Atomic ID | Independently verifiable requirement and exact authority | Production owner/path | Tests and assertion actually inspected | Evidence status / remaining condition |
|---|---|---|---|---|
| WPR-0020 | Before enabling Start Shift, validate one active Driver, one active Vehicle and valid operating compatibility context; missing/ambiguous context fails closed with actionable, specific feedback. No Admin identity/PIN or manual driver/vehicle picker. Authorities: Driver Workflow §1; Single-Car/Single-Driver §§5,7; Device Readiness contract. | `packages/domain/src/driver-workflow.ts` `resolveDriverContextV1`; `packages/application/src/driver-workflow-service.ts`; `apps/web/src/main.tsx` `ensureSingleOperatorSetup`; `apps/web/src/ui/DeviceReadinessPrompt.tsx`; `DriverWorkflowPanel.tsx`. | `tests/driver-workflow.test.ts`: resolves one active selected driver/assignment/vehicle; rejects missing driver; rejects locked selection; `tests/driver-workflow-v2.test.ts`: missing Work Driver selection does not advance shift or write event. Browser rendered setup path exists in Admin/driver workflow acceptance scripts; the readiness UI itself still needs a targeted rendered failure-state assertion. | Domain fail-closed evidence inspected. Open: browser setup silently returns when active counts are not one; verify exact visible missing/duplicate feedback and ambiguous vehicle/assignment branches. Single-Car contract says compatibility assignment must be auto-established, not a user-facing setup prerequisite; reconcile with Driver Workflow's valid active compatibility-assignment check in implementation. |
| WPR-0021 | Shift-start odometer is required and confirmed before shift start; first-ever field is blank, later field prefills prior confirmed end, lower readings are rejected, and higher start reading is separately classified as personal km. Authority: Driver Workflow §4; Operational Truth §2.1; Work/Shift Odometer contract. | Work/Shift domain command validator and odometer projection; `DriverWorkflowPanel.tsx`; browser IndexedDB and Android Room repositories. | `tests/driver-workflow-v2.test.ts`: chains confirmed readings, rejects rollback and aggregates multiple shifts; `tests/driver-workflow-parity.test.ts`: inter-shift gap is personal distance; shared work-distance fixture tests. | Calculation/commit path mapped. Open: exact rendered first-shift blank, prefill, edit preview, lower-reading message and lifecycle-persistent unsubmitted draft. |
| WPR-0022 | Shift-end odometer is required before manual End Shift; business km is shift-end minus confirmed shift-start, never GPS/route estimate; latest saved reading remains visible and unsaved values are not presented as confirmed. Authority: Driver Workflow §4; Operational Truth §2.1; Work/Shift Odometer contract. | Work/Shift command validator/projection; `DriverWorkflowPanel.tsx`; Work/Shift persistence adapters. | `tests/driver-workflow-v2.test.ts` odometer-chain/distance assertions; `tests/driver-workflow-parity.test.ts` shared fixture verifies personal/business split and daily totals. | Core arithmetic/transition evidence mapped. Open: full rendered visibility and invalid/missing shift-end interaction on both surfaces; draft persistence separately tracked in WPR-0023. |
| WPR-0023 | Unsubmitted shift-start, shift-end and 04:00 odometer drafts survive supported navigation, backgrounding, WebView recreation and restart; they remain drafts, not committed odometer facts. Authority: Work/Shift Odometer draft lifecycle; Form Architecture §§ lifecycle/working copy; Transaction/Recovery. | `packages/features/work/presentation/DriverWorkflowPanel.tsx` currently holds these fields in component-local React state; unlike shared form runtime. | No test inspected proves these three odometer drafts survive interruption. Generic form runtime recovery tests do not cover these fields. | <badge color="danger">Confirmed implementation gap</badge> Local component state is reset on projection changes; must implement shared durable working-copy only in an authorized implementation slice, then test each lifecycle boundary. |
| WPR-0024 | A 04:00 Asia/Kolkata boundary is durably marked due, retains continuous Online state and waits for safe driver confirmation; it never silently creates Offline/Online transitions. Authority: Driver Workflow §§2,7; Location/Time §04:00; Operational Truth §2.2. | Work/Shift boundary coordinator and command validator; `packages/domain/src/driver-workflow.ts` `nextOperationalBoundaryAt/isOperationalBoundaryPending`; `DriverWorkflowPanel.tsx`. | `tests/driver-workflow-v2.test.ts`: exact 04:00 operational date, invalid boundary rejected, active-trip rotation deferred, rotation after trip/Fare closeout. | Automated boundary logic mapped. Open: rendered prompt visibility, delayed-start/reboot and clock-change UI acceptance. |
| WPR-0025 | A confirmed 04:00 rotation uses one shared odometer value to close outgoing/start incoming shift atomically, once only; no GPS evidence is created for new `shift_rotate`; no duplicate daily contribution. Authority: Driver Workflow §2; Operational Truth §2.2; Transaction/Recovery; Location/Time §04:00. | Work/Shift rotation command/repository; daily distance projection; Timeline event projection. | `tests/driver-workflow-rotation.test.ts`: exactly one rotation, same context, daily contribution, no GPS evidence; `tests/driver-workflow-v2.test.ts`: rotation after trip/Fare closeout and no GPS sidecar. | Automated browser/domain proof mapped. Android Room rotation parity/reboot evidence still needs assertion-level review. |
| WPR-0026 | 04:00 rotation is deferred while pickup approach is unresolved until cancellation fee submission, and while ride is active until End Ride and Fare save; block new trip and manual End Shift until boundary confirmation. Authority: Driver Workflow §2 and §7; Trip-Financial Continuation. | `packages/features/work/application/driver-form-workflow-gate.ts`; Work/Shift coordinator and financial obligations. | `tests/driver-workflow-v2.test.ts`: active trip deferral, pending Fare blocks trip, pending Cancellation Fee blocks End Shift; `tests/driver-workflow-fare-after-shift-end.test.ts`: Fare may remain after End Shift. | Core domain gates mapped. Need rendered PWA/Android tests for each distinct pending state and 04:00 prompt ordering. |
| WPR-0027 | Manual End Shift is blocked by active ride or unresolved pickup Cancellation Fee; pending completed-trip Fare alone does not block End Shift/Offline and remains durable after shift end. Authority: Driver Workflow §2; Trip-Financial Continuation. | `driver-form-workflow-gate.ts`; `DriverWorkflowPanel.tsx`; Trip financial service. | `tests/driver-workflow-v2.test.ts`: distinct Fare/Cancellation Fee gate counts and rejected command has no intent; `tests/driver-workflow-fare-after-shift-end.test.ts`: shift stays idle after late ₹0 Fare submission and event list does not change. | Browser service/integration assertions inspected. Android overlay negative gate matrix remains to be reviewed. |
| WPR-0028 | A completed-trip Fare obligation blocks a new trip until submitted, but never auto-creates a trip or reopens an ended shift; only explicit Going-to-pickup swipe creates the next trip. Authority: Trip-Financial Continuation; Driver Workflow §5. | `driver-form-workflow-gate.ts`; `DriverWorkflowPanel.tsx`; `packages/application/src/trip-financial-service.ts`. | `tests/driver-workflow-v2.test.ts`: premature trip rejected with `trip_completed_financials_required`, no intent created; `tests/driver-workflow-fare-after-shift-end.test.ts`: Work remains idle and event list unchanged after late Fare submission. | Direct assertions mapped. Need rendered swipe/form transition on Android WebView as a distinct surface proof. |
| WPR-0029 | A pending Cancellation Fee blocks both next-trip creation and manual End Shift; fee is mandatory, explicit ₹0 is valid, and cancellation form has no Toll/Parking fields. Authority: Driver Workflow §§2,3,5; Trip-Financial Continuation. | `DriverWorkflowPanel.tsx`; `trip-financial-service.ts`; Android `DriverCancellationFeePanel.kt` and `DriverTripFinancialStore.kt`. | `tests/driver-workflow-v2.test.ts`: pending fee blocks shift end; cancellation obligation has no toll/parking; Android `DriverOverlayServicePresentationTest.kt` and recovery presentation test cover cancellation-fee flow. | Domain assertions and Android presentation test mapping exist. Need inspect exact Android assertions and rendered browser zero-fee/failure feedback before closure. |
| WPR-0030 | Trip creation is a manual `trip_create` into Going to pickup with immutable shift/Driver/assignment/Vehicle/operational-date snapshot; no GPS/motion/shift auto-trip and no pickup-arrival event. Authority: Driver Workflow §§3,7,3A; Operational Truth §3.1; Work Driver Trip Snapshot. | `packages/domain/src/driver-workflow.ts`; `packages/application/src/driver-workflow-service.ts`; `DriverWorkflowPanel.tsx`; Work/Trip snapshot service. | `tests/driver-workflow-v2.test.ts`: trip context snapshot and state; `tests/driver-workflow.test.ts`: exact immutable context shape, no identity mutation; browser acceptance `scripts/driver-workflow-browser-acceptance.mjs`. | Domain and browser rendered swipe mapping exists. Android WebView rendered swipe remains distinct from programmatic Capacitor API tests. |
| WPR-0031 | Start Ride is a separate explicit transition with its own timestamp/GPS event; closes pickup interval and starts ride interval; cannot be cancelled after Start Ride. Authority: Driver Workflow §§3,8; Location/Time required events. | Driver domain transition policy; Android `DriverTransitionPolicy.kt`; PWA `SwipeActionBar.tsx`. | `tests/driver-workflow-v2.test.ts` transition sequence and Android `DriverWorkflowV2Test.kt` distinct trip-create/Start Ride assertions; `DriverOverlayWorkflowAcceptanceTest.kt` native gestures. | Core transition evidence mapped. Exact PWA swipe inside Android WebView remains open (WPR-0004). |
| WPR-0032 | Cancel Ride is allowed only in pickup approach before Start Ride; creates distinct cancellation event/GPS sidecar, closes approach interval and leaves shift Online; no replacement trip is synthesized. Authority: Driver Workflow §3; Operational Truth §3.1; Location/Time. | Driver domain state machine; Android `DriverTransitionPolicy.kt` / `DriverWorkflowStore.kt`; PWA Work workflow. | `tests/driver-workflow-v2.test.ts` cancellation obligations/gate assertions; Android `DriverWorkflowV2Test.kt`, `DriverOverlayWorkflowAcceptanceTest.kt`; `tests/location-evidence.test.ts`. | Domain and native overlay test paths mapped; review actual assertions for cancellation-after-start rejection and no auto-trip, and rendered PWA cancellation/fee flow. |
| WPR-0033 | End Ride commits a distinct terminal event, closes ride duration and returns Work to shift-active; required Fare form is presented only after durable End Ride; Fare pending survives navigation/restart and does not imply financial finalization. Authority: Driver Workflow §§3,5; Operational Truth §3.2. | Driver workflow service/state projection; `DriverWorkflowPanel.tsx`; Android `DriverTripFinancialPanel.kt` and financial store. | `tests/driver-workflow-v2.test.ts`: completed obligation links to End Ride event and is pending; Android `DriverOverlayServicePresentationTest.kt`; browser `scripts/driver-workflow-browser-acceptance.mjs`. | Service/domain and surface tests mapped. Need exact assertion review for every presentation/failure/recovery branch. |
| WPR-0034 | Completed Fare is required but explicit ₹0 is valid; Toll/Parking optional and each entered amount independently requires Driver/Customer payer; customer-paid pass-through amounts are excluded from driver earnings/expenses. Authority: Driver Workflow §5; Operational Truth §3.2; `contracts/trip-financial-facts-v1.json`. | `packages/application/src/trip-financial-service.ts`; shared trip financial facts/validation; `DriverWorkflowPanel.tsx`; Android `DriverFinancialAmountPolicy.kt`. | `tests/trip-financial-rules-parity.test.ts`: shared fixture checks completed fare/toll/parking and cancellation fee safe-integer paise; `tests/driver-workflow-fare-after-shift-end.test.ts`: ₹0 accepted; Android `DriverFinancialAmountPolicyTest.kt` and `DriverTripFinancialPanelPresentationTest.kt`. | Core amount rules and ₹0 browser integration assertion mapped. Need exact payer validation and calculated customer-charge/net-earnings assertions on both platforms. |
| WPR-0035 | Trip financial submissions are immutable source facts with stable idempotency; correction is a separate append-only, attributable, reasoned and revision-linked chain; no ordinary edit/delete after submission. Authority: Driver Workflow §5; Operational Truth §§3.2–3.3; Forgiving Data Entry §§4–9. | `packages/application/src/trip-financial-service.ts`; `trip-financial-correction-service.ts`; financial source-link contract; backup adapters. | `tests/trip-financial-service.test.ts`, `tests/trip-financial-correction-service.test.ts`, `tests/trip-financial-continuation-recovery.test.ts`, backup restore tests. | Service/recovery paths mapped; must inspect actor permission, stale revision, correction-chain restore and rendered correction UI. Driver Workflow §9 explicitly says correction presentation remains an acceptance gate. |
| WPR-0036 | Six GPS-required driver event types each get fresh event-bound evidence; validate ≤50m horizontal accuracy and ≤30s age relative to immutable original transition time; no continuous tracking or cross-event fix reuse. Authority: Location/Time §§1–5; Driver Workflow §8; Transaction/Recovery event-scoped GPS. | `packages/domain/src/location-evidence.ts`; `packages/domain/src/driver-workflow.ts`; `packages/application/src/driver-workflow-service.ts`; Android `DriverLocationCaptureWorker.kt`. | `tests/location-evidence.test.ts`: accepts exact 50m/30s boundary; rejects 50.1m, stale, future, invalid coordinates/provider; `tests/driver-workflow-gps-evidence.test.ts`: action recorded with pending evidence, independent failed evidence and recovery without duplicate event/outbox; Android `DriverWorkflowGpsEvidenceTest.kt`. | Strong domain/browser assertions inspected. Need all six event trigger identities and Android permission/reboot/rapid-action tests inspected individually; no claim of no-continuous-tracking until provider/worker assertions inspected. |
| WPR-0037 | Business event commits independently from GPS; UI distinguishes received, recorded and GPS pending/verified/failed; GPS failure cannot rollback or replay business action; evidence retry preserves event identity and only verifies inside original evidence window. Authority: Location/Time; Transaction/Recovery; Android Native. | `driver-workflow-service.ts`; `work-application-coordinator.ts`; Android `DriverWorkflowStore.kt`, `LocationEvidenceStore.kt`; Work panel. | `tests/driver-workflow-gps-evidence.test.ts`: action recorded while pending; inaccurate fix fails only sidecar; restart recovery verifies same event and asserts one event/outbox; Android `DriverWorkflowGpsEvidenceTest.kt` and `DriverWorkflowParityInterruptionTest.kt`. | Browser assertions directly inspected. Android assertion-level review and visible failure/retry rendering remain open. |
| WPR-0038 | Reverse geocoding is optional durable enrichment, separate from immutable GPS and business event; server proxy and network gateway only; bounded retries/cache/idempotency; provider failure never blocks local event/Fuel commit or rewrites coordinates. Authority: Location/Time; Network Access; Offline/Parity addendum; Fuel owner contract. | `packages/features/timeline/application/timeline-enrichment-queue.ts`; `timeline-reverse-geocoding.ts`; `fuel-location-evidence-queue.ts`; `services/geocoder/src/index.ts`. | `tests/timeline-enrichment-queue.test.ts`, `tests/timeline-enrichment-reconciliation.test.ts`, `tests/timeline-reverse-geocoding.test.ts`, `tests/fuel-location-evidence.test.ts`; Android `TimelineEnrichmentStoreTest.kt`; `services/geocoder/index.test.ts`. | Durable queue/proxy tests mapped. Need inspect actual retry caps/backoff and status projection assertions; current queue uses bounded batch and exponential retry, exact policy must be reconciled with owner contract before claiming bounded retry. |
| WPR-0039 | Shift, pickup and ride durations derive from immutable persisted UTC event instants; Asia/Kolkata clock formatting and 04:00 operational date survive background/restart/reboot; clock anomalies surface uncertainty rather than fabricate precision. Authority: Location/Time §durations/clock; Driver Workflow §§2–3,7. | Shared time utilities, Work/Shift projection and `DriverWorkflowPanel.tsx`; Android timer/state projection. | `tests/driver-workflow-v2.test.ts` exact 04:00 UTC/India boundary; `tests/driver-workflow-parity.test.ts` persisted restart; additional clock-integrity test families require source/test inventory. | Boundary date evidence mapped. Reboot, >24-hour duration, wall-clock jump, timezone change and rendered timer assertions not yet mapped to named passing tests. |

**Important authority reconciliation / unresolved decisions**
- Driver Workflow §1 requires one valid active compatibility assignment at shift start. Single-Car/Single-Driver §7 says no user-facing assignment workflow or assignment prerequisite should be introduced solely to connect the fixed pair; if a compatibility assignment remains, establish it automatically. Reconcile as an internal auto-established relationship, not a manual setup step. Verify both constraints; do not weaken either.
- Driver Workflow §9 leaves open whether a new shift may start while a prior completed-trip Fare remains pending after shift end. Existing implementation behaviour is not approval. Preserve current approved rule (Fare blocks next trip, not End Shift) and record shift-start decision as owner-decision-required if implementation/contract requires it.
- Driver Workflow §9 also leaves the downstream reallocation effect of controlled odometer corrections open. Preserve original readings and do not invent recalculation policy.
- Test names above are not evidence by themselves; the assertion summaries are based on inspected test bodies. No tests were run during this audit. The CI result for this head is tracked separately and must not be generalized beyond its completed jobs.


### 12.11 Atomic decomposition — forms, controls, overlay, Fuel and downstream views — 2026-12-09

These rows split the WP-11…WP-16 parent anchors. Parent WPR-0011…WPR-0016 are navigation/coverage anchors and must not be added to child requirement totals.

| Atomic ID | Independently verifiable requirement and authority | Production owner/path | Tests and assertions inspected | Evidence status / remaining condition |
|---|---|---|---|---|
| WPR-0040 | Every canonical form has a unique stable ID/version, owner, purpose, field definitions, unique field IDs, type, requiredness, validation and exactly one Save or Submit action. Form Architecture §§1–5; Admin Presentation §6. | packages/application/src/form-definition-inventory.ts; shared-form-runtime.ts; Admin/Work form definition modules. | tests/form-definition-inventory.test.ts asserts 19 unique IDs, positive versions, owner/purpose, one primary action, unique field IDs, options, requiredness, valid/invalid/max-length values. | Generic schema and field assertions inspected. Does not prove every feature's business validator or production submit handler. |
| WPR-0041 | Each form's working copy is automatically retained independently of authoritative Save/Submit, restored for the correct instance/revision after supported interruptions, and never shown as submitted merely because it was retained. Form Architecture §§4,6; Transaction/Recovery. | packages/application/src/shared-form-runtime.ts; record-form-working-copy-repository.ts; IndexedDB/Dexie and Room form repositories. | tests/form-definition-conformance.test.ts loops all 19 forms, restores values/revision from fresh runtime and persistent repository; tests/shared-form-runtime-recovery.test.ts proves pending operation recovery and stable retry identity. | Browser generic persistent draft proof inspected. Native Room/overlay per-form restart proof remains open; odometer drafts separately confirmed gap WPR-0023. |
| WPR-0042 | Save/Submit success is shown only after durable owner commit; failed/pending/uncertain operations retain values and operation identity; duplicate taps/retry cannot duplicate records; changed payload under same identity fails closed. Form Architecture §§4–7; Transaction/Recovery. | Shared form runtime and feature-owned command/service handlers. | tests/shared-form-runtime-recovery.test.ts proves pending intent retry after runtime recreation, concurrent taps share one result, changed payload rejected; tests/shared-form-runtime-failure.test.ts proves definitive rejection uses new identity and uncertain retry reuses same identity. | Shared mechanics directly asserted. Feature-specific rendered failure/pending/success proof remains required. |
| WPR-0043 | Every visible control has an accessible name, declared action/precondition, real effect and truthful disabled/loading/pending/success/failure feedback; keyboard/assistive and touch interaction are supported. Visible Control Inventory A15; UI/UX Shell; Form Architecture; Platform Acceptance. | Shared shell/navigation, Admin, Work, Timeline, Performance, Backup and overlay presentation. | scripts/assert-visible-controls.mjs; form-definition-inventory.test.ts; rendered Work/Admin/Fuel/Performance/Backup CI steps. | A15 remains partially evidenced/not closed. Accessible-name checks and named rendered journeys do not prove every control instance/action/state combination. Need full control-instance crosswalk and rendered traversal. |
| WPR-0044 | Overlay is optional/user-enabled, permission-denial-safe, follows durable PWA-owned shift state, has no Start/End Shift controls, and cannot block PWA business transitions when unavailable. Driver Overlay §§1–3; Android Native; Device Readiness. | Android DriverOverlayService.kt, DriverOverlayRuntimeFactories.kt, MainActivity.kt; Device Readiness plugin; PWA workflow. | DriverOverlayServicePresentationTest.kt; DriverOverlayServiceRecoveryPresentationTest.kt; OverlayBootRestartPolicyTest.kt; DriverWorkflowNativeGpsBridgeAcceptanceTest.kt. | Automated service/presentation evidence exists. Need explicit negative proof that denied overlay/location permission leaves PWA transition usable and physical OEM/API acceptance. |
| WPR-0045 | PWA and overlay share commands, latest durable revision, financial definitions and recovery; minimize/restore, bubble gestures, service/WebView recreation do not mutate business state or lose form values. Driver Overlay §§4–7; Android Native; Local Persistence; Offline/Parity. | Android DriverOverlayService.kt, DriverWorkflowStore.kt, DriverTripFinancialPanel.kt; PWA DriverWorkflowPanel.tsx; Room/bridge repositories. | DriverOverlayWorkflowAcceptanceTest.kt; DriverWorkflowCrossSurfaceEventParityTest.kt; DriverOverlayServicePresentationTest.kt; DriverOverlayServiceRecoveryPresentationTest.kt; DriverWorkflowParityInterruptionTest.kt; DriverWorkflowProcessRestartTest.kt. | Test families mapped; exact assertion review still required. Android WebView rendered PWA swipe remains open (WPR-0004); physical touch/safe-area/IME/OEM remains manual. |
| WPR-0046 | Fuel purchase commits independently of GPS; GPS starts only at Submit, records actual fix time separately, and denied/stale/timeout/retry/restart outcomes do not duplicate or invalidate purchase. Fuel owner; Network Access; Offline/Parity; Form Architecture. | apps/web/src/business-expense-form-submission.ts; packages/features/timeline/application/fuel-location-evidence-queue.ts and fuel-location-evidence-recovery.ts; Android FuelLocationCaptureWorker.kt. | tests/business-expense-form-submission.test.ts proves fresh fix request, permission/unsupported/timeout/stale fix do not reject purchase, purchase commits before evidence; tests/fuel-location-evidence.test.ts proves atomic evidence/task batch, event-time match, recovery, same-identity retry and no GPS for historical imports. | Browser assertions inspected; Android worker assertion and rendered Fuel status/failure feedback remain to be verified. |
| WPR-0047 | Offline business writes remain local; PWA resumes deferred work on lifecycle opportunities without polling; Android uses platform constraints/unique WorkManager; provider failure is distinct from OS connectivity and retries are bounded/idempotent. Network Access; Offline/Parity; Android Native; Transaction/Recovery. | Shared network gateway; PWA lifecycle; Android WorkManager; Timeline/Fuel queues. | tests/driver-workflow-parity.test.ts proves Work commits while provider unavailable; tests/timeline-enrichment-queue.test.ts proves offline retention, later connectivity drain, retry time and IndexedDB reopen. | Browser offline assertions inspected. Need inventory all network call sites and Android scheduler constraints, deduplication and retry exhaustion. |
| WPR-0048 | Submitted source facts remain immutable; corrections are append-only, attributable, reasoned and revision-linked; corrected projections use valid chain once; stale/invalid correction cannot mutate source; restore preserves lineage. Forgiving Data Entry §§4–9; Driver Workflow §5; feature correction owners. | packages/application/src/trip-financial-correction-service.ts; historical-trip-backfill-correction-service.ts; feature correction services/read models. | tests/trip-financial-correction-service.test.ts proves original unchanged, correction refs/revision, self-only Driver authority, immutable Work/GPS/odometer/context, revenue provenance refresh and stale-chain rejection; historical-trip-backfill-correction-service.test.ts proves immutable identity/date/evidence and append-only chain. | Trip-financial assertions inspected. Full feature correction inventory, actor permissions, restore and rendered correction acceptance remain open. |
| WPR-0049 | Timeline is a read-only replaceable projection of source-owned events/GPS/financial facts; it does not mutate/duplicate sources or fabricate unavailable values; chronological identity and period navigation are preserved. Timeline Design §§3–4; Timeline Replacement §§3,5–8. | packages/features/timeline query/projection/presentation; source public queries; TimelineEnrichmentQueue. | tests/timeline-enrichment-queue.test.ts proves source event unchanged, no new rotation enrichment without GPS, event eligibility and offline queue; tests/timeline-event-display.test.ts distinguishes GPS-not-required from missing required GPS; component/calendar/read-model tests. | Read-model and component assertions inspected. Rendered Timeline day/week/date/detail/refresh journey still needs current-head acceptance proof. |
| WPR-0050 | Operating and Full-Cost Breakeven are separate outputs; paid challans excluded from Operating and included in Full-Cost; challan-only failure cannot withhold otherwise complete Operating; shared prerequisite failure blocks both; Driver Target consumes actual Full-Cost. Breakeven/Driver Target; Calculation Input Dependency; Central Engines; source owners. | packages/application/src/operating-breakeven-service.ts; full-cost-breakeven-service.ts; Performance composition. | tests/performance-readiness-source-failures.test.ts proves independent source failures preserve successful reads and withhold affected components; tests/performance-calculation-driver-target-service.test.ts proves incomplete Full-Cost withholds target but leaves actual P&L available and corrections refresh affected outputs/provenance. | Performance failure-isolation assertions inspected. Direct dual-output/challan-only assertions and rendered dual-output labels still need inspection. |
| WPR-0051 | Source-to-calculation-to-presentation preserves source IDs/revisions, completeness, effective dates, correction provenance and consistent snapshots; consumers do not reconstruct another capability's canonical calculation. Central Engines; Calculation Input Dependency; Central Financial Aggregation; Business Start Date; Performance. | Source-owned Finance, Compliance, Fuel, Business Expenses, Maintenance, Work/Shift services; central composition and Performance adapters. | tests/business-start-date-cost-allocation.test.ts proves integer-paise/effective-date allocation/revision reconciliation; tests/maintenance-daily-accrual-integration.test.ts rejects pending/unallocated/non-reconciling daily km; Performance provenance/failure tests above. | Several source/consumer assertions inspected. Full engine-input/output-to-consumer reverse map remains open. |
| WPR-0052 | Passbook is read-only/cumulative; actual eligible surplus uses verified full-cost sources; monthly expected progress follows elapsed calendar days; earlier shortfall can be recovered; active day requires matching Work shift and assigned completed ride under 04:00 date. Performance Passbook Addendum §§1–4; Breakeven/Driver Target. | Performance calculation and active-day projection; browser/Room adapters. | tests/performance-calculation-driver-target-service.test.ts asserts period/lifetime target positions, incomplete Full-Cost withholding and correction refresh; tests/performance-room-parity.test.ts asserts populated browser/Room semantic parity and restored calculation. | Named calculation/parity assertions inspected. Active-day boundary matrix and rendered Passbook acceptance still need verification; PR #97 evidence is historical, not current-head execution. |



### 12.12 Atomic decomposition — persistence, backup, platform, diagnostics and architecture — 2026-12-09

| Atomic ID | Independently verifiable requirement and authority | Production owner/path | Tests and assertions inspected | Evidence status / remaining condition |
|---|---|---|---|---|
| WPR-0053 | Browser-only PWA uses IndexedDB as sole authoritative business store; installed Android uses Room as sole authoritative business store; Android WebView and overlay share Room and must never fall back to writable IndexedDB. Local Persistence; Architecture Foundation; Runtime Capability/Bridge; PWA Lifecycle. | packages/storage-browser; android/app Room repositories; Capacitor typed bridge and runtime resolver. | tests/canonical-backup-participant-inventory.test.ts asserts browser DB version 6, Room version 3 and migration owners; architecture checks and KotlinArchitectureBoundaryTest enforce Room/Capacitor ownership boundaries. | Static/registry assertions mapped. Need inspect actual Android WebView runtime-selection negative tests and runtime handshake tests; do not infer from static architecture test. |
| WPR-0054 | Business command/event/state/revision/intent/outbox commit atomically in its runtime store; no success before commit; external side effects post-commit; stale revisions and duplicate identities are rejected/idempotent. Architecture Foundation; Transaction/Recovery; Local Persistence; Operational Truth. | packages/application/src/driver-workflow-service.ts; packages/storage-browser; Android DriverWorkflowStore.kt and Room transaction owner. | tests/driver-workflow.test.ts asserts atomic event/projection/intent/outbox, stale competing command rejection, concurrent PWA/native enqueue serialisation, same-identity replay and changed-payload conflict; Android workflow/store tests. | Browser assertions inspected. Need review Android Room transaction failure-injection assertions and exact cross-surface conflict outcomes. |
| WPR-0055 | Schema/record envelopes are versioned; migrations from every supported prior schema preserve IDs/payloads; unknown future versions fail closed; failed migration rolls back without destructive fallback. Persistence Schema; Local Persistence; Security/Compatibility. | packages/core/src/persistence-contract.ts; packages/storage-browser/src/database.ts; android/app/.../LocalDatabase.kt; feature migration registry. | tests/storage-migrations.test.ts proves browser v1/v2/v3/v4 upgrades, future-version rejection without data change, injected v4 upgrade rollback and retry; LocalDatabaseMigrationTest.kt proves Room v1→v2→v3, interrupted rollback/retry, no duplicate Log Book events and future-version preservation; canonical-backup-participant-inventory.test.ts checks 11 feature migration chains and no fallbackToDestructiveMigration. | Browser and Room assertion bodies inspected. Full matrix across every owner-specific migration/fixture and upgrade/downgrade compatibility still needs crosswalk; no destructive migration allowed. |
| WPR-0056 | Backup participant discovery is registry/owner-derived and complete; every persistent table has explicit backup or internal-exclusion policy; unregistered/unknown/duplicate/missing participants and broken references fail before mutation. Dropbox Backup; Architecture Foundation; Persistence Schema; PR #99 end-to-end contract. | Browser backup participant registry and snapshot coordinator; Android NativeBackupCoverage and NativeBackupRestoreCoordinator. | tests/backup-snapshot.test.ts proves exact participant inventory, table policy, relationship rejection before checkpoint and unregistered row failure; NativeBackupCoverageTest.kt asserts 11 manifest participants, schema/owner coverage and fail-closed unregistered Room entity/adapter; NativeBackupRestoreCoordinatorTest.kt rejects dangling Vehicle refs before mutation. | Strong participant/reference assertions inspected. Reconcile 11 feature participants with exact latest registry and the differing browser/native adapter representations; inspect every feature adapter round-trip. |
| WPR-0057 | Backup snapshot is a consistent revision-bound package with manifest/checksums/counts; encryption formats v1/v2 remain compatible; AES-GCM authenticated payload and recovery envelopes are validated before restore; secrets never enter business data/logs. Dropbox Backup; Persistence Schema; Security/Compatibility. | packages/features/backup; core crypto/manifest; Android native backup package builder and credential storage. | tests/backup-snapshot.test.ts asserts one transaction snapshot and revision/counts; tests/backup-crypto.test.ts asserts 32-byte key, v1 passphrase/recovery round-trip, v2 recovery-only, tamper/wrong-key rejection and package limits; native v2 interoperability and NativeBackupV2PackageTest.kt. | TypeScript crypto/snapshot assertions inspected. Need inspect native crypto exact assertions and live Dropbox OAuth/token storage; package correctness is not live account acceptance. |
| WPR-0058 | Restore requires explicit confirmation, validates package/schema/references before replacement, checkpoints pre-restore state, verifies after replacement and supports rollback/reopen/recovery/re-export without losing original data. Dropbox Backup; Transaction/Recovery; Platform Acceptance. | Browser backup restore coordinator; Android NativeBackupRestoreCoordinator and Room transaction/recovery journal. | tests/backup-snapshot.test.ts asserts checkpoint, confirmation, readback, rollback and interrupted restore recovery; tests/backup-restore-failure-recovery.test.ts asserts interrupted export no partial package, malformed rows rejected and rollback; BackupRestoreTransactionFailureTest.kt proves Room transaction rollback and checkpoint recovery after restart; NativeBackupRestoreCoordinatorTest.kt proves production restore/reopen/re-export and injected post-replacement rollback. | Browser and Android failure-injection assertions inspected. Real Dropbox account restore and physical-device interrupted restore remain separate manual gates. |
| WPR-0059 | Application startup/resume/re-attachment must handshake runtime/bridge, check store/schema/capability readiness, reconcile durable revisions and pending work before enabling actions; unknown/incompatible bridge must fail closed without Android IndexedDB fallback. Application Lifecycle; Runtime Capability/Bridge; PWA Lifecycle; WebView Security. | apps/web startup/bootstrap and DeviceReadiness; Capacitor plugin registry; MainActivity/native handshake; repository selection. | DeviceReadinessPlugin and Android bridge test families exist; Kotlin architecture checks native boundary; exact tests for missing/incompatible bridge and runtime mismatch must be individually inspected. | Not yet proven by assertion-level evidence in this pass. Treat as implementation/evidence open until negative bridge/store selection and rendered recovery states are verified. |
| WPR-0060 | Diagnostics are bounded, privacy-filtered and best-effort; must never block or fail business commits; no precise coordinates, credentials, tokens or business payloads in diagnostics. Shared Foundation; Stage 5 Diagnostics; Security/Compatibility. | packages/core/src/diagnostics.ts; packages/storage-browser/src/local-diagnostics.ts; Android LocalDiagnostics.kt. | tests/local-diagnostics.test.ts asserts ≤300 retained entries, excludes coordinates/payload/business/user names/tokens and diagnostics-store failure does not block authoritative workflow commit; LocalDiagnosticsTest.kt asserts 200 cap, coordinate redaction and Room workflow intent remains pending when diagnostics storage fails. | Browser and Android test assertions inspected. Need verify every diagnostic entry point and release log/crash-report boundary; diagnostics must remain excluded from business backup. |
| WPR-0061 | Feature/layer architecture has explicit ownership/public entry points, dependency direction, no direct UI storage/platform access, no private feature imports, no duplicate persistence/business owners and no dynamic loading bypass. Architecture Foundation; Feature Module; Feature Extension Lifecycle; Architecture Enforcement; Repository Architecture Gap Register. | packages/core/domain/application/features/storage/platform; scripts/check-architecture.mjs; Android Kotlin architecture boundary tests. | tests/architecture-import-policy.test.ts rejects private feature imports; KotlinArchitectureBoundaryTest.kt checks Room DAO gateway confinement, platform-neutral imports, reflection/dynamic class loading and production source boundaries; architecture CI gate. | Concrete test rules inspected. Need inspect all current G-01…G-24 dependency edges and static checker coverage; architecture CI is not proof of every boundary or feature replaceability. |
| WPR-0062 | Accessibility, localisation, responsiveness, focus, safe areas, keyboard/IME, touch target and motion behaviour are verified on supported surfaces; essential status is not conveyed by colour alone and text scaling does not clip content. UI/UX Shell; Form Architecture; Driver Overlay; Platform Acceptance. | Shared UI components and screen presentation; Android overlay window/insets adapters. | Visible-control accessible-name script and selected rendered browser/Android tests; no complete TalkBack/keyboard/IME/OEM acceptance evidence inspected. | Open. Requires a control/component acceptance matrix and physical-device evidence; do not mark verified from accessible-name checks alone. |
| WPR-0063 | Live external services are accepted independently from mocks: Dropbox OAuth/upload/download/scheduled backup/restore and deployed geocoder/proxy/provider/network/attribution/rate-limit behavior. Dropbox Backup; Timeline Design; Network Access; Platform Acceptance. | Dropbox connector/backup provider; services/geocoder Worker; provider configuration and secrets. | Mocked Dropbox browser acceptance, local deterministic geocoder tests and CI production geocoder step are separate automated evidence. | Explicit manual/external gates: real Dropbox account and deployed/live geocoder acceptance not proven by mocks or skipped CI steps. Owner-run credentials/account/device action required. |
| WPR-0064 | Physical Android device acceptance covers background/foreground, screen off/on, WebView/process death, reboot, GPS denial/timeout/retry, overlay permission lifecycle, battery/Doze/OEM deferral, upgrade with pending work and offline recovery. Platform Acceptance §verification layers; Android Native; Driver Overlay; Device Readiness. | Native app, Android OS services, location provider, overlay and WorkManager. | Emulator/instrumentation Android tests and CI Android driver GPS workflow; no physical handset execution recorded in this audit. | Explicitly deferred manual gate. Emulator/CI success must not be represented as physical-device acceptance. |

**Current source-document audit boundary**
- CONTRACT_INDEX lists 59 linked normative documents under “Normative contracts and their scope”. This is the authority set to audit, not the complete universe: the linked root DATA_CONTRACT.md, architecture overview, machine-readable contracts, approved product specifications/addenda, and each normative document's own references must also be followed.
- This pass has inspected the detailed contents/assertions of the Driver Workflow, Operational Truth, Trip-Financial Continuation, Single-Car/Single-Driver, Performance Passbook, Location/Time, Network Access, Form Architecture, Admin Functional Specification, Admin Presentation, Timeline Design/Replacement, Local Persistence, Persistence Schema, Transaction/Recovery, Dropbox Backup, Application/PWA Lifecycle, Runtime Capability/Bridge, Android Native, Platform Acceptance, Security/Compatibility and architecture enforcement areas. The remaining normative files and cross-references are not yet all decomposed; do not label the 59-document audit complete.
- The canonical register currently has parent anchors WPR-0001…WPR-0019 and child rows WPR-0020…WPR-0064. These 64 IDs are not a deduplicated final requirement count: parent anchors are non-additive coverage links, child rows may still contain multiple atomic obligations, and further source contracts/matrices will add or merge IDs after exact reconciliation.


### 12.13 Atomic decomposition — Finance, Compliance, Maintenance and Fuel source contracts — 2026-12-09

| Atomic ID | Independently verifiable requirement and authority | Production owner/path | Tests and actual assertions inspected | Evidence status / remaining condition |
|---|---|---|---|---|
| WPR-0065 | Loan EMI schedule uses original principal, fixed nominal annual rate in basis points, integer paise, first-of-month due dates, named half-up rounding, exact amortisation and zero final principal; invalid/non-amortising inputs fail. Finance Loan Calculation §§1–7; Admin Functional Specification §Finance. | packages/domain Finance loan calculation registry; packages/application/src/finance-loan-service.ts. | Finance loan service tests assert immutable original schedule and calculation provenance; finance calculation contract specifies zero-interest, 12% reducing balance, half-up EMI/interest rounding, date progression and exact-zero regression cases. | Owner formula and service test family mapped. Exact assertion-level formula test file and all boundary cases still need fetching and mapping. |
| WPR-0066 | EMI payment is a positive paise-valued append-only fact linked to loan, selected schedule version and allocations; oldest-due-first by default, manual override validated, partial payments and unallocated credit explicit; no future EMI allocation or automatic prepayment; replay idempotent; full reversal atomic and auditable. Finance Loan Payment §§2–9. | packages/application/src/finance-loan-payment-service.ts; Finance public contracts and ledger. | tests/finance-loan-payment-service.test.ts asserts oldest-due-first/no future EMI, partial allocation and excess credit, same command replay and changed-payload conflict, concurrent payment serialization (one succeeds), full reversal restores installment capacity, manual allocation bounds, unallocated credit is not auto-applied. | Service assertions inspected. Need rendered PWA/Android payment entry/readback, reversal UX and populated backup chain proof. |
| WPR-0067 | Prepayment is Reduce-Tenure only; regular EMI unchanged, final due date shortens, no EMI-reduction mode; reject unpaid/partial EMI, backdated/pre-start, stale schedule/payment ledger; commit prepayment and resulting schedule version atomically and serialize concurrency. Finance Loan Prepayment §§2–8. | packages/application/src/finance-loan-prepayment-service.ts; Finance schedule registry and Business Start Date allocation. | tests/finance-loan-prepayment-service.test.ts asserts loan/payment-ledger revisions, schedule v1/v2 effective-date boundary, unchanged regular EMI, earlier final due date, daily allocation on revised schedule, rejects unpaid due EMI, stale preview, Reduce-EMI mode, competing prepayments and closed Loan. | Service assertions inspected. Native UI and cross-runtime backup/restore remain separately open. |
| WPR-0068 | Settlement allowed only on valid EMI date after due EMIs are fully allocated; preview must remain current; settlement ledger entry and Loan closure commit together; closed Loan blocks payment/reversal/prepayment/second settlement/edit. Finance Loan Settlement and Closure contract; Finance Payment §7. | Finance settlement operation in packages/application Finance service layer; loan/payment ledger transaction. | tests/finance-loan-payment-service.test.ts asserts settlement preview date/paid-through, commit creates one settlement entry and closed lifecycle, duplicate settlement and post-close payment/reversal rejected, stale ledger preview leaves Loan open and no settlement. | Assertions inspected in payment-service test. Need exact owner implementation path and browser/Android rendered settlement acceptance; contract requires full failure-injection atomicity. |
| WPR-0069 | Pre-Business-Start-Date costs use one aggregate 18-month recovery pool: full Compliance source amount by valid-from date, complete scheduled EMI by due date, manual expense by effective date; integer paise residuals reconcile exactly; no double allocation; Business Start Date changes restate derived schedules without mutating source facts. Business Start Date Cost Allocation §§2–7. | packages/domain/src/business-start-date-cost-allocation.ts; source-owner services and calculation consumers. | tests/business-start-date-cost-allocation.test.ts asserts expired pre-start Compliance remains in pool, inclusive effective dates, residual paise deterministic distribution, full scheduled EMI, source/schedule revisions, leap/month boundaries, settlement cap, invalid/duplicate EMI rejection and daily/monthly/yearly rollup reconciliation. | Extensive arithmetic assertions inspected. Need source-correction and Business Start Date change restatement provenance/recovery, plus rendered Admin diagnostics acceptance. |
| WPR-0070 | Compliance records are immutable Vehicle-owned facts; renewal creates linked new record with actual validity dates; early overlaps/late gaps remain visible; invalid dates/references fail; overlap review is append-only and scoped to exact source revisions; daily allocations withhold unresolved overlaps. Admin Functional Specification §Compliance; Compliance owner contract. | packages/application/src/compliance-service.ts; compliance-analysis-service; Compliance feature presentation and review service. | tests/compliance-service.test.ts asserts immutable prior renewal, linked early renewal with actual overlapping dates, missing/corrupt predecessor rejection, late gap preserved and renewed amount applied only within actual validity; tests and rendered scripts referenced in A05 cover overlap/review. | Core renewal/gap assertions inspected. Need overlap review actor/reason/revision invalidation and Android rendered correction/review acceptance inspected independently. |
| WPR-0071 | Maintenance visits/expenses are immutable after commit; drafts may change; actual-expense corrections project corrected amount without rewriting source; per-vehicle default ₹2.50/km rate changes are effective-dated/idempotent; accrual only uses fully allocated reconciled Work distance and snapshots effective rate; reminders use recorded odometer/date only. Admin Functional Specification §Maintenance; Maintenance owner contract; Operational Truth §2.3. | packages/application/src/maintenance-service.ts; maintenance-daily-accrual-integration.ts; Maintenance feature. | tests/maintenance-service.test.ts asserts no editVisit/editExpense methods, immutable history, correction updates actual-expense reads while original source remains unchanged, rate effective-date history, date/km reminders, fully allocated km accrual and rate snapshot/replay; tests/maintenance-daily-accrual-integration.test.ts rejects pending zero-km and non-reconciling projection. | Service assertions inspected. Need Android rendered correction/readback and populated backup restore of correction chain/rate/accrual provenance; A08 current status must be checked in its latest dated matrix section. |
| WPR-0072 | Platform Fees, Traffic Challans and Miscellaneous Business Expenses remain distinct source kinds with explicit dates, paid/unpaid status and treatment; paid challans recognized only on payment date; unpaid obligations excluded; platform charges are not double-counted if netted; linked toll/parking and reversal rules preserve source lineage. Fuel/Business Expense §§source rules; Admin Functional Specification §§Finance/Compliance; Breakeven contract. | packages/application/src/business-expenses-service.ts; packages/features/business-expenses; business expense form submission handler. | tests/business-expenses-calculations.test.ts asserts paid challans only on payment date, unpaid obligations excluded, platform charge already netted fails closed, linked reversal applies on its own date; tests/business-expenses-service.test.ts asserts source kinds, vehicle attribution, distinct toll/parking treatment, reversal source identity and duplicate rejection. | Core calculation/source assertions inspected. Need field-by-field rendered Android WebView submit/readback for all three forms and correction/backup acceptance. |
| WPR-0073 | Fuel purchase form available regardless of shift, one Submit action, odometer/partial-refill/price/kg/amount inputs; kg is derived (not manually entered); purchase timestamp/business date immutable; only full-tank checkpoints open/close intervals while intervening partial refills contribute; completed interval produces km/kg, weighted cost/kg and prospective cost/km; no direct purchase-spend double count in daily Full-Cost. Fuel Entry §§2–3 and Breakeven integration amendment. | apps/web/src/business-expense-form-submission.ts; packages/application/src/business-expenses-service.ts; packages/features/business-expenses/calculations.ts; Fuel Entry Panel. | tests/business-expenses-calculations.test.ts asserts Asia/Kolkata purchase date boundary, quantity to nearest gram, positive amount/price validation, partial refill interval inclusion, opening baseline exclusion, incomplete interval status, prospective weighted-rate history, odometer regression needs-attention and paid/unpaid expense treatment; tests/business-expenses-service.test.ts asserts immutable purchase ID/date, replay identity and correction projection. | Calculation/source assertions inspected. Need rendered Fuel form full field/readback and Android Room acceptance; no Fuel GPS data may be embedded into immutable purchase facts (evidence is a separate sidecar). |
| WPR-0074 | Fuel GPS capture occurs only on explicit Submit, uses purchase-scoped evidence identity and actual fix timestamp distinct from purchase timestamp; purchase commit never waits for permission/GPS/network/geocoder; at most five automatic retries per purchase, no repeated permission prompts or driver retry button; reverse geocoding is later independent enrichment. Fuel Entry §2.3; PR #111 addendum §Phase 1; Network Access; Offline/Parity addendum §§3,3.1. | apps/web/src/business-expense-form-submission.ts; packages/features/timeline/application/fuel-location-evidence-queue.ts; Android FuelLocationCaptureWorker.kt and TimelineEnrichmentWorker.kt. | tests/business-expense-form-submission.test.ts asserts geolocation not called on purchase handler without configured capture and purchase result returned before GPS completion; tests/fuel-location-evidence.test.ts asserts event-time matching, atomic evidence/task commit, interrupted capture recovery, same evidence identity retry without duplicate purchase, denied/timeout status and no geocoder work; Timeline queue test asserts purchase unchanged after evidence failure. | Browser test assertions inspected. Must inspect Android worker retry count/backoff and Room worker tests against the five-retry rule; live provider and physical-device permission behaviour remain external/manual. |

**Finance policy authority note**
- Finance Loan Payment Workflow was owner-ratified 2026-11-22. Keep its oldest-due-first, partial/unallocated-credit, schedule-version, reversal and atomicity rules normative. Do not revive stale pre-ratification status from historical matrix snapshots.
- The settlement tests are currently colocated in tests/finance-loan-payment-service.test.ts; do not invent a separate test file or claim a separate settlement service file without inspecting the current production composition.
- The Fuel contract's location evidence is a separate purchase-scoped sidecar. Tests that reject embedded location fields in the immutable Fuel purchase schema are compatible with, and required by, the sidecar contract; do not interpret them as removing Fuel GPS capture.
