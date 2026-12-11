# Application-Wide Functional Assurance and End-to-End Testing Contract

**Status:** Owner-authorised execution contract; the dedicated application-wide assurance workstream is active on `assurance/application-wide-functional-verification`.  
**Purpose:** Prove that the existing Sam Travels application works as one connected system, from user input through validation, durable persistence, downstream data flow and independently checked outputs.  
**Authority:** This contract governs the testing and defect-correction method. Existing product, domain, calculation, architecture, persistence, security, backup/restore and platform contracts remain authoritative. This document does not redefine them.

## 1.1 Active execution workstream and separation

The owner has directed that this application-wide assurance effort take priority over the in-progress UI/UX modernisation implementation.

- **Baseline:** the dedicated assurance branch is created from the repository's current `main`, so the initial audit measures the existing application without mixing in the UI/UX modernisation branch's implementation changes.
- **Separate delivery:** assurance documentation, audit evidence, regression tests and in-scope functional fixes are delivered through a separate draft pull request targeting `main`.
- **UI/UX workstream:** PR #110 (`feat/ui-ux-shell-functional-modernisation`) is preserved in its current open, draft, unmerged state. Do not merge, close, rebase, force-push, delete its branch, or add assurance implementation changes to it as part of this work. Reconcile it by read-only inspection of its contracts, changed files, tests and CI evidence. Maintain distinct evidence for the `main` baseline and PR #110 head; do not imply PR #111 tests PR #110 code unless the exact tested tree contains those changes. Any future integration sequence requires explicit owner approval.
- **No implicit merge authority:** the assurance PR also remains draft and unmerged until the owner explicitly approves a merge.
- **Execution order:** (A) read-only baseline and owner-contract reconciliation; (B) workflow/runtime coverage and gap matrix; (C) targeted tests and independent calculation oracles; (D) smallest in-scope defect fixes with regression protection; (E) complete workflow, recovery and parity verification; (F) final exact-SHA CI, evidence report and installable debug APK when the Android build and artifact gates pass.
- **Delivery boundaries:** physical phone/OEM acceptance, live Dropbox account integration and live geocoding provider verification remain separate deferred gates. Their exclusion does not waive deterministic automated tests required by existing contracts.
- **Scope discipline:** this work verifies and repairs existing approved behaviour. It does not redesign screens, add product capability, change business rules or introduce architecture. A genuine owner decision is requested only where existing authoritative contracts cannot resolve a demonstrated conflict.

## 1. Owner direction and outcome

The owner requires a methodical, high-confidence application-wide test, completed as quickly as correctness permits, with minimum requests for input and minimum unnecessary interruptions.

The goal is not merely to show that screens render or that isolated unit tests pass. The goal is to establish, with traceable evidence, that supported end-to-end workflows behave according to their existing contracts and that information flows correctly between all intended producers and consumers.

Testing must cover:
- user inputs, forms, validation, draft handling and submission;
- authoritative persistence and read-after-write behaviour;
- upstream-to-downstream data propagation across features;
- Admin configuration and its intended effects;
- calculations and independently computed expected results;
- historical/effective-date behaviour and provenance;
- offline, retry, idempotency, restart and recovery paths;
- backup/restore and post-restore consistency where covered by existing contracts;
- equivalent business behaviour across browser PWA and installed Android/Room, including WebView/native overlay where applicable;
- visible controls and the action, feedback and failure behaviour they promise.

The result is an evidence-backed application health report and a closed defect list, not an unsupported claim of perfection.

## 2. Explicit scope boundaries

### 2.1 Included in this assurance effort

1. Existing product capabilities and supported workflows already present in the repository.
2. Tests at the appropriate layers: domain, application, adapter/persistence, integration, rendered UI, Android instrumentation/emulator and cross-feature end-to-end.
3. Defects that prevent existing approved behaviour from working correctly.
4. Missing automated regression coverage required to prove an existing contract, provided the tests do not introduce or redefine product behaviour.
5. Independent calculation oracles, semantic fixtures and source-to-consumer assertions where needed to prove correctness.
6. Existing deterministic backup/restore, recovery and parity tests required by the owning contracts.

### 2.2 Explicitly separate / not a blocker for this work

1. **Physical phone and OEM testing:** defer to a separately planned final physical-device acceptance stage. Do not pause repository, browser, emulator or automated work waiting for a phone. Do not claim emulator results prove physical-device behaviour.
2. **Live Dropbox service integration:** real account authentication, live upload/download, scheduled live backup and live-account restore acceptance remain a separate external-integration gate. Continue to run existing deterministic/mock-based backup, restore, package-integrity and recovery tests when they are part of the application's automated contract.
3. **Live geocoding integration:** live provider/network verification and external-service acceptance remain separate. The owner-approved Fuel locality enrichment may use the existing durable Timeline enrichment queue after Fuel GPS evidence is saved; do not add a new provider, credentials path or geocoding architecture. Test the existing queue with deterministic mocked/local responses, offline/failure handling and retry. Do not claim live provider verification.
4. No user-side setup, USB debugging, manual phone operation or external account credentials are prerequisites for the in-scope work.

These exclusions are deferrals, not passes. Report them separately and never use them to conceal an in-scope failure.

## 1.2 PR preservation, reconciliation and reporting

- PR #110 and PR #111 are separate deliverables. Preserve both histories and branches; do not merge, close, delete, rebase or force-push either PR without explicit owner approval.
- PR #110 remains the UI/UX implementation workstream. PR #111 remains the application-wide assurance workstream based on `main`. Reconcile dependencies and overlapping behaviour through read-only comparison and explicit evidence; never silently fold one PR into the other.
- Verify each PR's actual head SHA, base SHA, commit list, changed-file diff, state and CI evidence. A branch ref SHA and a PR head SHA must agree before claiming that a commit is included in that PR. If they disagree, stop implementation on that branch and resolve synchronization before proceeding.
- Keep baseline and PR #110 verification distinct unless a tested commit/tree explicitly includes both sets of changes. Report which exact tree each test exercised.
- After each successfully completed level, report completed work, repository paths/commit SHA, tests and exact results, remaining work, blockers and a sanity check. Never report an unverified action as complete. Continue ordinary inspection, implementation and testing without unnecessary approval pauses.

## 3. Non-negotiable guardrails

1. **Existing contracts own behaviour.** Read and follow the relevant owner contracts before asserting expected behaviour. This document is not authority to change business rules.
2. **No scope expansion.** Do not add product features, fields, workflows, calculations, business rules, state machines, persistence models, databases, event buses, frameworks or architectural layers.
3. **No unrelated refactoring.** Make only changes needed to prove or repair an existing approved workflow. Keep presentation changes out unless a UI defect blocks the tested user action.
4. **No weakening tests.** Never delete, skip, loosen, bypass or reduce assertions, fixture validity, test counts or acceptance conditions to obtain a pass.
5. **No false proof.** A rendered screen, toast, optimistic UI update, source inspection, mock-only test or green CI job is not proof of durable end-to-end correctness by itself.
6. **Independent expected results.** Where calculations matter, derive expected outputs independently from authoritative inputs and contract rules. Do not validate one consumer only against another consumer that may share the same defect.
7. **Preserve history and provenance.** Do not rewrite historical source records or expected historical outcomes to make current calculations pass. Test effective dates, corrections and restatement according to their owner contracts.
8. **Preserve platform authority.** Browser-only PWA and installed Android must use their specified authoritative stores. Android WebView and native overlay must not create competing business authorities.
9. **No invented assumptions.** If a requirement is ambiguous or owner contracts conflict, stop only that affected test/decision, record the exact conflict and ask one focused question only when repository evidence and existing authority cannot resolve it.
10. **Keep delivery controls.** Do not merge a draft PR or change PR state without explicit owner approval.

## 4. Required method: inventory before execution

Create or update one assurance matrix with one row per meaningful requirement, workflow, boundary and runtime. Avoid duplicating existing owner-contract test matrices: link to their cases and add only the missing cross-feature proof.

Each row must identify:
- owning contract and requirement;
- source feature/screen/action;
- expected authoritative command/record/event;
- persistence owner and durable evidence;
- downstream consumer(s) and expected effect;
- calculation rule and independent expected result, if applicable;
- relevant runtime/surface;
- test name or exact test to be added;
- evidence (commit SHA, workflow run, job, test/assertion or artifact);
- status and any remaining limitation.

Use only these statuses: **Passed, Failed, Blocked, Not verified, Out of scope**.

Inventory all visible interactive controls on in-scope screens. For each control, record its intended action, preconditions, success effect, durable outcome, user feedback and failure behaviour. Controls that are intentionally non-interactive must not appear to be actionable.

For each driver-facing screen and data-entry path, also verify the rendered user experience: labels and instructions explain the information requested; dates and units have their correct business meaning; required/optional fields are clear; validation and failure messages explain the issue and a useful next step; and only information relevant to the current task is shown. Ordinary workflows must not expose internal UUIDs, command/event IDs, source revisions, service names, raw API errors, stack traces, debug messages or implementation comments. Retain technical provenance and diagnostic detail in the underlying records and designated audit/diagnostic views. Apply this check to the complete user-facing surface inventory, not only the screen changed by a particular implementation slice.


## 5. Mandatory end-to-end workflow coverage

Build deterministic, representative journeys from the existing feature contracts. At minimum, cover the following connected paths wherever the current product supports them:

1. **Initial configuration:** Admin creates/updates the configured Driver and Vehicle and required operating configuration; Work and dependent features resolve the same authoritative configuration.
2. **Work operations:** start shift, create/update trips and related operational facts, end shift, odometer capture and daily distance allocation; verify Timeline and every intended downstream consumer.
3. **Fuel:** enter and save fuel data, preserve resumable draft behaviour, verify the authoritative record and its intended cost/mileage allocation; verify partial/full refill rules as specified by the fuel owner contract.
4. **Admin-managed costs:** configure and save rates, Compliance, Maintenance and other existing expense sources; verify effective dates, renewal/correction behaviour and intended downstream calculations/history.
5. **Finance:** verify loan/EMI, prepayment/settlement and business-start-date allocation according to the current finance owner contracts.
6. **Performance and reporting:** trace every displayed in-scope metric back to its authoritative source records, effective dates and calculation owner; compare outputs to independently calculated expected results.
7. **Cross-feature propagation:** change a source fact or Admin setting, then verify all intended consumers update correctly and unrelated consumers do not change.
8. **Backup/restore lifecycle:** where supported by the existing automated contract, export a populated authoritative dataset, validate/restore it, reopen/recover and verify source records, references, provenance and downstream calculations.

For every journey, prove the full chain:

`user action → validation → accepted command → durable authoritative write → read-back → projection/consumer update → independently checked output`

Include stable IDs/revisions and timestamps where the contract requires them. A successful submit callback alone is insufficient.

## 6. Mandatory negative, boundary and recovery coverage

For each applicable workflow, cover:
- missing, malformed, invalid and boundary input;
- stale state/revision and conflicting updates;
- repeated submit, duplicate command and safe retry;
- interrupted or failed persistence, with no false success;
- offline entry and later recovery/synchronisation where supported;
- close/reopen or process recreation with unfinished drafts and pending work;
- idempotent recovery without duplicate records or financial effects;
- effective-date, operational-day and time-boundary cases owned by the relevant domain contracts;
- storage/adapter errors and validation failures surfaced meaningfully;
- restore validation failure, interrupted restore and post-restore consistency where required.

Do not create new failure semantics. Assert the semantics already defined by the owner contracts.

## 7. Calculation and data-flow proof

For each material calculation:
1. Identify its owning contract and authoritative implementation.
2. Identify every source record and required provenance/effective-date input.
3. Create a small, deterministic fixture that exercises normal, boundary and negative cases.
4. Independently derive the expected result from the owner contract (including units, rounding and allocation rules).
5. Assert the calculation output and provenance.
6. Assert the real consumer receives that result from the production application/data path.
7. Assert changes/corrections propagate only to the intended periods and consumers; historical immutability is preserved where required.

For each source-to-consumer relationship, prove both positive propagation and relevant non-propagation. A list of imports, a shared service call or two matching UI values is not sufficient evidence.

## 8. Runtime and surface matrix

Run applicable tests independently for:
- browser-only PWA with its authoritative browser persistence adapter;
- installed Android with Room as authoritative business persistence;
- Android PWA/WebView and native overlay sharing the same Room-backed state and command boundary.

Compare semantic outcomes, record identity/revisions and calculation results, not pixel-identical rendering. Surface-specific presentation may differ while action semantics and authoritative outcomes remain equivalent.

Use architecture/static tests as guardrails, not as substitutes for runtime proof. Use rendered browser acceptance and Android instrumentation for real UI-to-application boundaries. Use physical-device acceptance only in the separate final stage defined in §2.2.

## 9. Fastest safe execution and CI minimisation

The objective is to minimise total elapsed time and unnecessary CI runs without reducing test strength.

1. **Reuse evidence first.** Inspect the exact current branch head, latest workflow runs, job logs, existing test suites, prior audits and owner-contract matrices. Reuse valid evidence only when it applies to the exact unchanged code and test boundary. Never present an older SHA's result as a pass for a newer SHA.
2. **Build one impact map.** Group requirements by shared implementation path, test fixture and runtime. Identify independent test suites that can run in parallel.
3. **Run local/targeted checks first.** Before a full CI run, run formatting/type checks, focused unit/integration tests and the narrowest relevant browser/Android tests available. Fix setup or test-harness issues before launching expensive full workflows.
4. **Batch only related fixes.** Group changes that share a demonstrated root cause. Do not accumulate speculative or unrelated edits merely to save a run.
5. **Diagnose before editing.** For each failure, capture run ID, exact tested SHA, job, test/assertion, relevant log and source path. State root cause only when supported; label hypotheses explicitly.
6. **Parallelise independent work.** Run independent architecture, domain, Web and Android checks concurrently when tooling permits and resource contention does not distort results.
7. **One coherent full validation per stable checkpoint.** After a related defect batch passes targeted tests, run the complete required CI matrix. Avoid triggering full CI for intermediate documentation/code edits when the platform permits batching them into one reviewed commit. Do not bypass branch-required checks or hide a failed run.
8. **Use failures efficiently.** If a full run fails, inspect all failed jobs and classify shared versus independent root causes. Fix the coherent set, rerun targeted affected tests, then launch one new full matrix. Do not rerun unchanged successful jobs repeatedly unless required by CI or affected by the correction.
9. **Do not chase flakes blindly.** Reproduce intermittent failures, preserve diagnostics, and fix readiness/race/ordering causes. Do not increase timeouts as a substitute for understanding the missing signal.
10. **Keep the final run authoritative.** After the final code, tests and evidence documents are committed, run the full required CI matrix on that exact final SHA. If a later edit changes the tested tree, rerun the affected required gates and clearly identify the new exact-head evidence.
11. **Report blockers promptly.** Do not stop for approval between ordinary inspection, implementation and verification. Ask the owner only for an actual product/contract decision, access limitation or out-of-scope authorization.

## 10. Execution phases

Complete the work in this sequence, keeping it one continuous effort where practical:

**Phase A — Baseline and contract reconciliation**
- Record branch, base/head SHA, PR state and current CI.
- Read the system blueprint, central-engine/data-flow contract, relevant domain/technical owner contracts, platform acceptance and current test matrices.
- Inventory existing tests and coverage; mark existing evidence with its exact baseline.
- Produce the application-wide requirement/workflow/runtime matrix and gap list.
- Do not edit production behaviour during this read-only pass.

**Pre-Phase-B documentation and synchronization gate — mandatory**
- Reconcile owner-approved requirement changes into the relevant owner contract, assurance contract and Phase A matrix before implementation.
- Verify PR #110 and PR #111 remain open, draft and unmerged; verify branch refs and PR head SHAs agree and intended documentation commits appear in PR #111's actual commit list and diff.
- Do not start Phase B while this gate is unresolved.

**Phase B — Targeted test foundation**
- Reuse existing fixtures, harnesses and test helpers.
- Add only missing shared fixtures/oracles/helpers needed for cross-feature proof.
- Keep test data deterministic and schema-valid; do not create a parallel test architecture.

**Phase C — Functional defect closure**
- Work through the highest-impact broken paths first: data loss/incorrect writes, incorrect calculations, broken downstream propagation, recovery/idempotency, then interaction/usability defects that block approved workflows.
- For each root cause, implement the smallest in-scope fix and its regression test.
- Preserve owner-contract semantics and historical data.

**Phase D — Complete workflow and resilience proof**
- Run the end-to-end journeys, negative/boundary/recovery cases and cross-runtime/surface parity.
- Verify all relevant downstream consumers, not just the originating feature.
- Close each matrix row only with direct evidence.

**Phase E — Final verification and report**
- Run all required repository CI gates on the exact final SHA.
- Reconcile the matrix, defect register and summary against that SHA and its run(s).
- Report passed, failed, blocked, not verified and out-of-scope items separately.
- Confirm PR state without merging.

## 11. Prioritisation

When multiple issues exist, prioritise:
1. data loss, corruption, duplicate financial/operational effects or wrong authoritative state;
2. incorrect calculations, allocation, effective dates or historical/provenance results;
3. broken source-to-consumer propagation and Admin configuration effects;
4. failed recovery, offline operation, retry, backup/restore or platform parity;
5. broken forms/actions that prevent a supported workflow;
6. presentation/accessibility defects that materially prevent correct use;
7. low-impact cosmetic inconsistencies.

Do not defer a critical correctness defect merely because its screen appears functional.

## 12. Definition of done

The in-scope assurance effort may be declared **APPLICATION-WIDE AUTOMATED ASSURANCE COMPLETE** only when:

1. Every applicable requirement and workflow in the agreed matrix is mapped to a named test or explicitly justified evidence source.
2. Every critical source-to-consumer path is exercised through the real application boundary and durable authoritative persistence.
3. Material calculations pass independent expected-result and provenance assertions.
4. Applicable negative, boundary, retry, offline, restart and recovery cases pass.
5. Browser PWA, Android/Room and WebView/native overlay parity requirements applicable to the tested workflows pass.
6. All in-scope defects are fixed and regression-protected, or any remaining blocker is explicitly listed; a critical unresolved failure prevents completion.
7. Required architecture, Web, Android and other repository-mandated CI gates pass on the exact final SHA. Optional/skipped jobs are identified accurately.
8. The assurance matrix and final report cite exact commits, workflow runs, jobs and tests. No stale evidence is represented as current.
9. PR state is verified and remains draft/unmerged unless the owner explicitly authorises otherwise.
10. Physical-device/OEM, live Dropbox and live geocoding exclusions remain separately labelled as deferred/not verified; they are not silently counted as passed.

If any critical applicable path remains Failed, Blocked or Not verified, the overall disposition is **INCOMPLETE**. Do not use "perfect", "fully tested" or "all working" as a substitute for the evidence matrix.

## 13. Required final report

Provide a concise, decision-useful report containing:
- exact tested branch and final commit SHA;
- PR number/state (open/draft/unmerged);
- workflow run URLs and required job outcomes;
- requirement/workflow coverage totals by status;
- defects found, root causes, fixes and regression tests;
- end-to-end data-flow and independent calculation proof;
- runtime/surface coverage;
- remaining blockers and limitations;
- separately deferred physical-device, live Dropbox and live geocoding acceptance;
- explicit overall disposition: **COMPLETE** or **INCOMPLETE**, with reasons.

## 14. Change-control rule

This contract is an execution and assurance contract only. If testing exposes a genuine need to change a product rule, calculation semantics, data meaning, persistence/state architecture, platform ownership or approved scope, stop that specific change, document the evidence and request owner approval before implementing it. Continue unrelated in-scope testing and fixes without unnecessary interruption.

## 11. Owner-approved PR #111 scope amendment — 2026-12-02

The owner has explicitly approved extending this existing assurance PR to complete the remaining already-approved Fuel, Business Expense and Full-Cost Breakeven foundation work. The delivery and acceptance rules are recorded in [PR #111 Single-PR Assurance and Expense-Foundation Execution Addendum](PR_111_SINGLE_PR_EXPENSE_FOUNDATION_EXECUTION_ADDENDUM.md).

This is the specific owner-authorized exception to the original no-scope-expansion guardrail in Section 3.2. The amendment does not authorize unrelated product work, new product rules, a Performance redesign, Driver Target implementation, fleet/multi-driver support or a new architecture framework. Existing owner contracts remain authoritative.

The Fuel contract's PR 1 and PR 2 are internal phases within PR #111 for this delivery. All implementation, tests, documentation and evidence remain on the existing branch. Do not create a follow-up PR or merge between phases. PR #111 remains draft/unmerged until explicit owner merge approval; PR #110 remains untouched.

Physical phone/OEM acceptance and live external geocoding-provider verification remain deferred and must not be reported as passed.
