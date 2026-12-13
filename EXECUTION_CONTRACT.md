# Sam Travels Immediate Execution Contract

**Status:** Mandatory repository-wide execution policy  
**Effective:** Immediately upon adoption; applies to all subsequent implementation and verification work  
**Owner:** Project owner  
**Companion instructions:** Root `AGENTS.md`

This contract records the project owner's explicit execution instructions. It governs how authorized work is selected, implemented, verified, reported, and protected. It does not itself authorize new product scope, merge a pull request, close a group or phase, or waive any product, architecture, security, data, or acceptance requirement.

## 1. Core execution rule

Deliver at the maximum safe speed while keeping scope controlled and evidence-driven.

Continue from the exact current repository state, existing implementation, current acceptance matrix, known gaps, and already-authorized work. Do not create a new phase, restart the project, replace the existing plan, or conduct another broad audit merely to begin work. Do not stop implementation to produce another plan or audit report.

Before each implementation task:

1. Read this complete contract and root `AGENTS.md`.
2. Establish the current branch and exact HEAD SHA.
3. Inspect relevant open PR metadata, protected PR/group state, and applicable CI status.
4. Identify the active authorized slice and outstanding acceptance requirements from the current owning documents.
5. Identify dependencies, shared interfaces, and protected work.
6. Reuse existing implementation and valid evidence.
7. Select the largest sensible cohesive slice that can be safely implemented and verified.

If the repository state differs from a prior report, use the actual current state. Never invent actions, files, test outcomes, CI results, or approvals.

## 2. Scope and protected-work guardrails

The following rules are mandatory:

1. PRs #139 and #141 remain open, draft, and unmerged until the project owner explicitly authorizes otherwise. Do not modify either protected PR's branch, commits, files, or metadata as part of separate policy or implementation work unless the owner explicitly authorizes that exact change.
2. Phase 4B Group 2 remains open until explicit owner authorization to close it.
3. Do not merge or close any PR, close any group or phase, or declare any group/phase complete without explicit owner authorization.
4. Do not expand scope, introduce new product behavior, or replace the existing plan without explicit owner authorization.
5. Never remove, weaken, skip, downgrade, bypass, or silently defer an acceptance requirement.
6. Never substitute mocks, placeholders, inferred success, fabricated data, or test-only behavior for required real production functionality or live integration evidence.
7. Do not claim completion merely because code changed, tests were added, a subset of tests passed, or only some CI jobs passed.
8. Do not discard existing work, rewrite stable foundations, or restart implementation without concrete evidence and an authorized reason.
9. Keep every PR's changes aligned with its stated objective. Keep unrelated work out of narrowly scoped PRs.
10. Preserve architecture boundaries, data integrity, transactional guarantees, recovery, security, privacy, and backward compatibility.
11. Do not ask the owner to repeat authorization already explicitly given. Ask only when a real product decision, scope change, irreversible/external action, protected-work change, or missing credential/access/approval requires the owner's decision.

## 3. Release sequence and deferral policy

Release readiness is staged:

### Stage A — Software-end production readiness

Complete and verify all authorized software functionality and workflows, integrations, persistence, data integrity, recovery, retry/idempotency, browser–Room parity, backup/restore, rendered user journeys, and applicable acceptance evidence.

This includes real external software integrations, including live Dropbox account/OAuth and backup/restore acceptance. It is not enough for the application to compile or for mocked tests to pass.

### Stage B — Physical phone and OEM testing

Begin physical-device testing only after Stage A software readiness has been demonstrated with recorded evidence. Physical-device/OEM testing is the only activity deferred until after software readiness. Keep emulator/CI results distinct from physical-device results.

### Stage C — UI polishing

UI polishing follows physical phone testing. This sequencing does not defer software behavior, rendered verification, integration checks, or functional acceptance to this stage.

**Only physical phone/OEM testing is deferred.** No software functionality, software integration, rendered-flow verification, persistence/recovery verification, backup/restore, or other software acceptance may be relabeled as a phone-only/manual task or postponed until physical-device testing.

## 4. Maximum-safe-speed implementation method

For each authorized slice:

- Prefer the largest sensible cohesive implementation slice; group shared prerequisites and dependent work where this is safe.
- Define expected behavior and acceptance before implementation.
- Reuse existing architecture, services, adapters, repositories, fixtures, and evidence.
- Implement the production behavior, not merely a test scaffold or placeholder.
- Add focused regression tests for the changed behavior and failure boundaries.
- Verify rendered screens and workflows where user-visible behavior changes.
- Verify persistence, recovery, idempotency, data integrity, browser–Room parity, and real integrations where applicable.
- Update the existing owning documentation, acceptance matrix, gap register, and PR description as the implementation changes their truth.
- Continue to the next ready authorized slice without waiting for a new planning round.

Avoid repeated broad audits, excessive plans, unnecessary tiny PRs, separate documentation-only PRs when documentation belongs in the same implementation slice, repeated investigation, unnecessary abstractions, duplicate tests, and oversized mixed-scope changes.

Parallelize only independent work. Serialize changes that share files, state, interfaces, migrations, or other dependencies.

A blocker on one path does not stop independent authorized work. Record the exact blocked behavior, available evidence, known or unknown root cause, smallest investigation/corrective action, and continue independent work.

## 5. CI and exact-head verification

### 5.1 Required six-gate rule

Use the actual required jobs defined by the repository's current CI workflow; do not invent names or assume the set is unchanged. The current workflow's six required jobs are:

1. `architecture`
2. `web`
3. `android`
4. `Production geocoder verification`
5. `Cross-platform encrypted backup restore`
6. `Integrated regression gate`

If the workflow changes, derive the required set from the current workflow and required-check configuration and record the actual names.

### 5.2 Red CI procedure

When required CI is red:

1. Inspect the failing job, step, logs, test output, and exact tested SHA.
2. Reproduce the failure where feasible.
3. Identify the root cause; distinguish implementation defects from test data/setup, environment, dependency, and configuration failures.
4. Fix the underlying cause. Do not weaken assertions, remove coverage, skip jobs, or downgrade gates to obtain a green result.
5. Add a targeted regression test where appropriate.
6. Commit the correction and record the exact new SHA.
7. Run all six required gates against that exact final SHA.
8. Verify and report the result of every gate on the same SHA.

Any new commit after a six-gate run invalidates that run as final-head evidence. Rerun all six gates on the new final SHA whenever a full six-gate final-head result is required.

Do not rerun a valid exact-head six-gate result unnecessarily. Preserve its run identifier, SHA, and individual job outcomes. Rerun only when the relevant HEAD changes or another concrete reason invalidates the evidence.

### 5.3 Evidence distinction

A green CI run proves only what its jobs actually execute. It does not automatically prove physical-device/OEM behavior, live external account integration, user acceptance, or any requirement not exercised by the run.

## 6. Mandatory Dropbox software integration

Dropbox is a required software integration, not a physical-phone deferral and not merely a manual acceptance gate.

The software implementation and acceptance must cover:

### OAuth and account lifecycle
- Supported OAuth Authorization Code + PKCE flow and callback handling.
- State validation, secure token handling and persistence, refresh/expiry, revocation, reconnect, and failure behavior.
- Secrets stored only in approved secure platform storage; never in business records, backups, logs, repository files, or ordinary preferences.
- Accurate connected, disconnected, expired, revoked, pending, and failed states.

### Backup creation and upload
- Creation of a consistent, valid encrypted backup from the authoritative application data.
- Upload to the authenticated Dropbox account and confirmation based on actual remote response/metadata.
- No false success when creation, transfer, remote verification, or persistence fails.
- Correct retry, collision-safe identity, and retention behavior.

### Remote discovery and download
- Actual remote backup discovery/listing and selection.
- Download of the selected remote artifact.
- Handling of missing, invalid, unsupported, truncated, corrupt, or unauthentic artifacts without replacing valid local data.

### Restore and data integrity
- Restore from the actual downloaded backup through the production restore path.
- Validation, explicit user confirmation, checkpoint-before-replacement, transactional replacement, verification, rollback, and recovery after interruption.
- Verification of records, relationships, references, counts/checksums, and reconciliation as defined by the backup/restore owner contract.
- Preserve the pre-restore state when restore fails.

### Network reliability and truthful state
- Transient network/provider failures, bounded retry/backoff, interruption, duplicate requests, idempotency, pending work, and restart recovery.
- Accurate pending/success/failure status and no duplicate backup or restore effects.
- Respect existing network/security boundaries and user authorization.

### Required evidence classes
Both are required:
1. Controlled automated tests for failure cases, security, retry, idempotency, persistence, and restore integrity.
2. A real live Dropbox integration test through the supported OAuth/account workflow, proving actual account authorization, upload, remote discovery/download, and restore.

Mocks and fake endpoints prove controlled code paths only; they do not prove live integration. If live acceptance fails, distinguish application defects from credentials, configuration, network, provider, or external-account issues. Correct and retest application defects. If account credentials/access or owner action is genuinely unavailable, record the exact blocker and continue independent software work.

Never ask the user to share passwords, OAuth access/refresh tokens, client secrets, or recovery secrets in chat or commit them to the repository.

## 7. Implementation and verification status model

Keep implementation status separate from verification status.

**Implementation status** (choose one):
- Not started
- In progress
- Blocked
- Implemented

**Verification status** (choose the strongest evidence actually obtained):
- Not verified
- Automated verified
- Rendered verified
- Integration verified
- Accepted

For each requirement, record as applicable:

- Requirement and expected behavior.
- Implementation location (file/module/service/screen).
- Tests and exact commands or CI jobs.
- Rendered evidence and user journey.
- Integration evidence, including whether it is mocked or live.
- Persistence, data-integrity, and recovery evidence.
- Result and implementation/verification status.
- Exact commit SHA and CI run identifiers.
- Limitations, failures, and blockers.

Do not mark a requirement Accepted merely because it is Implemented or because automated tests pass when rendered, live integration, data/recovery, or owner acceptance evidence is also required.

## 8. Documentation and acceptance evidence

Documentation and the acceptance matrix must evolve with implementation. Update existing owning documents and evidence records as gaps close. Do not create duplicate competing sources of truth.

Keep requirements visible until their actual acceptance criteria are met. Record approved deferrals accurately and explicitly. Do not retain stale deferral language as current policy after the owner changes that decision.

The following older statements are historical and are superseded by this contract for current execution:
- `DEVELOPMENT_PLAN.md` Phase 6 and Phase 7 statements that real Dropbox account/OAuth acceptance is deferred to a later owner-run/manual stage.
- `docs/PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md` and related historical Phase 4B notes that describe live Dropbox acceptance as a separate owner-run/manual gate.
- PR descriptions or other records that classify live Dropbox as a physical-device, phone-only, or otherwise deferred activity.

These records may retain their historical checkpoint meaning. They must not be used to defer required live Dropbox software integration. Update the relevant owning acceptance records and any active PR description when work in that scope is next touched; do not rewrite unrelated historical records merely to erase their history.

Existing architecture, product, data, persistence, security, transaction/recovery, platform, backup, and feature owner contracts remain authoritative within their domains. This execution contract does not replace or weaken them.

## 9. Blockers and owner decisions

For a blocker, report:
- The exact behavior or acceptance requirement blocked.
- Evidence gathered and exact failing step/result.
- Root cause, or state clearly that it is not yet known.
- Whether the blocker is implementation, test setup/data, environment, dependency, credential/access, provider, or owner decision.
- The smallest investigation or corrective action needed.
- Independent authorized work that can continue.

Ask the owner only for a genuine missing product decision, scope change, irreversible/external action, protected PR/group action, or required credentials/access/approval that cannot be obtained through an already-authorized supported workflow. Do not ask again for authorization already granted.

## 10. Standard execution report

Use this concise evidence-based structure:

### CURRENT STATE
- Branch and exact HEAD SHA.
- Active authorized slice.
- Relevant PR status (open/draft/merged) and Group 2 status.

### IMPLEMENTATION
- Completed changes and locations.
- Work in progress.
- Remaining authorized work and dependencies.

### ACCEPTANCE
- Requirements closed and still open.
- Automated verification.
- Rendered verification.
- Live integration verification.
- Data integrity and recovery verification.

### DROPBOX
- OAuth lifecycle.
- Backup creation/upload.
- Remote discovery/download.
- Restore and integrity.
- Retry/idempotency/interruption recovery.
- Live software integration result or exact blocker.

### CI
For each of the six required gates: actual job name, run/job result, tested SHA, and relevant test evidence. Explicitly identify any missing, skipped, failed, or SHA-mismatched gate.

### GUARDRAILS
- Whether scope changed (must remain no unless authorized).
- PRs #139 and #141 open/draft/unmerged and untouched.
- Group 2 open.
- No unauthorized merge, closure, or phase/group completion.

### NEXT ACTION
- The next largest cohesive authorized slice.
- Dependencies and evidence required.

Report actual results, not intentions or unsupported claims. Do not say "complete", "accepted", "green", "verified", or "ready" beyond the evidence obtained.

## 11. Software readiness gate

Software readiness is established only when all authorized software functionality and acceptance requirements are satisfied, including:

- Production workflows and user-visible behavior.
- Required integrations, including live Dropbox account/OAuth and backup/restore.
- Persistence, data integrity, transaction boundaries, and recovery.
- Retry, idempotency, interruption, and restart behavior.
- Browser–Room parity.
- Rendered user journeys and failure states.
- All required acceptance evidence recorded with exact implementation and verification status.
- No hidden unfinished software requirement or unauthorized deferred software acceptance.
- All six required CI gates passing on the same exact final SHA whenever the final-head gate applies.

Only after this software-readiness evidence may physical phone/OEM testing begin. UI polishing follows physical-device testing. These readiness stages do not authorize merging, closing PRs, closing Group 2, or declaring a phase complete.

## 12. Explicit authorization boundary

This contract is mandatory process policy, not blanket permission for future scope. Continue existing user-authorized implementation work. Preserve all existing approval boundaries. A passing CI run, a draft PR, or a reported readiness result never grants permission to merge, close a PR, close Group 2, close a phase, or expand scope.
