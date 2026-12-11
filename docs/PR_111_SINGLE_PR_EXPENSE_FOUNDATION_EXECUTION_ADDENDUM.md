# PR #111 — Single-PR Assurance and Expense-Foundation Execution Addendum

**Approval date:** 2026-12-02  
**Status:** Owner-approved scope amendment for the existing draft PR #111  
**Delivery vehicle:** PR #111 only — `assurance/application-wide-functional-verification`  
**Authority:** This addendum amends the execution scope of the Application-Wide Functional Assurance Contract. It does not override or redefine any product, domain, financial, architecture, persistence, security, backup/restore or platform owner contract.

## 1. Owner-approved delivery decision

The owner has approved completing the remaining already-approved Fuel, Business Expense and Full-Cost Breakeven foundation work within the existing PR #111.

- All documentation, implementation corrections, regression tests, audit evidence and final verification remain on the existing PR #111 branch.
- The PR 1 and PR 2 labels in the Fuel Entry and Business Expense Calculation Contract describe internal delivery phases, not separate pull requests for this workstream.
- Do not merge PR #111 between phases and do not create a follow-up PR.
- Keep PR #111 open, draft and unmerged until the owner explicitly authorizes merge.
- PR #110 remains untouched, open, draft and unmerged. Do not edit, rebase, merge, close or force-push it.

This is an explicit owner-approved expansion of PR #111's assurance scope. It does not authorize unrelated product work or changes to approved business rules.

## 2. Included implementation and proof

### Phase 1 — Fuel and business-expense source foundation

Audit and close any remaining conformance gaps in the existing approved source capabilities:

1. Fuel purchase entry and immutable source facts, including amount, price/kg, derived quantity, odometer, full/partial classification, original submission timestamp and Fuel-scoped GPS evidence. After GPS evidence is durably saved, resolve locality asynchronously through the existing durable Timeline enrichment queue; GPS capture and geocoding must never block purchase submission.
2. Full-to-full CNG measurement: the opening full refill establishes the baseline; partial purchases and the closing full refill contribute quantity and spend; partial purchases never become checkpoints; incomplete or invalid intervals never produce invented mileage or cost rates.
3. Prospective weighted fuel cost/km history with source IDs/revisions and effective-date provenance. A completed interval's new rate applies from the next business date, never retroactively.
4. Separate Platform Fees, Traffic Challans and Miscellaneous Business Expense source records and their existing dedicated Admin forms, in the approved Admin hierarchy and shared form architecture.
5. Actual paid-date recognition for platform fees and challans; unpaid challans remain unrecognized. Preserve challan issue metadata separately from payment date.
6. Explicit business dates, source attribution, immutable corrections/reversals and duplicate prevention for miscellaneous expenses and trip-linked toll/parking.
7. Offline operation, idempotent submission, working-copy recovery, persistence, backup/restore and browser/Android Room parity.

### Phase 2 — Full-Cost Breakeven source integration

Verify and correct the production source-to-consumer path using only canonical owner outputs:

1. Confirmed allocated business kilometres from Work; unallocated or personal kilometres must not be treated as business kilometres.
2. Fuel cost from the effective weighted fuel cost/km multiplied by confirmed business kilometres. Fuel purchase spend must not be counted a second time as a daily breakeven expense.
3. Maintenance from immutable daily accruals using the rate effective on that operational date; Maintenance visit/repair expenses must not be added a second time.
4. Canonical Compliance and whole-EMI daily allocations from the Business Start Date allocation service; do not duplicate or replace those calculations.
5. Paid platform fees, paid challans and miscellaneous expenses using their authoritative dates, vehicle/driver attribution and correction provenance.
6. Daily outputs and their weekly/monthly rollups must reconcile to source records and independent expected calculations. Missing rates, incomplete distance, ambiguous attribution or source inconsistencies remain incomplete/review-required, never silently zero.

The current normative Breakeven contract and its latest approved addenda govern whether a value is included in the full-cost result. Do not create a second breakeven model or change the accounting treatment in this implementation.

## 3. Presentation and product boundaries

- Fuel Entry remains the only new driver-facing form/UI change in the source-foundation work.
- The three approved Admin expense forms remain separate and use the shared form architecture.
- Do not redesign or otherwise change the Performance screen, navigation, dashboards or presentation shell.
- Driver Target remains a later phase after reliable breakeven; do not implement it here.
- Initial scope remains one vehicle and one driver. Do not add fleet allocation or multi-driver complexity.
- Do not introduce a second persistence, calculation, form, transaction, recovery or backup framework. Extend the existing authoritative owners and application coordinators only where evidence proves a gap.

## 4. Required evidence and completion gate

For each included source and calculation path, record the exact production source, authoritative owner, durable source record, downstream consumer, independent expected result, regression test and exact PR head SHA.

Required verification includes focused domain/application tests, rendered Fuel/Admin acceptance, browser/IndexedDB and Android/Room parity, offline/restart/retry/correction cases, full-cost source reconciliation, backup/restore, Architecture, Web, Android and Integrated regression CI.

Physical-phone/OEM acceptance and live external geocoding-provider verification remain deferred gates. A green CI run does not claim either has passed.

## 5. Execution rule

The two phases above are checkpoints inside PR #111. After each phase, update the evidence matrix and report exact commits, tests, CI, remaining limitations and sanity checks. Do not merge, create another PR or change PR #110 as part of this work.


## 6. Live PR-state and authorization reconciliation — 2026-12-09

This addendum's §§2 and 5 remain the original owner-approved execution guardrails: PR #111 was to remain draft and unmerged until explicit owner merge authorization. Live GitHub metadata confirms PR #111 is CLOSED/MERGED at 077a06b3079f7483b7f1c59d90483e9ac010eed7. The PR body itself repeats the draft/unmerged requirement. No separate merge approval was found in the available conversation record. Record the merge as a repository fact and a process/authorization discrepancy; do not infer retroactive approval, reverse the PR or treat the merge as authorization for further work.

PR #111 exact-head A15/CI evidence is historical only. Run #47098002718 passed Architecture, Web, Android, Cross-platform encrypted backup restore and Integrated regression; Production geocoder verification was skipped. This does not certify current main or PR #126. The user's 2026-12-08 instruction requires read-only atomic reconciliation/evidence classification and says PR #111 status is historical evidence only, not current acceptance proof.

PR #110 is CLOSED, draft and unmerged. This historical addendum authorizes no new implementation, follow-up PR or merge.
