# Repository-wide agent instructions

## Mandatory policy preflight

Before discussing, defining, changing, or planning project scope—or before producing an execution plan—read the complete `PROJECT_SCOPE_GUARDRAILS.md` and follow it.

Before inspecting or changing implementation code, read both complete root-level policy documents:
1. `EXECUTION_CONTRACT.md` — controlling execution, release sequencing, verification, reporting, protected-work and live-integration policy.
2. `PROJECT_SCOPE_GUARDRAILS.md` — controlling full-objective interpretation, scope preservation, approval boundaries, minimum-sufficient-change and scope-compliance policy.

These requirements apply to every human- or AI-assisted task, not only architecture work. If either document is unavailable or unreadable, stop the affected work and report the blocker.

Also inspect the current branch and exact HEAD, relevant open PR metadata, protected PR/group state, and latest applicable CI. Identify the authorized slice, outstanding acceptance requirements, dependencies and protected work before editing. Reuse existing implementation and evidence; do not restart or conduct a redundant broad audit.

## Authority and conflict handling

- Preserve the complete user-approved objective and all approved decisions. Do not narrow, broaden, reorder, defer, or reinterpret scope without explicit user approval.
- Do not over-engineer; use the minimum sufficient change justified by demonstrated requirements and actual coupling.
- Separate discovery, approval, implementation, verification and closure. A discovered gap is not authorization to implement it.
- Follow `EXECUTION_CONTRACT.md` for execution discipline, release sequencing, exact-head CI, reporting and required live integrations.
- Follow `PROJECT_SCOPE_GUARDRAILS.md` for full-objective traceability, no unilateral scope changes and mandatory scope-compliance checks.
- The execution contract's current Dropbox requirement governs over older historical statements that described live Dropbox acceptance as deferred/manual. Live OAuth, account upload, remote discovery/download and restore are software acceptance, not phone-only work.
- Physical-device/OEM testing is the only activity deferred until software readiness; UI polishing follows physical-device testing. Do not defer software functionality, rendered verification, integration, persistence, recovery or backup/restore acceptance to phone testing.
- If the two policy documents or owner contracts do not resolve a conflict, preserve the latest explicit user-approved decision, report the exact conflict and stop only the affected change. Continue independent authorized work.

## Non-negotiable protections

- PR #139 and PR #141 must remain open, draft and unmerged until the owner explicitly authorizes otherwise. Do not modify either protected branch, its commits, files or metadata as part of unrelated work.
- Phase 4B Group 2 remains open unless the owner explicitly authorizes closure.
- Never merge or close a PR, change a protected PR's draft status, close a group/phase, or declare a group/phase complete without explicit owner authorization.
- Preserve all existing product, architecture, security, persistence, transaction, recovery, parity, backup/restore and data-integrity acceptance requirements. Never weaken, skip, downgrade, mock or replace required real behavior/evidence with inferred success.
- Do not claim implementation or acceptance from code changes, tests added, partial CI or an unverified assumption.

## Implementation and verification

Deliver the largest sensible cohesive slice that can be implemented and verified safely without unrelated scope. Define expected behavior, implement against existing architecture, add focused regressions, verify rendered surfaces and real integrations where applicable, verify persistence/recovery/data integrity, and update the owning documentation and acceptance evidence. Keep implementation and verification statuses distinct.

For CI, use the actual required jobs defined by the current workflow. Record every required job against the exact tested commit. Any new commit invalidates prior exact-head evidence; run all six required gates on the new final head whenever a full six-gate result is required. Do not rerun a still-valid exact-head result without a reason.

For Dropbox, mocks prove controlled code paths only. They do not prove live OAuth or account-backed backup/restore. Complete the real supported OAuth/account workflow. Never request or commit passwords, OAuth tokens, client secrets or recovery secrets. If account access or external approval is unavailable, record the precise blocker and continue independent software work.

## Completion report

Report actual changes and results, exact branch and commit SHA, tests and rendered/integration/data-recovery evidence, all six required CI jobs individually when applicable, remaining acceptance gaps, blockers, and protected PR/group status. Never imply that a PR is merged, a group/phase is closed, or a requirement is accepted unless the evidence and explicit authorization support that statement.
