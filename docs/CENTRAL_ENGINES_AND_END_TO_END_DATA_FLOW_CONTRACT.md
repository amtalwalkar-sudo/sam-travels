# Central Engines and End-to-End Data Flow Contract

**Document ID:** ST-CENTRAL-ENGINES-DATA-FLOW
**Version:** 1.0
**Status:** Current normative technical integration contract; implementation conformance must be evidenced against the exact PR head
**Baseline audited:** `main` at `ce251a053caf4e7dc1489612bdb7a7d52e2b0140` (post-PR #107)
**Scope:** One selected vehicle and the existing single-driver workflow
**Business timezone:** Asia/Kolkata; operational day boundary 04:00
**Currency:** INR; persisted monetary values use integer paise

## 1. Purpose

This contract establishes the current central-engine architecture and the complete upstream-to-downstream data-flow obligations for Sam Travels. It consolidates engine ownership, application coordination, source projections, calculation composition, cross-platform persistence, recovery, backup/restore, provenance, and end-to-end acceptance.

The objective is not to move every calculation into one central module. Source features retain their business meaning and calculations. Application services coordinate their public outputs. Dedicated downstream calculation capabilities compose those outputs. Presentation displays results and accepts commands; it is never an authority for business truth.

This contract is normative for technical integration. Existing approved product and feature contracts remain authoritative for formulas, inclusions, exclusions, effective dates, rounding and user-visible behaviour. If this contract conflicts with an owner contract, the owner contract prevails and this contract must be amended before implementation proceeds.

## 2. Architecture decisions

1. **One authority per responsibility.** Each source fact, business invariant and calculation has one owner.
2. **Source-owned meaning.** A consumer must not reconstruct a source owner's calculation from raw records, duplicate its ledger, or read private persistence.
3. **Application orchestration, not domain ownership.** Application services coordinate commands, queries, workflows and snapshots. They do not become catch-all formula engines.
4. **Canonical outputs are consumed verbatim.** Downstream adapters preserve source identity, revision, schedule version, correction references, effective dates and completeness.
5. **One authoritative local store per runtime.** Browser-only PWA uses IndexedDB; installed Android uses Room, shared by WebView and native surfaces.
6. **Deterministic and recoverable.** Durable writes, retries, correction lineage, derived projections, backup and restore preserve one business truth.
7. **No duplicate infrastructure.** Do not introduce a second database, ledger, event bus, registry, recovery system, universal formula/rules engine or giant central calculation class.
8. **No speculative expansion.** Current scope is one driver and one selected vehicle. Multi-driver/fleet abstractions are out of scope until explicitly approved.
9. **No presentation redesign in this contract's implementation.** Shell and screen UI/UX work follows after calculation/data-flow correctness is verified.
10. **Architecture simplification is deferred.** Do not simplify or reorganise layers during this work unless a concrete correctness defect requires a narrowly scoped change. A separate simplification audit follows after this foundation is complete.

## 3. Engine and responsibility inventory

The word *engine* describes an owned business capability or coordination responsibility. It does not require one class per row.

| Responsibility / capability | Authority and responsibility | Canonical output / consumers |
|---|---|---|
| Vehicle and operating selection | Vehicle/Business Settings owners validate vehicle identity, business start date, and operating configuration | Scoped source queries and effective settings; consumed by dependent application services |
| Driver workflow and Work/Shift | Work/Driver Workflow owns ordered driver events, odometer facts, shift lifecycle, 04:00 rotation and daily distance allocation | Finalized daily business/personal kilometre records; consumed by Maintenance, Full-Cost Breakeven and Performance |
| Trip financial facts | Trip Financial owns submitted gross fare, cancellation fee and driver-paid trip expense facts, immutable trip context and corrections | Verified submitted trip financial records; consumed by revenue and expense adapters |
| Business Expenses and Fuel | Business Expenses owns fuel purchases, full/partial refill classification, fuel interval/rate history, paid platform fees, challans and miscellaneous expenses | Weighted fuel cost rate and dated/typed expense outputs; consumed by Full-Cost Breakeven |
| Maintenance | Maintenance owns rate history, visits/expenses, immutable daily accruals and correction provenance | Daily accrual based on fully allocated Work business km and the rate effective on that operational date; consumed by Full-Cost Breakeven |
| Finance | Finance owns loan inputs, EMI quote/schedule, payment, reversal, prepayment, settlement, closure and schedule history | Versioned scheduled EMI rows and schedule provenance; consumed by Business Start Date allocation |
| Compliance | Compliance owns validity records, renewal, overlap/gap review, corrections and canonical daily source cost | Effective-dated Compliance records and canonical daily cost/overlap status; consumed by Business Start Date allocation |
| Business Start Date Cost Allocation | Dedicated application/domain capability composes eligible Compliance, complete scheduled EMI and eligible manual pre-business cost records under the approved Business Start Date policy. Performance remains the owner of manual entry records and exposes them through its public read contract; it does not own a competing recovery schedule. | One canonical aggregate 18-month recovery schedule with source-member daily rows, completeness, correction refs and provenance; consumed verbatim by Operating/Full-Cost Breakeven and Performance |
| Full-Cost Breakeven | Full-Cost Breakeven owns full-cost period aggregation over validated source-owned outputs and the canonical shared recovery rows | Daily and period cost/revenue/activity totals with completeness and source refs; consumed by Performance and its own presentation |
| Performance | Performance owns manual pre-business entry records and their correction/audit lifecycle, plus derived performance metrics and Passbook/period presentation data; it consumes, but does not recalculate, the shared recovery schedule | Versioned Performance result with source snapshot identity, source revision refs and completeness; consumed by Performance presentation |
| Application composition and coordination | Application composition roots construct services/adapters; cross-feature coordinators sequence public contracts and workflows | Production call paths; no independent business formula or duplicate source state |
| Persistence and transaction/recovery | Core repository ports plus IndexedDB/Room adapters own durable storage mechanics, atomicity, revisions, idempotency, outbox and recovery | Committed authoritative records and recoverable intents |
| Backup/restore | Existing backup participants, snapshot, package, crypto, validation and restore coordinators own interchange and recovery mechanics | Versioned encrypted portable backup and verified restored authoritative dataset |

### 3.1 No additional central engine is currently justified by the audited design

The current architecture already contains the required source owners, Business Start Date allocation capability, Full-Cost Breakeven, Performance, application composition, shared record-repository snapshot fencing, persistence adapters and backup/restore foundation. The audit must prove production wiring and required guarantees; the existence of a class or document alone is not proof.

A new central engine may be added only when the audit identifies a distinct responsibility that has no existing owner, a required production flow cannot be represented through an existing public contract, and the proposed owner cannot be implemented as a focused extension of an existing capability. The proposal must include why existing owners/coordinators are insufficient and how duplicate ownership is prevented.

## 4. Required upstream-to-downstream flows

### 4.1 Work/Shift → daily distance → Maintenance → Full-Cost → Performance

- Work/Shift is the sole authority for confirmed odometer facts and daily distance allocation.
- The operational day is 04:00 to 03:59:59 Asia/Kolkata. A boundary does not interrupt an active trip or force a shift rotation.
- A rotation command must carry the exact next 04:00 Asia/Kolkata instant derived from the outgoing shift's start timestamp. Both Dexie and Room reject arbitrary, early, late or stale boundary timestamps; a timestamp that is merely earlier than the command is not sufficient.
- The outgoing shift's confirmed distance is allocated once to its operational date when the authoritative rotation commits. Pending/unallocated boundary distance is excluded from complete business distance and accruals.
- The odometer gap from the prior confirmed shift end to the next shift start is personal distance, never business distance. Fuel and Maintenance cost shares attributable to personal kilometres must not be silently charged to business.
- Maintenance accrues only from a fully allocated daily Work record. It snapshots the effective per-kilometre rate for that operational date and binds the exact daily-distance record ID/revision. Replays are idempotent; a rate change does not rewrite historical accruals.
- **The outgoing day's accrual must remain possible after rotation has locked the driver into the next active shift.** Maintenance is vehicle-scoped for this operation: resolve the configured vehicle through the vehicle-only read context, bind its vehicle revision and revalidate that vehicle snapshot before committing. Do not require an unlocked driver/assignment context, clear or change the next shift's lock, or delay the completed day's accrual until the next shift ends.
- Full-Cost Breakeven reconciles the accrual to the canonical distance record/revision, business km, personal km and effective rate. It does not independently accrue Maintenance or add repair/visit costs twice.
- Performance consumes the Full-Cost/operating-cost result and preserves source refs; it does not reconstruct Work distance or Maintenance formula.

### 4.2 Fuel → weighted cost rate → Full-Cost → Performance

- Fuel entry persists amount paid, price per kg and derived quantity, refill classification, captured entry time and supported source metadata.
- Every fuel purchase is retained as an immutable measurement/source record. A partial refill is not a full-tank checkpoint, but every partial purchase after the opening baseline full refill and through (including) the closing full refill contributes its quantity and spend to that full-to-full interval. The opening baseline refill is excluded from the interval it opens. The completed interval supplies km/kg and weighted cost/km.
- A full-to-full interval is eligible only when its endpoint full refills and odometer chronology are valid. The resulting weighted rate becomes effective according to the Fuel owner contract; do not retroactively apply a later interval to earlier days.
- Full-Cost Breakeven applies the effective fuel cost/km to confirmed business kilometres. It must not add pump purchase spend again as a second fuel cost.
- Performance consumes the canonical daily fuel contribution and source references.

### 4.3 Compliance and Finance → Business Start Date allocation → Full-Cost and Performance

- Compliance retains actual validity dates, renewal generations, corrections and overlap-review status.
- Finance retains the complete EMI schedule and version history. For breakeven allocation, use the complete scheduled EMI, not a principal/interest split or actual payment amount.
- Pre-business Compliance amounts and scheduled EMI instalments are classified by their authoritative source dates and included in the one aggregate pre-business recovery pool according to the Business Start Date owner contract. Eligible manual pre-business cost entries join that same pool only when their explicit valid business/effective date is strictly before the Business Start Date; missing, invalid or unreviewed dates remain review-required and excluded. Existing undated entries require explicit date review, never a creation-date guess.
- The pool is recovered over the approved 18 monthly instalments beginning on the Business Start Date, with deterministic paise residual distribution. Post-start Compliance follows its actual inclusive validity period; post-start EMI follows the approved scheduled-period allocation.
- Prepayment preserves regular EMI amount and dates and shortens tenure; the final instalment moves earlier. Schedule history must retain the open prior period through the day before the next unpaid due date. Settlement applies the Finance contract's due-date cutoff.
- Unresolved Compliance overlap is explicitly withheld/review-required; it must not be silently included or coerced to zero.
- Business Start Date allocation emits one combined canonical daily recovery schedule, source-member rows, source/schedule/correction refs, completeness and provenance. Operating Breakeven, Full-Cost Breakeven and Performance consume the same canonical rows verbatim. Member rows and the aggregate summary are alternate representations and must not be added together.
- Manual entry records remain Performance-owned, but their eligible source amounts are supplied to the shared Business Start Date allocation capability through a public read contract. There is no separate Performance 18-month recovery allocator. Every eligible EMI, Compliance and manual source amount is recognized exactly once in the common pool.

### 4.4 Business Expenses and Trip Financial → Full-Cost → Performance

- Business Expenses owns paid platform fees, paid traffic challans, miscellaneous expenses, reversals and corrections, with actual paid business dates and category mapping.
- Traffic challans are included in full-cost breakeven according to the approved product contract. Unpaid challans are not recognized as paid cost.
- Gross trip fare and cancellation fee remain separate authoritative revenue facts. Paid driver toll/parking must be attributed once and must not be double-counted as a miscellaneous expense.
- Full-Cost Breakeven validates cross-source links and withholds ambiguous or mismatched records with explicit completeness issues.
- Performance consumes verified daily revenue and dated operating-cost outputs with source refs; it does not invent revenue, net gross fare against costs, or reconstruct expense policy.

### 4.5 Full-Cost Breakeven → Performance and reporting

- Full-Cost Breakeven is the common aggregation capability for eligible daily activity, fuel, Maintenance, paid expenses, fixed costs and verified trip financial facts.
- Daily, weekly, monthly, annual and custom-range views must reconcile to the same canonical daily values and the owner contract's annual-first fixed-cost rules.
- Performance composes public source read models under a consistent source revision fence, validates source revision consistency, records source snapshot identity and completeness, then invokes the platform-neutral Performance domain calculation.
- A mixed-revision snapshot must fail closed; it must not publish a plausible but internally inconsistent result.
- Presentation may format and filter a result but must not reimplement formulas or silently convert unavailable/incomplete inputs to zero.

## 5. Cross-cutting source and calculation contract

Every published source/calculation output must define and preserve, where applicable:

- Stable source identity and schema/calculation version.
- Source record revision and schedule/rate version.
- Effective date, operational date, capture instant and business timezone as distinct concepts.
- Units, currency and integer-paise precision.
- Eligibility, inclusion/exclusion and treatment of partial, pending, stale, unavailable, invalid and not-applicable data.
- Canonical formula owner and deterministic rounding/residual policy.
- Source refs, correction/reversal refs and provenance.
- Completeness state and actionable reason for withheld values.
- Historical restatement behaviour and the exact affected downstream projections.
- Idempotency identity for materialized durable results.

A consumer must not infer zero from missing data, treat a partial aggregate as complete, or discard provenance when mapping between public read models.

## 6. Correction, concurrency, idempotency and recovery

- Source corrections append or version records according to the source owner contract; they do not silently overwrite immutable history.
- A changed source revision invalidates affected downstream projections. Unrelated source calculations remain unchanged.
- A repeated command, outbox delivery or retry must not duplicate a business effect. Reuse stable command/event/source identities and transactional deduplication.
- A stale or competing write must fail or reconcile according to the transaction/recovery owner contract; no blind last-write-wins for business facts.
- Cross-source calculations must capture the shared repository revision fence before source snapshots are prepared and compare after reads. Per-source identity checks remain required; the fence is an optimistic drift detector, not a serializable/MVCC snapshot.
- If source facts change during a calculation, reject the result and retry through the supported orchestration path. Never publish a mixed snapshot.
- Work-to-Maintenance integration occurs only after the authoritative daily rotation/outbox event and uses Maintenance's idempotent accrual operation.
- Work-to-Log Book delivery is part of the same committed-event integration boundary. The v2 event contract must accept every authoritative v2 lifecycle event emitted by Work, including `shift_start`, `shift_end`, `shift_rotate`, `trip_create`, `start_ride`, `end_ride` and `cancel_ride`; a v2 `shift_rotate` must carry its immutable rotation snapshot and must not be accepted as a legacy v1 event.
- For a committed v2 `shift_rotate`, the existing Work application coordinator runs Maintenance's completed-day accrual from the fully allocated daily-distance record before refreshing the Log Book trip-history projection. Both effects are protected by the durable consumer receipt keyed to the immutable event identity; the Work outbox is acknowledged only after the consumer succeeds.
- Automatic downstream records created from a committed Work event preserve that event's validated `createdBy` attribution. They must not depend on a transient UI actor session surviving WebView/process restart, and must not weaken the source event's identity/role validation.
- If consumer effects commit but producer acknowledgement is interrupted, replay must consult the consumer receipt, avoid repeating Maintenance accrual or Log Book projection effects, and complete the pending outbox acknowledgement. A failed Log Book dispatch must not be hidden or acknowledged as successful.
- Browser/Dexie and Android/Room use this same application coordinator and integration contract. Do not add a second native Maintenance or Log Book event engine to close a platform-specific gap.
- Startup/process recovery replays durable intents and outbox work in order. Derived projections are rebuilt from committed authoritative facts.
- Historical corrections must update affected Full-Cost and Performance outputs on the next supported read/reconciliation and preserve correction provenance. Any UI freshness/refresh expectation belongs to the relevant screen contract and must be tested separately.

## 7. Browser/Android parity and persistence

- Browser-only PWA: IndexedDB is authoritative.
- Installed Android: Room is authoritative and shared by WebView and native Android surfaces.
- Do not create parallel business stores or allow the WebView to become an independent authority on Android.
- Parity means equivalent normalized business facts, calculation values, completeness, source lineage and recovery semantics from equivalent inputs; database wrapper/table equality is not required.
- Production entry paths, validators, repositories and application services must be traced for both runtimes. Unit tests of a domain function do not prove the production composition path.
- Browser and Android validators must fail closed consistently for invalid/mismatched records and unsupported required schemas.

## 8. Backup, restore and restored calculation truth

- Backup is generated from a consistent authoritative snapshot with manifest, schema/package versions, revision/watermark, record counts, attachment inventory and checksums.
- The supported encrypted package uses the approved versioned cryptographic envelope. Payload encryption, per-backup key wrapping, passphrase/recovery-key handling, authentication and validation follow the Dropbox Backup and Security owner contracts.
- Browser-exported and Android-exported backups must remain portable across the two supported runtimes. Platform-local table/entity names must not become wire-format identity.
- Restore validates/decrypts and stages the complete package before mutation, creates a recoverable checkpoint, replaces registered participants transactionally or through the approved journal, reads back and verifies the committed dataset, and retains the checkpoint until verification is recorded.
- Interrupted/failed restore must leave the prior dataset authoritative or restore it from the checkpoint. No partial restore is exposed.
- Restored authoritative source facts, corrections, pending recoverable workflow state and provenance must reproduce the same normalized Full-Cost and Performance results.
- Derived caches/projections may be rebuilt only when their deterministic reconstruction from restored authoritative owners is proven. Do not back up a second copy of business truth.
- Scheduled Dropbox backup is best effort under network policy, OAuth, connectivity and OS scheduling. CI cannot prove live Dropbox account acceptance or guarantee a precise daily execution time.

## 9. Production composition and dependency rules

- Feature entry points expose narrow, typed public contracts. Application services depend on those contracts, not private feature tables or presentation modules.
- Composition roots create one runtime instance per capability and connect its dependencies explicitly. Avoid duplicate service instances with separate in-memory state/snapshot lifetimes.
- Cross-feature workflows use named application coordinators and durable transaction/outbox boundaries where required.
- Presentation depends on application-facing queries/actions and typed view models; it does not call persistence adapters or another feature's internal calculation.
- Domain calculations remain platform-neutral and independently deterministic.
- Platform-specific concerns remain behind adapters. No browser, React, Room, Capacitor, Kotlin, Android, Dropbox SDK or network types leak into domain calculations.

## 10. Verification and acceptance matrix

The PR implementing this contract must include exact source/test evidence for each applicable row.

| Flow | Required proof |
|---|---|
| Work/Shift → daily distance | Confirmed odometer chronology, personal start gap, 04:00 boundary, active-trip deferral, one-time rotation, incomplete/pending states, duplicate/retry and recovery |
| Daily distance → Maintenance | Fully allocated day only, exact source ID/revision, effective-date rate snapshot, immutable historical accrual, personal amount separation, idempotent outbox replay |
| Fuel → Full-Cost | Full/partial refill behaviour, full-to-full interval eligibility, weighted rate effective date, purchase expense counted once, personal km exclusion |
| Finance/Compliance → allocation | Complete EMI only, pre-business aggregate pool, 18 instalments, renewal/overlap correction, prepayment schedule transition, settlement cutoff, deterministic residual paise |
| Allocation → Performance | One combined EMI/Compliance/manual pre-business recovery schedule passed through unchanged; explicit manual effective-date eligibility; missing/blocked daily rows marked incomplete; source-once and member/summary reconciliation |
| Expenses/Trips → Full-Cost | Paid-date/category rules, gross fare/cancellation facts, toll/parking duplicate protection, reversal/correction lineage, dangling-reference rejection |
| Full-Cost → Performance | Daily and period reconciliation, shared revision fence, source revision conflict, completeness, provenance, historical restatement |
| Browser ↔ Android | Production composition and normalized calculation parity for all material flows |
| Backup/restore | Populated cross-platform encrypted restore, wrong-key/tamper/corruption/truncation/future-schema rejection, interruption rollback, restored calculation parity |
| UI entry paths | Actual supported forms/actions map fields to validated owner commands and read back committed records; distinguish PWA, Android WebView and native surface coverage |
| CI/release | Required Architecture, Web, Android and Integrated jobs green on exact final PR head; physical-device/OEM, live Dropbox and manual visual acceptance reported separately |

Tests must include normal, incomplete, duplicate, correction, reversal, offline, retry, stale revision, restore and negative cases wherever the owner contract says those states are supported. Prefer production-boundary and integration tests over test-only wiring. Reuse existing tests and fixtures; add only the missing assertion or path.

## 11. Known implementation evidence at the audit baseline

The following code paths were inspected at baseline `ce251a053caf4e7dc1489612bdb7a7d52e2b0140`. These are implementation observations, not a blanket certification:

- `BusinessStartDateCostAllocationService.getReport()` composes Compliance source records and Finance schedule history, including prepayment schedule versions, settlement cutoff, aggregate pre-business pool, correction references and retained provenance.
- `PerformanceFixedCostAllocationAdapterV1` projects canonical daily EMI/Compliance rows and carries Compliance correction refs; it does not re-spread those amounts.
- Current-main implementation observation (pre-Addendum L): `PerformanceCalculationServiceV1` prepares source snapshots, checks per-source identities and source revisions, fences the shared record repository before/after source reads, rejects changed snapshots, and passes canonical EMI/Compliance rows through. Its separate manual recovery read is still validated as manual-only; this is a known C-03 conformance gap, not the governing policy. Addendum L requires the shared manual + EMI + Compliance recovery schedule.
- `PerformanceCalculationSnapshotBoundaryV1` is the shared repository revision fence. It is an optimistic drift check, not a serializable database snapshot.
- `accrueMaintenanceForCompletedWorkDay()` reacts only to the authoritative `shift_rotate` event, requires one matching fully allocated daily-distance record with no unallocated km, and delegates idempotent accrual/rate snapshotting to Maintenance.
- `FullCostBreakevenService` reads owning services and validates daily distance, Maintenance accrual, fuel and expense references before producing the source projection.
- Existing tests include Business Start Date allocation, fixed-cost adapter, Full-Cost service, Maintenance daily accrual integration, Performance calculation and Room parity, and backup/restore lifecycle coverage.
- **Gap found and corrected in this PR:** the Performance path already fenced the shared repository, but the direct Full-Cost screen path called `FullCostBreakevenService.calculate()` without a source-revision fence. The service now reuses the extracted `AuthoritativeRecordSnapshotBoundaryV1` before and after all source reads and fails closed with `full_cost_breakeven_source_snapshot_changed_during_calculation` if the record set changes. A regression test injects a source revision change during the direct projection and asserts rejection. Production composition supplies the same authoritative repository to Full-Cost and Performance.

These observations must be rechecked on the final PR head. The direct Full-Cost snapshot-fence gap above is the demonstrated implementation change made in this PR. Other paths are retained where current source and tests support their responsibility; no speculative central engine or broad rewrite is justified. These observations do not prove every UI entry path, every failure boundary, live production data, physical-device behaviour or live Dropbox acceptance.

## 12. Required disposition of old documentation

- This contract is the current integration-level owner for engine inventory and end-to-end source-to-consumer data-flow requirements.
- The Central Financial Calculation and Aggregation Contract remains the narrower technical owner for financial aggregation completeness/provenance and must point here for whole-system flow and runtime/recovery obligations.
- The Authority and Responsibility Map remains authoritative for general capability ownership and dependency boundaries; this contract provides the concrete current engine/data-flow inventory.
- Product contracts remain authoritative for business formulas and user-visible behaviour.
- Audits remain historical evidence tied to their stated baseline. Do not rewrite their baseline or claim their findings were made on this contract's baseline.
- Historical implementation plans must be labelled historical/superseded when current code and owner contracts have replaced their proposed/deferred state.
- The Contract Index and Documentation Catalog must link this document and describe its authority accurately.

## 13. Completion gates and exclusions

This contract is complete for implementation only when all required acceptance rows have exact passing evidence on the final PR head, documentation is reconciled, and required CI is green.

Explicitly excluded: UI/UX redesign; broad layer simplification; fleet/multi-driver expansion; speculative engines; new accounting policy; duplicate stores/ledgers/event buses; universal formula engines; physical-device/OEM acceptance being inferred from CI; live Dropbox account acceptance being inferred from mocked tests.

The PR remains unmerged until the product owner explicitly authorizes merge.
