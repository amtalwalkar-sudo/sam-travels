# Repository-wide agent instructions

These instructions apply to every human- or AI-assisted implementation task in this repository.

## Mandatory first step

Before inspecting or changing implementation code, read the complete root-level `EXECUTION_CONTRACT.md`. It is the controlling repository execution policy and is mandatory, not optional guidance. If either file is unavailable or unreadable, stop implementation and report that blocker.

Also inspect the current branch and exact HEAD, relevant open pull request(s), their draft/merge state, and the latest applicable CI run. Identify the user-authorized slice, outstanding acceptance requirements, dependencies, and protected work before editing. Reuse existing implementation and evidence; do not restart or conduct a redundant broad audit.

## Authority and conflict handling

- Follow approved product decisions and the relevant normative owner contracts for domain behavior, architecture, security, persistence, transactions, compatibility, and data integrity.
- Follow `EXECUTION_CONTRACT.md` for execution discipline, scope, release sequencing, verification, reporting, and protected-work rules.
- Do not interpret historical plans, stale PR descriptions, old deferrals, or prior assistant proposals as authorization to narrow or expand the latest user-approved scope.
- Where older documents say live Dropbox account/OAuth, upload/download, or restore acceptance is deferred/manual, treat those statements as superseded by the current execution contract: live Dropbox is required software acceptance and is not a physical-phone task. Preserve historical records, but never present the old deferral as current policy.
- Physical-device/OEM testing is the only activity deferred until software readiness. UI polishing follows physical-device testing. No software functionality, rendered verification, integration verification, persistence, recovery, or acceptance may be deferred to phone testing.
- If requirements conflict and the execution contract does not resolve the conflict, stop only the affected change and report the exact conflicting sources and smallest decision required. Continue independent authorized work.

## Non-negotiable protections

- Never merge or close a pull request, change a protected PR's draft status, close a group/phase, or expand scope without explicit user authorization.
- PR #139 must remain open, draft, and unmerged. Do not modify its branch, commits, files, metadata, or description as part of unrelated work.
- Phase 4B Group 2 remains open unless the user explicitly authorizes closure.
- Preserve all existing acceptance requirements. Never weaken, skip, downgrade, mock, or replace real behavior/evidence with inferred success.
- Do not claim implementation or acceptance from code changes, test additions, partial CI, or an unverified assumption.

## Implementation and verification

Deliver the largest sensible cohesive slice that can be implemented and verified safely, without unrelated scope. Define expected behavior, implement against existing architecture, add targeted regressions, verify rendered surfaces and real integrations where applicable, verify persistence/recovery/data integrity, and update the owning documentation and acceptance evidence. Keep implementation and verification statuses distinct.

For CI, use the actual required jobs defined by the current workflow. Record each job and result against the exact tested commit. A new commit invalidates prior exact-head CI evidence; rerun all six required gates on the new final head when a full six-gate result is required. Do not rerun a still-valid exact-head result without a reason.

For Dropbox, mocks prove controlled code paths only. They do not prove live OAuth or account-backed backup/restore. Complete the real supported OAuth/account workflow and live integration acceptance as software work. Never request or commit passwords, OAuth tokens, client secrets, or recovery secrets. If credentials, account access, or external approval are unavailable, record the precise blocker and continue independent authorized work.

## Completion report

Report actual changes and results, exact branch and commit SHA, tests and rendered/integration/data-recovery evidence, all six required CI jobs individually when applicable, open acceptance gaps, blockers, and protected PR/group status. Never imply that a PR is merged, a group/phase is closed, or a requirement is accepted unless the evidence and explicit authorization support that statement.
