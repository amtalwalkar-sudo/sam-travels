# Sam Travels — Scope and Execution Contract

**Status:** Standing project operating agreement  
**Project:** Sam Travels  
**Repository:** `amtalwalkar-sudo/sam-travels`  
**Applies to:** All authorized implementation, testing, acceptance, documentation and phase-closeout work.

## 1. Purpose

The objective is to maximize meaningful implementation and verified acceptance progress per work cycle while preserving scope, quality, reliability and repository protections.

Work must be substantial, coherent and efficient. The priority is completing real user-facing behaviour and proving it works, not maximizing commit counts, creating unnecessary PRs or producing documentation that is disconnected from implementation.

This contract governs both:

- **Scope:** What may and may not be changed.
- **Execution:** How approved work must be investigated, implemented, tested, verified and completed.

## 2. Scope contract

### 2.1 Authorized work

Work must directly support the currently approved phase, batch, implementation plan, acceptance matrix or explicitly approved user request.

Before implementation, identify:

- The outstanding acceptance gaps.
- The production components and transaction owners involved.
- The shared lifecycle, failure mechanism or root cause.
- The required browser/PWA and Android/Room behaviour.
- The dependencies and acceptance evidence needed for closure.

Prefer combining related work when it shares production owners, transaction boundaries, lifecycle behaviour or root causes.

### 2.2 Largest coherent implementation slice

Use the largest technically sensible slice that can be completed and validated safely.

Where appropriate, combine:

- Browser/PWA and Android/Room implementation.
- Positive and negative scenarios.
- Failure handling, rollback, retry and recovery.
- Concurrency and persistence checks.
- Browser–Room parity.
- Relevant acceptance evidence and documentation.

Do not artificially divide closely related work into repeated small implementation and documentation cycles.

Do not combine unrelated work merely to make a batch appear larger.

### 2.3 Scope boundaries

Do not introduce:

- Unapproved features or product behaviour.
- Unrelated UI redesigns or Admin restructuring.
- Unrelated refactoring or cleanup.
- Parallel frameworks or duplicate implementations.
- Wholesale persistence or bootstrap rewrites.
- Predictive calculations, additional expense categories, fleet or multi-driver functionality unless explicitly authorized.
- Changes to deferred work simply because it is convenient to address them.

Existing deferrals remain deferred until their prerequisites are met and authorization is given.

If a genuine dependency requires a scope change, explain the reason and seek approval before expanding the work.

### 2.4 Repository and PR protections

- Do not merge or close PRs without explicit authorization.
- Do not change protected PR draft status without explicit authorization.
- Do not modify protected PRs or unrelated branches as a shortcut.
- Do not overwrite, discard or bypass existing work.
- Preserve the approved phase and batch sequence.
- Do not begin a later phase before the current phase's exit criteria are satisfied and the user authorizes progression.

No repository mutation is authorized merely by this contract. Implementation actions must remain within the permissions and authorization actually granted.

## 3. Execution contract

### Step 1 — Inspect before acting

At the beginning of each work cycle:

1. Inspect the live repository state.
2. Identify the current branch, head SHA and relevant open PRs.
3. Read the current execution plan, acceptance matrix and gap register.
4. Identify completed, partial, missing and deferred requirements.
5. Check existing tests and production implementation paths.
6. Identify dependencies and protected work.

Do not assume an earlier status is still current.

### Step 2 — Select the work slice

Select the largest coherent unfinished slice that:

- Is within approved scope.
- Shares meaningful production ownership or root causes.
- Can be implemented and tested as a unit.
- Closes identifiable acceptance gaps.
- Does not depend on unapproved changes.

Explain the intended outcome and boundaries before implementation when authorization or scope is unclear.

### Step 3 — Implement the underlying behaviour

Fix the actual production cause rather than merely changing tests or suppressing symptoms.

Where applicable, implement and verify:

- Normal operation.
- Invalid and incomplete input.
- Persistence and transaction rollback.
- Concurrent operations.
- Failure and recovery.
- Retry and idempotency.
- Reopening and startup recovery.
- Browser/PWA and Android/Room parity.

Keep the implementation consistent across the relevant production owners.

### Step 4 — Test efficiently

Use focused tests throughout development.

The sequence should be:

1. Relevant unit tests.
2. Relevant integration tests.
3. Browser/PWA tests.
4. Android/Room tests.
5. Cross-platform and regression tests relevant to the slice.
6. Full six-gate CI at stable checkpoints and final freeze.

Avoid running all six gates after every small change or documentation update.

However:

- Never weaken assertions.
- Never remove valid tests to obtain a green result.
- Never suppress or ignore failures.
- Never treat an unexecuted test as passing.
- Fix genuine failures at their underlying cause.
- Rerun the appropriate tests after a fix.

### Step 5 — Maintain acceptance evidence

Update the relevant execution plan, acceptance matrix and gap register as part of the implementation slice.

For every closed requirement, record:

- The behaviour delivered.
- The production files and components involved.
- The relevant test names.
- Failure and recovery scenarios covered.
- Browser/PWA and Android/Room evidence.
- The exact commit SHA.
- Validation results.
- Any remaining manual or environmental limitation.

Do not mark work accepted merely because code exists or a test was written.

Distinguish clearly between:

- Implemented.
- Automated-test verified.
- Emulator/device verified.
- Manually accepted.
- Still outstanding.

### Step 6 — Stable checkpoint and final freeze

At the appropriate stable checkpoint:

1. Review the entire assigned slice.
2. Confirm all assigned software acceptance requirements have evidence.
3. Confirm there are no unaddressed regressions.
4. Freeze the intended final head.
5. Run all six required CI gates on that exact head.
6. Inspect the actual result of every required job.
7. Record the exact final SHA and CI run.

A previous green run on an earlier SHA does not establish that the current head is green.

### Step 7 — Completion and phase progression

A batch or phase may only be declared complete when:

- Its assigned scope is implemented.
- Its acceptance requirements have evidence.
- Relevant browser/PWA and Android/Room checks pass.
- Known manual limitations are explicitly recorded.
- All six required CI gates pass on the final exact head.
- Required documentation is current.
- The phase's formal exit criteria are satisfied.

Do not begin the next phase just because implementation appears nearly finished.

## 4. Six-gate CI contract

The six required gates are:

1. Architecture.
2. Web/PWA.
3. Android/Room.
4. Encrypted backup restore.
5. Production geocoder.
6. Integrated regression.

All six must pass on the same final head before phase or batch completion.

A pending, cancelled, missing or failed job is not a pass.

If CI is red:

1. Identify the actual failing job.
2. Inspect its failure output.
3. Determine whether the cause is implementation, test data, environment or setup.
4. Correct the underlying cause.
5. Run focused validation.
6. Rerun the required CI gates on the resulting head.

Never report green CI until the actual results establish it.

## 5. Progress and reporting contract

Reports must use straightforward language and explain:

### What changed

Describe actual application behaviour and what users can now do.

### What was completed

Identify the acceptance gaps closed and the production areas changed.

### What proves it works

List actual tests, device or emulator checks, CI results and evidence.

### What remains

Identify incomplete requirements, deferred items, blockers and manual limitations.

### Scope and safety

Confirm whether the work stayed within the approved scope and whether protected PRs remained untouched.

### Progress quality

Distinguish implementation activity from verified acceptance progress. Do not use commit counts or lines changed as substitutes for completed outcomes.

Always identify the relevant PR, commit SHA and CI run when reporting repository validation.

Never claim an action, test, review or repository change that did not actually occur.

## 6. Continuous application of this contract

Apply this contract by default to every Sam Travels work cycle.

Before each cycle, perform a scope and execution self-check:

- Is this the correct repository and current head?
- What is the largest coherent approved slice?
- What production owners and acceptance requirements are involved?
- Am I avoiding unrelated scope?
- Which focused tests are necessary?
- What evidence will prove completion?
- Are there protected PRs or authorization boundaries?
- Is a full CI run justified at this checkpoint?

After each cycle, identify the next largest compatible unfinished slice.

Do not require the user to repeat these instructions or manually select every technical subtask when the next step is already authorized and clear.

Do not interpret this standing instruction as permission to perform actions requiring separate approval.

## 7. Authorization and transparency

The user retains control over:

- Scope changes.
- Protected PR changes.
- Merging and closing PRs.
- Draft-status changes.
- Phase progression where approval is required.
- Other consequential repository actions.

If an action requires authorization, ask only for that authorization and continue with work that is already permitted.

If a tool, permission or environment prevents execution, report the limitation honestly. Never imply background monitoring or autonomous work between conversations.

## 8. Governing principle

**Maximize meaningful implementation and verified acceptance progress per work cycle. Minimize avoidable splitting, repeated CI runs, unnecessary documentation-only cycles and unrelated changes. Preserve quality, scope, evidence and repository safety without exception.**

This contract is the default operating standard for Sam Travels until the user explicitly changes or supersedes it.
