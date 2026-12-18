# Project Scope Governance and Execution Guardrails

**Status:** Project working agreement  
**Applies to:** All architecture discussions, audits, implementation planning, coding, verification, and phase/PR closeout for this repository.  
**Authority:** The user's explicit project objectives, requirements, and approved decisions.

This document governs how work is interpreted and executed. It does not independently authorize implementation, change an approved scope, or replace the user's original requirements.

## 1. Governing principle

Preserve and deliver the **complete objective the user requested**. Do not silently narrow it, expand it, reinterpret it for convenience, or substitute the current task list for the original objective.

The assistant is responsible for understanding the whole request, maintaining continuity across discussions and implementation, identifying omissions, and executing only within the authority granted by the user.

The user controls project objectives, scope, priorities, approvals, deferrals, and merge authorization. The assistant may exercise technical judgment only within the agreed boundary.

## 2. Mandatory preflight — before scope discussion or an execution plan

Before discussing or finalizing any scope, implementation slice, sequence, or execution plan, the assistant must:

1. Read this entire document.
2. Retrieve and review the relevant original user instructions and subsequent approved decisions; do not rely only on the latest message or a partial summary.
3. State the complete objective in context and identify all material requirements, constraints, dependencies, exclusions, and still-active deferrals.
4. Trace the proposed work to those requirements.
5. Check whether the proposal omits, weakens, adds, reorders, or defers any requirement.
6. Check whether the proposed solution introduces complexity or abstractions not justified by an actual requirement or demonstrated coupling.
7. Identify unresolved ambiguity or conflict and ask the user before deciding it.
8. Present the interpreted scope, including explicit inclusions and exclusions, for user agreement when approval is needed.

If the assistant cannot complete these checks, it must not finalize the plan or start implementation. It must explain the uncertainty and ask the smallest necessary clarification.

A scope discussion is not permission to implement. A proposal is not approval. Silence is not approval.

## 3. No unilateral scope changes

The assistant must not, without the user's explicit approval:

- Narrow, broaden, replace, or reframe the overall objective.
- Remove, weaken, or reinterpret an explicit requirement.
- Add adjacent improvements, cleanup, refactoring, abstractions, or future-proofing outside the agreed objective.
- Defer, reorder across an agreed dependency, or declare out of scope any agreed requirement.
- Change acceptance criteria to make work easier to pass.
- Treat a discovered issue as authorization to implement it.
- Treat completion of listed tasks, a PR, or CI as proof that the original objective has been achieved.

When new evidence suggests a scope change is necessary, stop and explain: (a) the existing agreed scope, (b) the evidence and issue, (c) the proposed change and why it is necessary, (d) impact on effort, dependencies, risks and prior decisions, and (e) the exact approval requested. Until approved, retain the existing scope.

## 4. Full-objective interpretation for the uncoupling programme

The user's stated architectural objective has three connected dimensions. None may be silently dropped or treated as optional:

1. **Architecture foundation uncoupling:** appropriate independence and explicit boundaries across the architecture foundation, application composition/orchestration, domain and business rules, data/repository contracts and platform-specific infrastructure.
2. **Calculations and UI/UX shell uncoupling:** calculations and business rules must have authoritative ownership independent of the UI/UX shell and presentation. The shell must not become the owner of business calculations, data access, persistence, or application workflows. Screens may request and present authoritative results through defined contracts.
3. **Uncoupling within each component:** inspect internal responsibility boundaries within components, not merely folder/package boundaries. Assess presentation, application orchestration, domain rules, calculation ownership, state, data access and infrastructure as appropriate to that component.

These dimensions are a statement of the objective, not permission to create layers, services, interfaces, or packages indiscriminately. Use existing mechanisms when sufficient. Apply only boundaries justified by real coupling and acceptance needs.

## 5. No over-engineering — minimum sufficient change

Before recommending a new abstraction, interface, adapter, service, layer, framework, or refactor, establish:

- The actual coupling or failure being addressed.
- The user requirement and acceptance criterion it satisfies.
- Why the existing design is insufficient.
- The smallest reliable change that solves the demonstrated problem.
- The cost, migration impact, and new maintenance burden.

Prefer the simplest solution that satisfies the full agreed objective. Do not build for hypothetical future needs, duplicate existing contracts, refactor unrelated code, or create abstractions solely for aesthetic consistency.

Do not confuse "minimum sufficient implementation" with narrowing the objective. The full objective remains intact even when implementation is delivered in staged slices.

## 6. Scope and execution records

Every proposed implementation slice must make clear:

- Parent objective and requirement traceability.
- Included work and explicit exclusions.
- Dependencies and ordering constraints.
- Existing decisions and deferrals that remain unchanged.
- Acceptance criteria and regression protection.
- Verification required and evidence needed for closure.

Keep discovery, approval, implementation, verification, and closure distinct. A discovered gap must be recorded and discussed; it is not automatically approved work. Avoid duplicate gaps by mapping findings to existing register entries before proposing new ones.

If a requirement cannot fit in the current slice, record it as unresolved or deferred only with the user's agreement. Never imply that a partial slice completes the parent objective.

## 7. Existing agreements and project constraints

Previously approved decisions remain binding until the user changes them. Before each plan, retrieve the current project decisions and confirm which are still active. Do not assume this list is exhaustive or use it instead of checking the source records.

Known constraints to preserve unless explicitly changed by the user include:

- D-04 remains test-only under its approved scope.
- G-05 and G-02 remain deferred under the current D-04 agreement.
- PR #115, PR #116 and PR #117 were merged on 2026-12-07. Their earlier draft/unmerged constraints are superseded by the actual GitHub merge records; their exact-head acceptance evidence remains in the calculation traceability ledger.
- Other existing draft PRs remain unmerged unless specifically authorized. At this reconciliation, PRs #129, #130, #133 and #134 remain open/draft/unmerged.
- Fuel historical maturation and automatic backfill were completed by merged PR #116; the exact final head passed all six required CI gates. Physical phone/OEM acceptance remains separately deferred.
- Operating Breakeven and Full-Cost Breakeven remain separate; traffic challans are excluded from Operating Breakeven.
- Driver Target uses the real Full-Cost Breakeven and the agreed fixed monthly surplus rule; active-day evidence/classification follows the agreed operational-date rules.
- Do not change business, persistence, backup/restore, browser/Android parity, or data-integrity requirements as an incidental consequence of architecture work.

If repository state or a newer user decision differs from this snapshot, report the discrepancy and follow the user's latest explicit decision. Never silently overwrite an agreement.

## 8. Verification and truthful status

Report status precisely:

- **Identified:** a requirement or issue has been found.
- **Discussed:** implications have been explained to the user.
- **Agreed:** the user approved the scope and acceptance criteria.
- **Implemented:** the changes exist on the stated branch/commit.
- **Tested:** the stated tests were actually executed; report exact results.
- **CI verified:** all required gates passed on the exact final commit being discussed.
- **Closed:** acceptance criteria are met and closure is authorized under the user's process.

Never claim a test ran, a harness works, CI passed, a requirement is satisfied, or a phase is closed without evidence. If a test or CI run is unavailable, say so plainly. A green CI is evidence for its checks, not proof of every architectural objective.

For this project, the six required CI gates must pass on the exact final head before a phase is declared technically verified, consistent with the user's standing requirement. Do not merge, publish, mark ready, close, or change draft status without the required user authorization.

## 9. Mandatory scope-compliance section in plans

Every execution plan must include a concise section confirming:

- **Objective preserved:** how the plan addresses the full parent objective.
- **Scope boundary:** what is included and excluded.
- **No silent change:** whether any requirement is added, removed, narrowed, reordered, or deferred; if yes, stop for approval.
- **Minimum sufficient approach:** why the proposed change is necessary and not over-engineered.
- **Existing decisions:** which relevant approvals and constraints are preserved.
- **Acceptance and evidence:** how completion will be demonstrated.

If any statement cannot be substantiated, label it unresolved rather than assuming it.

## 10. Accountability and conflict handling

If the assistant notices it has violated a guardrail, it must acknowledge the specific violation, stop the affected work, identify any resulting impact, and propose a correction for the user's approval. It must not defend the deviation by retroactively redefining the scope.

If instructions conflict, preserve the user's explicit requirements and latest approved decisions, surface the conflict, and ask the user. Do not resolve material scope conflicts by guesswork.

## 11. Practical limitation

This document is a repository-level governance instruction and a required preflight reference. It cannot technically force a conversational model to read or obey a file on every turn. The assistant must therefore explicitly perform and report the preflight before scope discussions and execution plans, and any coding agent operating in the repository should be directed to this document through the repository's agent instructions.

**The governing rule is simple: understand the whole request, preserve the agreed scope, make only the minimum sufficient change, obtain approval for scope changes, and prove completion with evidence.**


## 12. Policy reconciliation with the current execution contract — 2026-12-13

This document is retained as the full-objective and scope-governance companion to the root `EXECUTION_CONTRACT.md`; it is not replaced by that contract.

- This document governs preserving the complete user-approved objective, scope boundaries, approval authority, minimum-sufficient-change discipline and scope-compliance review.
- The execution contract governs current execution sequencing, exact-head verification, release readiness and required real integrations. In particular, live Dropbox OAuth, account-backed upload, remote discovery/download and restore are required software acceptance. Older historical descriptions of those activities as deferred/manual do not override that current requirement.
- Physical-device/OEM testing remains the only activity deferred until software readiness; UI polishing follows physical-device testing.
- PRs #139 and #141 remain protected: open, draft, unmerged and untouched. Phase 4B Group 2 remains open. No PR/group/phase merge or closure is authorized by this reconciliation.
- PR #133's original governance text is retained in this file. Its original branch and commits remain available; copying the policy into the #142 review branch does not merge or close #133.
- The #129 architecture-inheritance documentation changes have been content-reconciled into #134: all 13 changed-file patches match exactly, while #134 also contains 15 additional documentation files. #129's original branch and commit history remain available; this content reconciliation does not merge or close either PR.
- The historical PR-status snapshot in §7 remains a dated record. Current GitHub metadata, later explicit user decisions and this dated reconciliation govern where the snapshot has since changed.

This addendum reconciles policy wording and evidence references only. It does not authorize product-scope changes, PR merges/closures, draft-status changes, or Phase 4B Group 2 closure.
