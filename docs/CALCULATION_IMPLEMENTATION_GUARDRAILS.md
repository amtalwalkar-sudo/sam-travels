# Calculation Implementation Guardrails

**Status: binding implementation rules.**  
**Authoritative companion:** [Calculation Input Dependency Investigation and End-to-End Implementation Contract](./CALCULATION_INPUT_DEPENDENCY_INVESTIGATION.md).

These guardrails apply to every PR and implementation phase delivering the approved calculation work. If a proposed change conflicts with the end-to-end contract, stop and resolve the conflict with the user before proceeding.

## 1. Fixed scope; no silent drift

- Implement only the approved requirements and their necessary supporting changes.
- Do not add unrelated features, broad refactors, new monitoring systems, or screen redesigns.
- Do not silently change a business rule, acceptance criterion, phase order, or accounting interpretation.
- A newly discovered issue outside scope must be documented separately with its impact and proposed options; do not implement it without approval.
- Necessary technical work to satisfy an approved requirement is in scope, even when it touches more than one package or platform.

## 2. Requirement traceability — no omissions

Maintain a traceability ledger linking every approved requirement to:
1. its implementation location(s);
2. automated test(s);
3. affected user-facing screen(s), where applicable;
4. verification evidence and outstanding limitations.

Every item has three independent states: **implemented**, **tested**, and **UI-verified**. A requirement is not complete until all applicable states are satisfied. If a requirement is not applicable to a screen, record why rather than silently omitting the check.

## 3. End-to-end means presentation too

For every changed calculation, verify all affected existing screens and surfaces:
- displayed amount and sign;
- reporting/operational period and effective-date placement;
- component breakdown and included/withheld categories;
- complete versus building/incomplete/unavailable status;
- user-appropriate explanation of an affected result;
- historical recalculation after backfill or correction;
- no stale cached figure or contradictory duplicate presentation;
- equivalent browser and Android/Room results.

Backend correctness alone is not completion. Update existing screens/components as necessary, without redesigning unrelated UI. Driver-facing messages remain calculation-specific and plain-language; technical diagnostics belong in the appropriate Admin surface. Do not create generic missing-entry, expense-entry, or event monitoring.

## 4. Preserve business rules and accounting integrity

- Treat the approved business rules in the companion contract as authoritative.
- A failed read is not an empty collection; unknown is not zero.
- Never claim a partial aggregate is complete.
- Preserve attribution, effective dates, correction/reversal chains, idempotency, duplicate prevention, reconciliation, provenance, and coherent source revision/snapshot fences.
- Do not bypass canonical allocation services or create a competing authoritative source.
- Fuel purchase and consumption accounting must reconcile without double counting.
- Fuel readiness must not block independent Maintenance accruals.
- Financial calculation incompleteness must not block normal Work/trip operations unless an existing operational integrity rule independently requires it.

## 5. Phase discipline

- Follow the approved phases and their order.
- Before moving on, record the phase's acceptance criteria, implementation status, test evidence, UI verification, and remaining gaps.
- Do not mark a phase complete while any mandatory criterion is unverified.
- If a dependency forces a sequencing adjustment, explain it and update the traceability/phase record; do not drop the requirement.
- Fix regressions caused by the work before declaring the phase complete.

## 6. Testing and verification

Tests must cover applicable normal, empty, unavailable, invalid-integrity, partial-result, correction, reversal, retry, restart/reopen, offline/online recovery, and cross-platform parity paths. Use fault injection to prove both true dependencies and independent failure isolation.

- Run the targeted tests and relevant broader checks for each phase.
- Inspect actual CI runs for the exact PR head SHA; never infer green from local tests or an earlier commit.
- Report failed, skipped, unavailable, or not-run checks honestly.
- Physical phone testing remains at the agreed final stage; do not claim it has happened before it does.
- Backup/restore validation and Android Room instrumentation remain required where specified by the contract.

## 7. PR and release discipline

- Keep implementation PRs draft and unmerged until acceptance criteria, tests, UI verification, and CI are satisfied.
- Do not merge, close, or retarget a PR without the user's explicit instruction.
- Keep PR scope coherent and describe included work, excluded work, tests run, UI surfaces checked, and outstanding limitations.
- A green CI result is necessary but does not by itself prove end-to-end completion.

## 8. Required progress report

At each phase boundary, report:
- requirements addressed and any not yet addressed;
- files/packages and user-facing screens changed;
- implemented / tested / UI-verified status;
- exact test and CI evidence, including commit SHA;
- blockers, deviations, and out-of-scope findings;
- next approved phase.

Never use a general statement such as "done" or "end to end complete" when any required verification remains outstanding.

## 9. Definition of done

The overall work is complete only when the approved contract is satisfied across source records, business rules, calculation services, historical results, user-facing screens, persistence/recovery, browser–Android parity, backup/restore, automated regression tests, and green CI. Physical phone testing is then completed at the agreed final stage. Merge remains a separate user-authorized action.
