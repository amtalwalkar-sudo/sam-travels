# Calculation Implementation Traceability

**Authority:** [End-to-End Calculation Contract](./CALCULATION_INPUT_DEPENDENCY_INVESTIGATION.md)  
**Execution rules:** [Implementation Guardrails](./CALCULATION_IMPLEMENTATION_GUARDRAILS.md)

This ledger is updated with each implementation phase. Statuses are independent: implemented, tested, and UI-verified. A blank or pending state is not evidence of completion.

## Phase 0 — Contract and dependency foundation

**Status: complete on `6e46b572e5aecd254a0f2d56334162362a4ddbcb`; CI run #6708 passed.** The graph was reviewed against the current Full-Cost and Performance adapters. Its source dependencies distinguish the logical requirements from the existing broad `Promise.all` implementation: EMI and Compliance remain independent; Fuel and Maintenance share confirmed business distance but not each other's rate/accrual readiness; paid challans are included only downstream of Full-Cost; active-day evidence is tied to submitted trip closeouts and finalized Work shift/distance integrity. This is the contract baseline; service isolation remains later-phase work.

| Requirement | Implementation | Automated test | Affected screen | Implemented | Tested | UI-verified |
|---|---|---|---|---|---|---|
| Shared result status vocabulary and typed component result | `packages/domain/src/calculation-readiness-v1.ts` | `tests/calculation-readiness-v1.test.ts` | No direct UI yet; consumed by later phases | Yes | Pending CI | N/A |
| Available result may contain verified zero; withheld result cannot contain an amount and needs a reason | Same as above | Same as above | Later consumer screens | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | Pending integration |
| Source revision provenance and reporting period validation | Same as above | Same as above | Later consumer screens | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | Pending integration |
| Explicit calculation dependency graph | Same as above | Same as above | No direct UI; drives invalidation | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | N/A |
| Deterministic transitive downstream invalidation | Same as above | Same as above | Full-Cost and Performance consumers in later phases | Yes | Pending CI | Pending integration |
| Graph reference and cycle validation | Same as above | Same as above | N/A | Yes | Passed CI run #6708 on `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | N/A |
| Binding scope, phase, test, UI and PR guardrails | `docs/CALCULATION_IMPLEMENTATION_GUARDRAILS.md` | Review against PR acceptance | All affected existing screens | Yes | Reviewed | Pending phase-specific UI verification |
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
| 2026-12-05 | `6e46b572e5aecd254a0f2d56334162362a4ddbcb` | CI run #6708 completed successfully: web, Android, architecture, encrypted backup/restore and integrated regression gate passed; production geocoder verification skipped | Green for this exact Phase 0 head |

| 2026-12-05 | `b14a8a63f316aaa28d5af6068ec73e14f9a25c88` | Phase 1 started: Admin Challan form date relabelled to Payment date; projection comment and form-mapping assertion updated | New head requires fresh CI; rendered UI verification and cancellation/workday integration evidence remain pending |
| 2026-12-05 | `2c29cc229461edcc88b65dbe2468cf09a430637c` | Phase 0 graph review and closeout recorded; Phase 1 Challan date semantics changes included | Phase 0 was green on its exact head; current Phase 1 head CI run #6715 queued at time of update |
