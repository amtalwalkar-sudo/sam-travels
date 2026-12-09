# Central Engines — Implementation Contract and Scope Guardrails

**Document ID:** ST-CENTRAL-ENGINES-IMPLEMENTATION-CONTROL  
**Version:** 1.0  
**Status:** Normative execution and scope-control contract for PR #108  
**Delivery vehicle:** PR #108 only — `feat/central-engines-contract-and-integration`  
**Governing technical contract:** [Central Engines and End-to-End Data Flow Contract](CENTRAL_ENGINES_AND_END_TO_END_DATA_FLOW_CONTRACT.md)  
**Scope:** Existing single-driver, one-selected-vehicle Sam Travels workflow

## 1. Purpose and authority

This document controls how the Central Engines contract is audited and implemented. Its purpose is to deliver a reliable, complete and maintainable architecture without expanding the product or adding unnecessary complexity.

The Central Engines and End-to-End Data Flow Contract defines the required architecture and behaviour. Existing feature/product contracts remain authoritative for business rules, formulas, dates, rounding and user-visible behaviour. This document governs execution, evidence, scope and stop/approval rules; it does not override those owner contracts.

**All phases remain in PR #108.** Documentation, audit, gap register, implementation, regression tests and final verification must be committed to the existing PR branch. Do not create a follow-up PR or split work into multiple PRs. Keep PR #108 draft and unmerged until all in-scope work and required CI are complete and the repository owner explicitly authorizes merge.

## 2. Non-negotiable objective

Complete the architecture already specified and agreed. Do not pursue centralization as an aesthetic goal.

- Reuse existing feature owners, application coordinators, persistence adapters and recovery mechanisms wherever they satisfy the contract.
- Preserve correct existing behaviour and implementation.
- Fix demonstrated gaps; do not rewrite working systems.
- Keep business meaning with its existing feature owner.
- Keep orchestration in the existing application boundary.
- Keep presentation out of business calculation, authoritative persistence and recovery.
- Prefer the smallest safe change that closes a proven gap.
- Report what is automated, manually verified, deferred or unverified accurately.

## 3. Frozen scope and explicit non-goals

### In scope

Only work required to prove or achieve conformance with the Central Engines and End-to-End Data Flow Contract, including:

1. Inventory and audit of the contract's existing engines, owners, production call paths and consumers.
2. Verification of authoritative source ownership and canonical output consumption.
3. Verification of application workflow coordination and composition.
4. Verification of browser/IndexedDB and Android/Room semantic parity.
5. Verification of transaction atomicity, idempotency, retry, correction, recovery and operational-day boundaries.
6. Verification of financial calculation composition, effective dates, completeness and provenance against the existing owner contracts.
7. Verification of backup/restore participants, validation and recovery paths.
8. Focused implementation changes required to close evidence-backed gaps.
9. Regression, integration, parity and recovery tests for those changes.
10. Documentation and evidence updates needed to keep this contract, audit, gap register, index, catalog and PR description consistent.

### Out of scope unless the owner explicitly approves a scope change

- New product features or business workflows.
- Multi-driver, multi-vehicle or fleet support.
- Screen, navigation, Shell, Admin or Performance visual redesign.
- Unrelated form, UI component or interaction refactors.
- Broad architecture-layer simplification, package reshuffling or naming cleanups.
- New database, ledger, event bus, message broker, registry, generic formula/rules engine, universal state framework or second recovery/backup system.
- Replacing existing platform persistence or lifecycle foundations.
- Changes to approved business, accounting, financial, odometer, fuel, Maintenance, Compliance, EMI, prepayment or Driver Target rules.
- Opportunistic cleanup of unrelated defects, dependencies or technical debt.

A discovered issue outside this scope must be recorded and explained, not silently included.

## 4. Engine creation and architecture-change gate

The current normative contract states that the existing architecture already contains the required central responsibilities. Therefore, **the default decision is to extend or correctly wire an existing owner, not create another engine**.

A new engine or shared abstraction is permitted only if the audit proves all of the following:

1. A distinct required responsibility has no current authoritative owner.
2. The missing responsibility is necessary for an explicitly in-scope end-to-end flow.
3. It cannot be represented as a focused extension of an existing owner or coordinator without violating ownership boundaries.
4. The proposed boundary does not duplicate existing state, formulas, lifecycle, persistence, recovery or orchestration.
5. The proposal includes the exact contract requirement, production evidence, alternatives considered, migration/data implications and tests.

If any condition is not met, do not create it. If a new engine appears genuinely necessary, stop that change and request owner approval before implementation.

## 5. Required audit method

Audit the actual production implementation on the current PR #108 head, not just class names, documentation or test fixtures.

For each responsibility and end-to-end flow:

1. Identify the normative owner contract and exact requirement.
2. Locate the authoritative implementation and public API.
3. Trace the real production path from source write/event through coordination, persistence/projection and downstream consumer.
4. Identify browser and Android implementations/adapters and compare business semantics.
5. Locate tests that exercise the real path, including failure/retry/recovery where applicable.
6. Record the exact files, symbols, test names and current commit SHA as evidence.
7. Distinguish a proven implementation from an unverified assumption.
8. Close a finding without code changes when existing production behaviour and tests already satisfy it.

Audit at least: Work/Shift and 04:00 daily allocation; trip financial facts; fuel and business expenses; Maintenance accruals; Finance/EMI and Compliance allocation; Full-Cost Breakeven; Performance; application composition/workflow coordination; Room/IndexedDB persistence; transaction/outbox/recovery; and backup/restore.

Do not claim exhaustive coverage of a subsystem that was not inspected. Mark remaining inspection explicitly.

## 6. Finding statuses and gap register

Maintain one current Central Engines audit/gap register in this PR. Every finding must include:

- Stable finding ID.
- Contract section/requirement.
- Capability and authoritative owner.
- Production source path(s) and actual call path.
- Browser/Android path where relevant.
- Evidence and exact inspected PR head SHA.
- Status and impact/risk.
- Required change, or reason no change is needed.
- Required regression tests and their results.
- Commit/CI evidence when closed.

Use only these statuses:

- **Complete:** production path conforms and required evidence passes on a recorded SHA.
- **Incomplete:** capability exists but required integration, guarantee or proof is missing.
- **Missing:** required behaviour or owner responsibility is absent.
- **Inconsistent:** paths/platforms/consumers disagree with the normative contract.
- **Not applicable:** outside the agreed product scope, with explicit rationale.

A class, interface, document, green isolated unit test or successful CI job alone does not prove end-to-end completion. A finding is closed only when its production path and acceptance evidence are identified.

## 7. Change authorization test

Before every implementation change, the change must answer all four questions:

1. **Requirement:** Which exact contract clause or audit finding requires it?
2. **Evidence:** What observed production behaviour or missing test demonstrates the gap?
3. **Ownership:** Why is this the correct existing owner/coordinator to change?
4. **Acceptance:** Which focused and end-to-end regression test will prove the correction?

If any answer is missing, do not make the change. Investigate first or record the uncertainty.

Each change must be narrowly scoped. Avoid unrelated formatting, renaming, dependency upgrades, file moves, public API redesign or refactoring in the same commit. Preserve existing public behaviour unless a normative contract explicitly requires correction.

## 8. Mandatory preservation safeguards

Implementation must preserve:

- Existing approved product and financial rules, including effective dates, rounding and inclusion/exclusion policies.
- Immutable history, correction lineage, source IDs/revisions and calculation provenance.
- Confirmed versus pending/unallocated operational data; never coerce unknown or incomplete data into confirmed zero.
- 04:00 Asia/Kolkata operational-day semantics and active-trip boundary deferral.
- Personal/business distance separation and corresponding cost allocation.
- Maintenance rate-effective-date snapshots and idempotent accrual behaviour; completed-day accrual must use vehicle-only read context and must not require unlocking the next active Work shift.
- Fuel full/partial refill semantics and no double counting.
- Finance schedule/prepayment/settlement semantics and Compliance validity/renewal rules.
- One authoritative local store per runtime: IndexedDB for browser-only PWA and Room for installed Android.
- Atomic writes, idempotent retries, outbox/recovery semantics and safe correction replay.
- Backup compatibility, validation and restore ordering.
- Offline-first driver workflows and existing UI behaviour.

Do not weaken tests, architecture checks, privacy/security boundaries, validation or acceptance gates to make CI green. Fix the implementation or test setup without hiding a regression.

## 9. Internal phases — all within PR #108

These are checkpoints, not separate PRs.

| Phase | Work | Exit condition |
|---|---|---|
| A — Guardrails and baseline | Commit this control contract; reconcile PR description; inspect current head, existing contract and relevant code/tests. | Guardrails are committed and every planned audit area is tied to a contract requirement. |
| B — Implementation audit | Trace all in-scope owners, production paths, platform adapters, persistence and backup/recovery. | Evidence-backed audit and complete gap register exist in PR #108. |
| C — Gap implementation | Correct only findings established by Phase B; reuse existing owners and mechanisms. | Each changed finding has focused regression coverage and its production path is verified. |
| D — Integrated verification | Run focused suites, full Web/Architecture/Android/Integrated CI, backup/restore and parity/recovery tests. | Required checks pass on the exact final PR head; outstanding manual acceptance is explicitly listed. |
| E — Final review | Review full diff, scope drift, docs/index/catalog, gap statuses and PR description. | No unapproved scope expansion; all in-scope findings are Complete or justified Not applicable; owner can review merge readiness. |

At the start of each phase, refresh the PR head and inspect current state; do not rely on stale reports. At the end, record commit SHA, changed paths, tests/CI and remaining limitations. If a correctness or data-integrity gate fails, do not advance as though the phase passed.

## 10. Scope-change and stop rules

Stop the affected work and ask the owner before:

- Changing any approved product, business, accounting or calculation rule.
- Adding a new central engine or shared architecture framework.
- Changing persisted schemas, migrations, backup formats or restore semantics beyond a narrowly proven compatibility correction.
- Removing an existing production path without proving all consumers and replacement coverage.
- Redesigning screens or changing user-visible workflows.
- Expanding to additional drivers/vehicles or unrelated features.
- Weakening or bypassing tests, security, privacy, data-integrity or CI gates.
- Including a finding that is useful but not necessary to satisfy the Central Engines contract.

For out-of-scope findings, record: observed issue, evidence, risk if deferred, recommended separate future action, and why it is not required for this PR. Do not implement it without explicit approval.

No approval is needed for a narrowly scoped correction that clearly satisfies an already approved contract requirement and passes this change-authorization test. Approval is required for a scope change or new architecture decision.

## 11. Definition of done for PR #108

PR #108 may be presented as implementation-complete only when:

- This implementation contract and guardrails are committed.
- The Central Engines contract has been audited against actual production code and tests.
- Every in-scope responsibility and end-to-end flow has an evidence-backed status.
- All in-scope gaps are corrected, with regression coverage, or explicitly justified Not applicable.
- Existing owner boundaries and canonical outputs are respected; no unnecessary engine or infrastructure has been introduced.
- Browser/Room parity, operational boundaries, atomicity, idempotency, recovery and backup/restore requirements have passed their applicable automated checks.
- Required Architecture, Web, Android and Integrated CI gates are green on the exact final PR head.
- The complete diff has been reviewed for scope drift and unrelated changes.
- Remaining physical-device, live Dropbox/account, production-data or other manual acceptance is clearly identified and not misrepresented as passed.
- Documentation, audit/gap register, index, catalog and PR description agree.
- PR #108 remains draft/unmerged until the owner explicitly authorizes merge.

**Green CI is necessary but does not authorize merge.** The objective is a reliable and complete implementation of the agreed architecture, not maximum centralization, maximum abstraction or a larger application.


## 12. Historical guardrail versus live PR state — 2026-12-09

This contract's PR #108-only and draft/unmerged requirements in §§3, 9 and 11 are preserved as the original owner-approved execution guardrails. They are no longer a description of live repository state: PR #108 is CLOSED/MERGED at 34b953816156840b5568ec7bb0b771b8b8c97300.

The final recorded PR head 8b4e9d54c405dbcc04fff3b9e8da5aae525c4d9e had run #46353449115 with Web, Architecture, Android, Cross-platform encrypted backup restore and Integrated regression successful; Production geocoder verification was skipped. Do not represent that as six of six gates passed.

The merge conflicts with the original draft/unmerged guardrail. The repository fact is recorded without inferring retroactive owner authorization. This historical contract does not authorize new implementation, a follow-up PR or any further merge.
