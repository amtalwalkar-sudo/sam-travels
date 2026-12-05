# Calculation Implementation Traceability

**Authority:** [End-to-End Calculation Contract](./CALCULATION_INPUT_DEPENDENCY_INVESTIGATION.md)  
**Execution rules:** [Implementation Guardrails](./CALCULATION_IMPLEMENTATION_GUARDRAILS.md)

This ledger is updated with each implementation phase. Statuses are independent: implemented, tested, and UI-verified. A blank or pending state is not evidence of completion.

## Phase 0 — Contract and dependency foundation

| Requirement | Implementation | Automated test | Affected screen | Implemented | Tested | UI-verified |
|---|---|---|---|---|---|---|
| Shared result status vocabulary and typed component result | `packages/domain/src/calculation-readiness-v1.ts` | `tests/calculation-readiness-v1.test.ts` | No direct UI yet; consumed by later phases | Yes | Pending CI | N/A |
| Available result may contain verified zero; withheld result cannot contain an amount and needs a reason | Same as above | Same as above | Later consumer screens | Yes | Pending CI | Pending integration |
| Source revision provenance and reporting period validation | Same as above | Same as above | Later consumer screens | Yes | Pending CI | Pending integration |
| Explicit calculation dependency graph | Same as above | Same as above | No direct UI; drives invalidation | Yes | Pending CI | N/A |
| Deterministic transitive downstream invalidation | Same as above | Same as above | Full-Cost and Performance consumers in later phases | Yes | Pending CI | Pending integration |
| Graph reference and cycle validation | Same as above | Same as above | N/A | Yes | Pending CI | N/A |
| Binding scope, phase, test, UI and PR guardrails | `docs/CALCULATION_IMPLEMENTATION_GUARDRAILS.md` | Review against PR acceptance | All affected existing screens | Yes | Review pending | Pending |
| End-to-end user-facing presentation acceptance | Contract + guardrails | Screen-specific tests to be linked in later phases | Work, Fuel entry, Challan, Maintenance history, Full-Cost, Performance, Admin diagnostics | Documented | Pending | Pending |

## Later phases — not yet implemented

| Phase | Required scope | Implementation | Tests | UI verification |
|---|---|---|---|---|
| 1 | Challan payment-date semantics; zero-fee cancellation closeout and working-day evidence | Pending | Pending | Admin Challan and affected Performance/Full-Cost views pending |
| 2 | Independent source reads; Fuel interval maturation and automatic historical backfill; Maintenance independence | Pending | Pending | Fuel, Maintenance history, Full-Cost and Performance pending |
| 3 | Partial/complete Full-Cost composition and breakeven | Pending | Pending | Full-Cost and relevant breakeven presentation pending |
| 4 | Performance revenue/cost/P&L/Driver Target dependency composition | Pending | Pending | Performance pending |
| 5 | Calculation-specific driver status and Admin diagnostics | Pending | Pending | Work and Admin diagnostics pending |
| 6 | Cross-platform, backup/restore, recovery, parity and release regression | Pending | Pending | Browser/Android verification pending; physical phone testing reserved for final stage |

## Evidence log

| Date | Commit / PR head | Evidence | Result |
|---|---|---|---|
| 2026-12-05 | Phase 0 initial implementation | CI run initiated for PR branch; see PR #115 | Awaiting completion; no green claim |
