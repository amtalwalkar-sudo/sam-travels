# Phase 4B — Batch 2 Execution Plan

**Status:** historical execution record; PR #120 was merged on 2026-12-07. This document preserves the Batch 2 scope, implementation and evidence trail; current group closure must be determined from the latest Phase 4B conformance matrix and exact-head CI evidence. Merge status alone is not a blanket Phase 4B completion claim.  
**Branch:** `feature/phase4b-batch2-durability-parity` (historical implementation branch)  
**Stacked on:** Batch 3 closeout head `7f23642d40ff7cfd1a4d21f264e00e314305a2f5` from PR #119 (merged).  
**Batch PR:** PR #120 (merged).  
**Authority:** `docs/PHASE_4B_SHARED_FOUNDATION_CONFORMANCE_MATRIX.md`, `docs/PHASE_4B_GAP_REGISTER.md`, and the normative owner contracts.

## Objective

Close only the already-approved Batch 2 software gaps in acceptance Groups 1–8. Reuse the existing Room, IndexedDB, command, event, revision, outbox, GPS, network and lifecycle owners. No parallel framework, wholesale rewrite, unrelated cleanup, or new business functionality.

## Assigned work

1. **Group 1 — authoritative store and boundary:** trace every production write path used by browser PWA, installed Android WebView and native overlay to its authoritative repository and transaction owner. Fix only a demonstrated in-scope bypass.
2. **Group 2 — atomic durability:** inventory feature-owned multi-record commits; add targeted failure injection at independently persisted side-record boundaries where partial commit is possible; verify rollback after close/reopen.
3. **Group 3 — idempotency, stale revisions and concurrency:** close receiver-side outbox replay acknowledgement; prove duplicate delivery/retry cannot duplicate downstream effects or acknowledge an uncommitted effect. Preserve existing command identity, revision and conflict contracts.
4. **Group 4 — startup/resume/interruption:** map production startup, resume, process interruption and reboot recovery paths; prove pending durable work is reconciled safely. Keep physical OS/OEM evidence separate.
5. **Group 5 — event-scoped GPS:** prove each location-required event receives its own fix and that stale fixes are not reused; cover denied, unavailable, timeout and retry outcomes.
6. **Group 6 — UTC and operational date:** verify timezone-independent UTC persistence, clock changes, downtime across 04:00 Asia/Kolkata and exactly-once logical shift rotation with browser/Room parity.
7. **Group 7 — offline/network gateway:** trace app-initiated network calls to the shared gateway; verify offline persistence and ordered, duplicate-safe retry/replay.
8. **Group 8 — PWA/native parity:** build a supported-command/state/revision map and compare committed outcomes, pending/final states and interruption/retry behavior across PWA and overlay.

## Execution order

- Audit source paths and existing tests first; record the exact owner, transaction/lifecycle boundary and observable acceptance gap for each change.
- Consolidate symptoms that share one existing owner; do not duplicate infrastructure.
- Implement the largest coherent in-scope slice, with targeted positive, negative, concurrency and failure-recovery assertions.
- Run focused browser and Android checks before full CI.
- Update the gap register and conformance matrix with exact production paths, test names and commit references as evidence is established.
- Freeze only after every assigned software gap has direct production-path evidence. Then run all six required CI gates on the exact final head.

## First audit and implementation checkpoint

**First slice:** receiver-side outbox acknowledgement and retry semantics (Group 3).

Production path traced:
- Browser durable producer: `packages/storage-browser/src/driver-workflow.ts` writes event, state, recorded intent and outbox in one Dexie transaction; `listUndeliveredEvents` orders by revision; `markEventDelivered` updates the durable acknowledgement transactionally.
- Application replay: `packages/application/src/driver-workflow-service.ts` replays only durable undelivered events and marks delivered only after the publisher resolves.
- Consumer composition: `packages/features/work/application/work-application-coordinator.ts` persists Timeline enrichment, runs Maintenance accrual and Log Book dispatch inside `consumeDriverEventOnce`; producer acknowledgement occurs after that publisher returns.
- Receiver fence: `packages/application/src/work-event-consumer-receipt.ts` stores a receipt only after consumer effects complete, validates immutable event identity on replay, and fails closed on payload mismatch.
- Android producer: `DriverWorkflowOutbox.kt` lists durable pending Room outbox events and writes the delivered flag in a Room transaction. `DriverWorkflowOutboxTest.kt` verifies acknowledgement survives Room reopen and simultaneous duplicate completion creates one producer event/revision/outbox row.

New regression committed:
- `tests/work-event-consumer-receipt.test.ts` — `does not commit a consumer receipt when a downstream effect fails, and permits safe retry`.
- Commit: `9f4b5c41e62b002629c6215cf9ad6009dd661736`.
- Existing exact evidence retained: `does not reapply a successful consumer when producer acknowledgement is lost and replayed`; `fails closed if an event ID is reused with a different payload`; production Dexie replay/receipt/ack-loss coverage in `tests/work-shift-rotate-logbook-integration.test.ts`.

**Disposition:** sequential lost-ack recovery, payload identity protection, and consumer-failure retry are now directly tested. Group 3 remains open until simultaneous duplicate receiver delivery is exercised against the production consumer and downstream effects are shown idempotent under that race. No claim of Batch 2 completion or CI validation is made by this checkpoint.

## Authoritative persistence path audit — initial source trace (Group 1)

The first source trace confirms the intended shared stores and transaction owners:

- **PWA feature records:** `apps/web/src/native-store.ts:createPlatformRepository` selects `DexieRecordRepository` in browser mode. `packages/storage-browser/src/index.ts` delegates record reads/writes to the single `browserDatabase.records` table and uses one Dexie transaction for revision-checked batch writes.
- **PWA Work workflow:** `apps/web/src/driver-workflow.ts:createDriverWorkflow` selects `DexieDriverWorkflowRepository`; `packages/storage-browser/src/driver-workflow.ts` owns the driver state, intent, event and outbox tables and wraps the workflow completion plus Work-owned side records in one Dexie transaction.
- **Android WebView feature records:** `apps/web/src/native-store.ts:RoomRecordRepository` routes through the `RoomStore` Capacitor plugin. `RoomStorePlugin.kt` opens `sam-travels.db`; generic writes use the shared `records` table, while compare-and-set and feature-upgrade batches use Room transactions.
- **Android Work/overlay workflow:** `DriverWorkflowPlugin.kt` and `DriverOverlayService.kt` both use `DriverOverlayDatabaseFactory.open` from `DriverOverlayRuntimeFactories.kt`. Production resolves to the same `sam-travels.db`; Room multi-instance invalidation is enabled. `DriverWorkflowStore.kt` owns the native Work transition transaction and the same `records` / `logbook_events` tables.
- **Boundary enforcement:** `scripts/check-architecture.mjs` scans production TypeScript for direct Dexie access outside the approved browser adapter and scans Android production sources for Room DAO access outside its explicit gateway allowlist. Architecture CI passed on the preceding Batch 2 checkpoint; each changed head remains subject to the architecture gate.

**Initial finding:** no separate production business database or alternate Work event store was identified in these reviewed PWA, Android WebView, and overlay composition paths. This is not yet a closed Group 1 claim: the audit still needs to reconcile every app-initiated write/network call and all supported entry points against this path map, then retain exact CI evidence for the frozen Batch 2 head.

## Exit and exclusions

Batch 2 closes only when all assigned software gaps in Groups 1–8 have production-path evidence and the required tests pass, with manual limitations stated accurately. All six required CI gates must pass on the exact frozen head.

Physical-device/OEM checks remain manual and cannot be claimed from emulator/CI. Batch 4 (Groups 11, 12, 15 and 16) is not part of this work. Phase 5 is not started. PR #115–#120 were subsequently merged on 2026-12-07; the earlier draft/unmerged hold text in this historical plan is superseded by the actual merge records. The Batch 2 evidence and limitations remain historical and do not imply that all Phase 4B groups are closed. Batch 2 does not authorize changes to Batch 4 or any deferred manual acceptance work.


## Exact-head Batch 2 CI checkpoint — run #47741722378

- PR: #120 (`feature/phase4b-batch2-durability-parity`), still draft and unmerged.
- Exact PR head tested: `6808032e0188f070af079f799581f3f08f7f5cd9`.
- GitHub Actions run: [#47741722378](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47741722378) — completed successfully on that exact head.
- All six required gates passed: Web/PWA, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression.
- This is a passing Batch 2 checkpoint only. It does not close Batch 2 or Groups 1–8; the next bounded Group 3 acceptance gap is simultaneous duplicate delivery at the production receiver and proof that downstream effects are not duplicated.
- Any subsequent commit invalidates this exact-head CI claim for the new head and requires all six gates again.


## Group 3 — simultaneous receiver delivery slice (implementation; CI pending)

- `packages/application/src/work-event-consumer-receipt.ts` now acquires a compare-and-set `processing` receipt before running consumer effects. Completed receipts remain replay no-ops; failed effects move the claim to `retryable`; an abandoned processing claim can be reclaimed after its 30-second lease. Existing schema-v1 completed receipts remain recognized.
- `tests/work-event-consumer-receipt.test.ts` now holds the first consumer effect in flight and delivers the same immutable event concurrently; the second delivery is rejected as in-progress, the effect runs once, and a later replay observes the completed receipt. The failure/retry test now verifies the durable retryable state.
- `tests/work-shift-rotate-logbook-integration.test.ts` now races two production `WorkApplicationCoordinatorV1` outbox replays and asserts Maintenance accrual, Log Book projection refresh, and producer acknowledgement each occur once.
- Implementation commits: `3c9311e9c3c96332ca5c157b1cd3874ac9defc8f`; focused race test `b0c51012a4da03ec94e68c6b836e70005fd688ed`; production replay race `52b5c9890dab3630667b9eacbd34a9de00976d4b`.
- Validation is pending. Run #47744272375 was queued against the implementation head before this documentation update; all six gates must be rerun on the final documentation head. Group 3 remains open until that validation passes and the lease/recovery behavior is verified by CI.


## Group 3 Android CI correction — run #47744429524

- Validation run [#47744429524](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47744429524) failed on PR #120 head `d3badfc2e1f5fb798029b88704676b646f02161e`.
- Architecture and Web gates passed. Android failed in `DriverWorkflowCapacitorBridgeTest.roomOutboxReplayRunsSharedWorkCoordinatorMaintenanceAndLogBookIntegrationAfterWebViewRestart`: the test still expected consumer receipt payload `schemaVersion=1`, while the new versioned receipt payload is schema version 2. The record envelope remains schema version 1; the nested receipt payload is schema version 2.
- Integrated regression failed because Android failed; production geocoder and cross-platform encrypted backup restore were skipped as dependent gates. This is not a six-gate pass.
- Corrected only the stale Android assertion to expect payload schema version 2 in commit `4b9984a98868d7e07f61317f92a84a511a7c6874`.
- Re-run all six required gates on the updated final head. Do not close Group 3 until Android and all dependent gates pass.

## Group 3 — successful six-gate validation (run #47747077201)

- Validation run [#47747077201](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47747077201) completed successfully for PR #120 head `9b5ab40a46b390a734148ecd8653ddfb2e569278`.
- All six required jobs passed: architecture, web, android, Production geocoder verification, Cross-platform encrypted backup restore, and Integrated regression gate.
- The Android receipt schema assertion correction in `4b9984a98868d7e07f61317f92a84a511a7c6874` is validated by this run; the simultaneous duplicate receiver-delivery tests and production coordinator replay race also passed in the complete suite.
- This run validates the pre-evidence documentation head only. Updating these tracking documents creates a new head, so all six gates must run again on that exact final documentation head before Batch 2 or Group 3 is closed.


## Post-merge final PR #120 head CI — run #47749925462

- PR #120 final head: `a5b2880700e985f0e58b94daa400f11e86136cd7`; PR #120 was merged on 2026-12-07.
- [Workflow run #47749925462](https://github.com/amtalwalkar-sudo/sam-travels/actions/runs/47749925462) completed successfully on that exact head. All six required jobs passed: Web, Architecture, Android, Production geocoder verification, Cross-platform encrypted backup restore and Integrated regression gate.
- This is exact-head CI evidence for the merged PR #120 candidate. It does not automatically close Batch 2 or Groups 1–8; consult the current consolidated gap register for the remaining production-path and acceptance gaps.
