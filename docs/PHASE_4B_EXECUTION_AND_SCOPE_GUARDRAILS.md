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

The following remain outside this Phase 4B workstream unless the owner explicitly approves them: unapproved new business features or expense categories, predictive calculations, fleet/multi-driver workflows, unrelated Admin restructuring or UI redesign, wholesale bootstrap or persistence rewrites, parallel frameworks, and unrelated cleanup. This Phase 4B boundary does not override the separately approved financial scope in Addenda J/K/L: separate Operating and Full-Cost Breakeven outputs, the shared 18-month pre-business recovery pool, fixed monthly Driver Target, and calendar-day Passbook pacing remain governed by their owner contracts and calculation acceptance matrix. Historical Fuel maturation/backfill was completed by merged PR #116 and is not a deferred Phase 4B task. Physical-device/OEM acceptance remains deferred until Stage A software readiness. Live Dropbox OAuth, account-backed upload, remote discovery/download and restore are mandatory Stage A software acceptance under the root EXECUTION_CONTRACT.md, not phone-only/manual deferrals. Current owner-performed Android evidence covers connection, encrypted upload, remote history discovery, same-device restore, record inspection and checkpoint clearance; standalone download and cross-device recovery remain unproven. CI must never be represented as proving live account operations.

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
12. **PR protection and status reconciliation (2026-12-11):** PRs #115–#120 are merged. The earlier draft/unmerged instructions for those PRs are historical and superseded by the actual GitHub merge records. PRs #129, #130, #133, #134 and #138 remain open/draft/unmerged; PRs #135–#137 remain open/unmerged as superseded validation checkpoints. No currently open draft PR is authorized to merge or change draft status by this status correction.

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
7. PR #119 and PR #120 were merged on 2026-12-07. This historical hold instruction is superseded by their actual merge records; their merges do not by themselves close every Phase 4B acceptance group.

Only after these conditions are met may Phase 5 Log Book begin. This document does not authorize Phase 5 to start early.

## 7. Current execution status

At the time this plan was added, workflow run [#47715929386](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47715929386) was run for PR #119 head `ef5c1dfa09127bcad224dab7952529670b511b01`. Architecture and web passed; Android and integrated regression failed; cross-platform encrypted backup/restore and production geocoder verification were skipped. This run is **not green** and does not satisfy the final freeze gate.

The first immediate action is to diagnose the Android failure in `AdminFormsCapacitorAcceptanceTest.replacementAdminFormsUseRoomBackedWebView` at the prepayment-preview assertion, establish its actual cause from the instrumentation report and production behavior, and fix only the demonstrated in-scope cause. The integrated regression failure is downstream of the Android failure and must be rerun after the underlying Android failure is corrected. The skipped gates must subsequently be executed under the required workflow conditions.


## Batch 3 closeout update — 2026-12-07

Batch 3 (Migration, backup and restore; Groups 9, 10 and 13) implementation evidence is complete on the branch candidate described by this historical checkpoint. The ownership inventory contains exact browser/native owner test names for all 11 owners and distinguishes shared rollback transaction proofs from owner-specific semantic/round-trip proofs. Room v1→v2 and v2→v3 migration rollback/retry are covered; browser v4→v6 upgrade abort/retry is covered by `tests/storage-migrations.test.ts` (`aborts a browser schema upgrade atomically and retries through the production schema`). The exact-head CI and closure status for each batch must be read from the latest conformance matrix and GitHub run metadata, not inferred from this older checkpoint. PR #119 and PR #120 were subsequently merged on 2026-12-07. Phase 4B remains open until all remaining group exit criteria are proven; Phase 5 is not authorized.
