# Phase 4B — Execution Plan and Scope Guardrails

**Status:** owner-authorized operating plan, 2026-12-07  
**Implementation branch:** `feature/shared-foundation-phase4b`  
**Pull request:** #119 (draft; must remain unmerged unless the owner explicitly authorizes merging)  
**Acceptance authority:** [Phase 4B Shared Foundation Conformance Matrix](PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md), [Shared Foundation Enforcement Contract](SHARED_FOUNDATION_ENFORCEMENT_CONTRACT.md), and the owner contracts indexed in [Contract Index](CONTRACT_INDEX.md).

This document governs how the remaining Phase 4B work is executed. It does not add product scope, weaken any technical contract, replace the 16-group matrix, or declare any group complete.

## 1. Objective and fixed scope

Complete the existing shared-foundation capabilities across the current PWA/browser and Android native/overlay runtimes, with evidence for all 16 acceptance groups in the conformance matrix.

The work is limited to closing documented Phase 4B gaps in:
- authoritative persistence ownership and transaction boundaries;
- atomic durability, idempotency, stale revisions, concurrency and outbox replay;
- startup/resume/process recovery and operational-time/GPS correctness;
- offline-first networking and browser/native command/state parity;
- feature registration, migrations, backup participant discovery, restore validation and rollback;
- bounded/private diagnostics, architecture enforcement, native overlay form parity and the canonical 19-form lifecycle.

The following remain outside this Phase 4B workstream unless the owner explicitly approves them: unapproved new business features or expense categories, predictive calculations, fleet/multi-driver workflows, unrelated Admin restructuring or UI redesign, wholesale bootstrap or persistence rewrites, parallel frameworks, and unrelated cleanup. This Phase 4B boundary does not override the separately approved financial scope in Addenda J/K/L: separate Operating and Full-Cost Breakeven outputs, the shared 18-month pre-business recovery pool, fixed monthly Driver Target, and calendar-day Passbook pacing remain governed by their owner contracts and calculation acceptance matrix. Historical Fuel maturation/backfill was completed by merged PR #116 and is not a deferred Phase 4B task. Physical-device/OEM acceptance, live Dropbox OAuth/account operations and owner-run real restore remain separately documented manual acceptance activities; CI must never be represented as completing them.

## 2. Execution model: four coherent batches

The batches are dependency-aware work groupings, not permission to implement unrelated work. Audit the complete matrix first, then prioritize shared root causes so one production fix can close evidence gaps in several groups.

### Batch 1 — Establish the verified gap register
- Reconcile all 16 groups against the exact branch head and current production source.
- For each gap, record the production owner/path, observable required behavior, existing tests, missing test/evidence, dependencies and whether it is automated or manual.
- Distinguish a true software blocker from a manual acceptance limitation or optional improvement.
- Do not change production code merely to make the audit look complete.

**Exit:** one deduplicated, evidence-linked gap register with dependencies and batch assignments.

### Batch 2 — Shared durability and cross-runtime parity
- Address related authoritative-store, atomicity, idempotency, stale-revision, concurrency, outbox replay, lifecycle/recovery, operational-time, GPS, offline and PWA/native parity gaps together where they share existing owners.
- Preserve existing Room, IndexedDB, command, event, revision, outbox, GPS, network and lifecycle boundaries.
- Prove important failure paths with targeted failure injection and durable reopen/replay assertions, not only happy-path UI assertions.

**Exit:** every assigned software gap has production-path evidence and appropriate positive, negative, concurrency or failure-recovery tests.

### Batch 3 — Migration, backup and restore
- Produce a cross-runtime inventory linking feature registration, schema/migration ownership, backup participant, serialized record shape and restore validator.
- Verify unknown/omitted participant behavior, compatibility, retry/interrupted migration, validation and rollback.
- Exercise feature side-record ownership where the record is independently persisted or restored.
- Keep browser and native evidence distinct where their storage mechanisms differ, and explicitly test semantic parity where the interchange contract requires it.

**Exit:** one reconciled inventory and passing automated compatibility/restore proofs for all in-scope software participants.

### Batch 4 — Diagnostics, architecture and form conformance
- Verify diagnostics retention, privacy/redaction, bounded behavior and failure isolation end to end across registered entry points.
- Enforce TypeScript/Kotlin boundaries with positive and negative fixtures.
- Verify native overlay presentation and the canonical 19-form lifecycle with shared lifecycle coverage plus explicit per-form registration/action/persistence evidence.
- Record physical-device/OEM limitations separately; emulator success is not physical-device acceptance.

**Exit:** every assigned software gap is evidenced, architecture checks pass, and manual limitations are accurately recorded.

### Final freeze — Exact-head acceptance
- Stop implementation changes and identify the exact final commit SHA.
- Run all six required CI gates against that exact head: architecture, web/PWA, Android, cross-platform encrypted backup/restore, production geocoder verification, and integrated regression.
- If any required gate fails or is skipped contrary to the workflow's required policy, diagnose the root cause, make a focused correction, validate it, freeze the new head and rerun the complete required gate set.
- Record run URL, head SHA, job conclusions and any explicit manual limitations in the matrix.
- Do not claim Phase 4B closure until the matrix exit gate is satisfied.

## 3. Mandatory scope guardrails

1. **Acceptance-gap rule:** every implementation change must identify one or more open Phase 4B matrix groups and a specific acceptance gap before code is changed.
2. **Production-owner rule:** name the existing production owner, source path and transaction/lifecycle boundary the change belongs to. Prefer repairing the owner over adding a second implementation.
3. **No parallel architecture:** reuse existing Room, IndexedDB, repository, command, outbox, GPS, network, lifecycle, backup, diagnostics and form owners. No competing framework or duplicate source of truth.
4. **No unrelated work:** no opportunistic refactors, mass file moves, wholesale bootstrap rewrites, UI redesigns, new product features or cleanup unrelated to a named acceptance gap.
5. **No test weakening:** do not delete or relax meaningful assertions, reduce coverage, broaden suppressions, alter package limits, or change fixtures merely to make CI green. A test fixture may be corrected only when evidence shows it violates the existing product/contract preconditions.
6. **Root-cause rule:** diagnose the failing production behavior, test setup or environment before changing code. Fix the underlying cause; do not hide a failure by skipping or quarantining a required test.
7. **Evidence rule:** a passing isolated test does not close a group. Link production paths to tests and observable outcomes; distinguish automated evidence from manual acceptance.
8. **No assumed parity:** independent browser and Android passes do not prove cross-runtime parity. Compare the same committed business outcome/revision or the canonical interchange semantics where required.
9. **No assumed backup completeness:** manifest shape or participant count alone does not prove safe restore. Prove participant discovery, validator mapping, compatibility, failure handling and rollback.
10. **No false completion:** a matrix row remains partial/open until its stated evidence and exit conditions are met. A green CI run proves only the jobs and tests it actually executed.
11. **No gate bypass:** all six required gates must pass on the exact final head. Skipped jobs are not passes where the required workflow policy expects execution.
12. **PR protection:** PR #119 remains draft and unmerged. PRs #116, #117 and #118 remain untouched/draft/unmerged as previously directed. No PR is merged without explicit owner authorization.

## 4. Scope-change and stop protocol

If a discovered issue appears to require work outside the fixed scope, stop before implementing it. Record:
- the observed issue and evidence;
- the affected production owner and acceptance group;
- whether it is a release blocker, an in-scope dependency, a manual limitation or an optional improvement;
- the smallest in-scope containment or deferral option;
- the proposed scope change and its impact on time, risk and acceptance.

Present that assessment to the owner and wait for explicit authorization before expanding scope. A technical discovery does not itself authorize a new workstream. If a safe in-scope correction is possible, keep it narrow and document the rationale in the gap register.

## 5. Efficient implementation and CI discipline

- Audit before coding; consolidate duplicate symptoms into shared root causes.
- Prefer the largest coherent implementation slice that closes related, already-approved gaps without mixing unrelated owners.
- Before a full CI run, inspect the diff, run the narrowest relevant unit/instrumentation/build checks available, and verify no acceptance assertion was weakened.
- Avoid repeated full CI runs while the branch is actively changing. Run full CI at stable checkpoints and once more after the final freeze.
- If CI fails, identify the failing test/job and failure mechanism from its report/logs. Do not infer the cause from a summary status alone.
- Keep commits reviewable and cohesive; do not create a commit solely to make activity visible.
- Update the conformance matrix as evidence is gained, including exact commit and run references. Never rewrite historical evidence as if it came from a newer head.

## 6. Phase 4B exit criteria

Phase 4B may be declared complete only when:
1. all 16 matrix groups have explicit current production-path mappings;
2. all applicable automated positive, negative, concurrency, failure-injection, migration and restore checks pass;
3. there is no unresolved software blocker, or a narrowly described exception has explicit owner approval and does not contradict a normative contract;
4. TypeScript and Kotlin architecture enforcement passes;
5. all six required CI gates pass on the exact final head;
6. physical-device/OEM, live Dropbox and owner-run restore limitations are accurately documented and not misrepresented as CI passes;
7. PR #119 remains draft/unmerged until the owner separately authorizes a merge.

Only after these conditions are met may Phase 5 Log Book begin. This document does not authorize Phase 5 to start early.

## 7. Current execution status

At the time this plan was added, workflow run [#47715929386](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47715929386) was run for PR #119 head `ef5c1dfa09127bcad224dab7952529670b511b01`. Architecture and web passed; Android and integrated regression failed; cross-platform encrypted backup/restore and production geocoder verification were skipped. This run is **not green** and does not satisfy the final freeze gate.

The first immediate action is to diagnose the Android failure in `AdminFormsCapacitorAcceptanceTest.replacementAdminFormsUseRoomBackedWebView` at the prepayment-preview assertion, establish its actual cause from the instrumentation report and production behavior, and fix only the demonstrated in-scope cause. The integrated regression failure is downstream of the Android failure and must be rerun after the underlying Android failure is corrected. The skipped gates must subsequently be executed under the required workflow conditions.


## Batch 3 closeout update — 2026-12-07

Batch 3 (Migration, backup and restore; Groups 9, 10 and 13) implementation evidence is complete on the current branch candidate. The ownership inventory now contains exact browser/native owner test names for all 11 owners and distinguishes shared rollback transaction proofs from owner-specific semantic/round-trip proofs. Room v1→v2 and v2→v3 migration rollback/retry are covered; browser v4→v6 upgrade abort/retry is covered by `tests/storage-migrations.test.ts` (`aborts a browser schema upgrade atomically and retries through the production schema`). The only remaining Batch 3 action is the final six-gate CI run on the exact updated head. Batch 2 and Batch 4 remain untouched. Phase 4B remains open and Phase 5 is not authorized. PR #119 remains draft/unmerged.

## Current scope-status clarification — Fuel historical maturation — 2026-12-09

The historical statement in §1 that “Fuel historical backfill remains deferred” described the Phase 4B scope boundary before the separately authorized Fuel historical maturation slice. That slice is now implemented and merged in PR #116 (merge commit 3f014e616b816356d6fc975d671e2c4c9e4714ec); all six required CI jobs passed on PR head 9f9a7c368d5b42ab9727aa94054c19b2f6598a3c in run #47583590255. It must not be described as unimplemented or currently deferred.

This does not add Fuel historical maturation to Phase 4B or authorize further Fuel work within Phase 4B. The merged projection is part of the existing baseline. Any new Fuel change must still map to a currently open owner requirement and be explicitly authorized. The separate Fuel GPS retry-count mismatch and missing Fuel location-status presentation remain open in the canonical whole-product register (WPR-0074 and WPR-0100). Physical phone/OEM acceptance remains a separate manual gate.

## Current merged PR and Batch 3 closeout reconciliation — 2026-12-09

The PR-state restrictions and status statements above describe the execution plan when it was authored; they are historical, not current repository metadata. Live GitHub state now confirms:
- PR #116 merged at `3f014e616b816356d6fc975d671e2c4c9e4714ec`; Fuel historical maturation is implemented and is no longer deferred.
- PR #117 merged at `e0bee203d85483ceeb1149ced7e4c4b68d9e9e29`; the separate Operating/Full-Cost outputs are merged.
- PR #118 merged at `7cefdfca6c988145bdead2ee8585d3474626fc01`; Performance P&L/source-readiness composition is merged.
- PR #119 merged at `12605d7a2b3e51debdf9e0b4d46ffc568fbc0cd2`; exact head `7f23642d40ff7cfd1a4d21f264e00e314305a2f5` passed all six gates in run #47738000078.
- PR #120 merged at `a06df8970375b0270198c6280f4ff7b0bf24d971`; exact head `a5b2880700e985f0e58b94daa400f11e86136cd7` passed all six gates in run #47749925462.

Batch 3 (Groups 9, 10 and 13) is complete at its defined software acceptance scope. Group 10's common Browser/Room rollback transaction tests and per-owner semantic/round-trip evidence are sufficient for the shared transaction model; a separate rollback transaction per owner is not required. The broader integrated all-owner graph remains separately tracked under WPR-0056/G-16.

Phase 4B itself remains open. Batch 2 Groups 1, 2, 4–8 and Batch 4 Groups 11, 15 and 16 remain to be reconciled/closed; Group 14 remains the final exact-head release gate. This does not authorize Phase 5, further implementation, retargeting or merging. PR #126 is a separate open draft PR. Historical user restrictions and the actual merged repository facts are both retained; no retroactive authorization is inferred.
