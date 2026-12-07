# Phase 4B — Batch 2 Execution Plan

**Status:** active; implementation not yet claimed complete.  
**Branch:** `feature/phase4b-batch2-durability-parity`  
**Stacked on:** Batch 3 closeout head `7f23642d40ff7cfd1a4d21f264e00e314305a2f5` from draft PR #119.  
**Batch PR:** draft PR to be opened against `feature/shared-foundation-phase4b`.  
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

## Exit and exclusions

Batch 2 closes only when all assigned software gaps in Groups 1–8 have production-path evidence and the required tests pass, with manual limitations stated accurately. All six required CI gates must pass on the exact frozen head.

Physical-device/OEM checks remain manual and cannot be claimed from emulator/CI. Batch 4 (Groups 11, 12, 15 and 16) is not part of this work. Phase 5 is not started. PR #119 and this batch PR remain draft/unmerged unless the owner explicitly authorizes otherwise. PRs #116–#118 remain draft/unmerged; PR #115 remains unchanged. Batch 2 does not authorize changes to Batch 4, Fuel historical backfill, or any deferred manual acceptance work.
