# Implementation and CI Working Rules

**Authority:** This document is the repository's normative execution rule for implementation and CI work. It governs how approved work is carried out; it does not approve product scope or override product, architecture, persistence, security, or acceptance contracts.

## Operating principle

Find the failure, fix the underlying cause, verify the targeted behaviour, then validate the whole system. Minimise wasted cycles; never minimise correctness.

## Required workflow

1. **Inspect before editing.** Read the latest workflow result, identify the exact failing job, test, assertion, and relevant logs/source. Do not infer a cause from a timeout or a summary label alone.
2. **Group by demonstrated root cause.** When multiple failures share a confirmed underlying cause, make one coherent correction and verify all affected behaviours. Do not batch unrelated speculative changes.
3. **Prefer targeted verification first.** Run the smallest test set that exercises the changed behaviour and its relevant regression boundary.
4. **Run full required CI after targeted success.** Do not treat a targeted pass as a substitute for the repository's required full gates.
5. **Parallelise independent checks where practical.** Architecture, Web and Android checks may run concurrently when they do not depend on one another.
6. **Improve diagnostics rather than hiding failures.** Replace blind waiting with observable readiness, explicit state, useful logs, and bounded timeouts where appropriate. Do not merely increase timeouts to mask a missing signal.
7. **Avoid wasted work.** Reuse current evidence, avoid rerunning unaffected checks after every edit, group related corrections, and avoid unnecessary commits. Preserve a clear, reviewable change history.
8. **Preserve test strength.** Never delete, skip, weaken, loosen, or bypass acceptance/regression tests to obtain a green build. Do not change expected behaviour to fit a faulty implementation.
9. **Preserve approved scope.** Do not introduce product capabilities, business rules, calculations, fields, persistence/state systems, or architectural changes without the required user approval. Fix defects within the approved contract.
10. **Record evidence honestly.** Update the relevant verification matrix against the exact tested commit and workflow run. Use only: Passed, Failed, Blocked, Not verified, or Out of scope. A test inventory is not proof; a success message or rendered screen is not proof of durable persistence.
11. **Respect delivery controls.** Keep the PR draft and unmerged until the user explicitly authorises merge. Do not open extra implementation PRs where the approved plan calls for one comprehensive PR.
12. **Separate automation from device acceptance.** CI/emulator results do not prove physical-device, OEM, live-account, or other external acceptance. Record those separately and do not claim them as passed.

## Failure-handling sequence

For each CI failure:
1. Capture the run ID, tested commit, failed job and failing test/assertion.
2. Read the relevant log segment and source/test setup.
3. State the evidence-supported root cause; label any remaining explanation as a hypothesis.
4. Make the smallest coherent in-scope correction.
5. Run targeted tests covering both the failure and its regression boundary.
6. If targeted tests pass, run the full required CI suite.
7. Update evidence and report what passed, failed, remains unverified, and why.

## Scope and authority

This is an execution-efficiency rule, not a product contract. Existing product and technical owner contracts remain authoritative. User approval is required for scope expansion, product/business-rule changes, calculation semantics, persistence or state architecture changes, capability removal, and PR merge.
