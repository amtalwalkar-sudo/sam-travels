import assert from "node:assert/strict";

async function readLoanEvidence(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const read = db.transaction("records", "readonly").objectStore("records").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    const loan = rows.find(row => row.id.startsWith("feature:finance:loan:") &&
      row.data?.details?.loanName === "Admin Browser Loan");
    if (!loan) throw new Error("acceptance_loan_record_not_found");
    const suffix = loan.id.slice("feature:finance:loan:".length);
    const prepayments = rows.find(row => row.id === "feature:finance:prepayments:" + suffix);
    const payments = rows.find(row => row.id === "feature:finance:payments:" + suffix);
    return {
      loanRevision: loan.revision, lifecycleState: loan.data.lifecycleState,
      prepaymentRecordRevision: prepayments?.revision ?? null,
      prepaymentRevisions: prepayments?.data?.revisions?.length ?? 0,
      paymentLedgerRevision: payments?.revision ?? null,
      paymentEntries: payments?.data?.entries?.length ?? 0,
      settlements: (payments?.data?.entries ?? []).filter(entry => entry.kind === "settlement").length,
    };
  });
}

async function bumpLoanRevision(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction("records", "readwrite");
      const store = transaction.objectStore("records");
      const read = store.getAll();
      let updated;
      read.onsuccess = () => {
        const loan = read.result.find(row => row.id.startsWith("feature:finance:loan:") &&
          row.data?.details?.loanName === "Admin Browser Loan");
        if (!loan) { transaction.abort(); reject(new Error("acceptance_loan_record_not_found")); return; }
        loan.revision += 1;
        loan.updatedAt = new Date().toISOString();
        updated = { id: loan.id, revision: loan.revision };
        store.put(loan);
      };
      read.onerror = () => reject(read.error);
      transaction.oncomplete = () => resolve(updated);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("acceptance_loan_revision_update_aborted"));
    });
    db.close();
    return result;
  });
}

async function injectLoanAtomicCommitFailure(page, restoreName) {
  await page.evaluate((restoreName) => {
    const originalPut = IDBObjectStore.prototype.put;
    let failed = false;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (!failed && this.name === "records" &&
          value?.id?.startsWith("feature:finance:loan:")) {
        failed = true;
        this.transaction.abort();
        throw new Error("injected_finance_loan_atomic_commit_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    window[restoreName] = () => { IDBObjectStore.prototype.put = originalPut; };
    window[restoreName + "WasInjected"] = () => failed;
  }, restoreName);
}

async function assertLoanCommitFailureAndRestore(page, restoreName, before, kind) {
  const status = page.getByRole("status").filter({ hasText: "injected_finance_loan_atomic_commit_failure" });
  await status.waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.evaluate(name => window[name + "WasInjected"]?.(), restoreName), true,
    kind + " must inject failure at the production Loan aggregate commit boundary");
  const after = await readLoanEvidence(page);
  assert.deepEqual(after, before, kind + " failure must leave Loan, ledger and prepayment state unchanged");
  await page.evaluate(name => window[name]?.(), restoreName);
}

export async function exerciseStalePrepaymentPreview(page, paymentPanel, today) {
  await paymentPanel.getByRole("button", { name: "Prepay principal", exact: true }).click();
  await paymentPanel.getByLabel("Prepayment date").fill(today);
  await paymentPanel.getByLabel("Principal amount (₹)").fill("5000");
  await paymentPanel.getByRole("button", { name: "Preview prepayment", exact: true }).click();
  await paymentPanel.getByText("Review before confirmation", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const before = await readLoanEvidence(page);
  const bumped = await bumpLoanRevision(page);
  assert.equal(bumped.revision, before.loanRevision + 1);
  const afterBump = await readLoanEvidence(page);
  await paymentPanel.getByRole("button", { name: "Confirm prepayment", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Refresh the prepayment preview before confirming." }).waitFor({ state: "visible" });
  assert.equal(await paymentPanel.getByRole("button", { name: "Confirm prepayment", exact: true }).count(), 0);
  const afterStale = await readLoanEvidence(page);
  assert.equal(afterStale.loanRevision, afterBump.loanRevision);
  assert.equal(afterStale.prepaymentRevisions, afterBump.prepaymentRevisions);
  assert.equal(afterStale.paymentEntries, afterBump.paymentEntries);
  await paymentPanel.getByRole("button", { name: "Preview prepayment", exact: true }).click();
  await paymentPanel.getByText("Review before confirmation", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const beforeCommit = await readLoanEvidence(page);
  await injectLoanAtomicCommitFailure(page, "__restorePrepaymentLoanPut");
  const confirm = paymentPanel.getByRole("button", { name: "Confirm prepayment", exact: true });
  await confirm.click();
  await assertLoanCommitFailureAndRestore(page, "__restorePrepaymentLoanPut", beforeCommit, "Prepayment");
  await paymentPanel.getByRole("button", { name: "Close prepayment draft", exact: true }).click();
  await paymentPanel.getByRole("button", { name: "Resume prepayment draft", exact: true }).click();
  await paymentPanel.getByText("Review before confirmation", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await confirm.isEnabled(), true, "resumed pending prepayment must be actionable for retry");
  await confirm.click();
  await paymentPanel.getByRole("status").filter({ hasText: "Principal prepayment and revised schedule committed atomically." }).waitFor({ state: "visible", timeout: 15000 });
  const afterRetry = await readLoanEvidence(page);
  assert.equal(afterRetry.loanRevision, beforeCommit.loanRevision + 1, "prepayment retry must advance the Loan once");
  assert.equal(afterRetry.prepaymentRevisions, beforeCommit.prepaymentRevisions + 1, "prepayment retry must append exactly one immutable revision");
  assert.equal(afterRetry.paymentEntries, beforeCommit.paymentEntries, "prepayment must not mutate the EMI payment ledger");
}

export async function exerciseStaleSettlementPreview(page, paymentPanel, settlementDate) {
  await paymentPanel.getByRole("button", { name: "Settle & close", exact: true }).click();
  await paymentPanel.getByLabel("Settlement date").fill(settlementDate);
  await paymentPanel.getByRole("button", { name: "Check settlement amount", exact: true }).click();
  await paymentPanel.getByRole("button", { name: "Checking…", exact: true }).waitFor({ state: "visible", timeout: 5000 });
  await paymentPanel.getByRole("button", { name: "Check settlement amount", exact: true }).waitFor({ state: "visible", timeout: 10000 });
  await paymentPanel.getByText("Settlement amount:", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
  const before = await readLoanEvidence(page);
  const bumped = await bumpLoanRevision(page);
  assert.equal(bumped.revision, before.loanRevision + 1);
  const afterBump = await readLoanEvidence(page);
  await paymentPanel.getByRole("button", { name: "Confirm settlement and close Loan", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Refresh the settlement amount before confirming." }).waitFor({ state: "visible" });
  assert.equal(await paymentPanel.getByRole("button", { name: "Confirm settlement and close Loan", exact: true }).count(), 0);
  const afterStale = await readLoanEvidence(page);
  assert.equal(afterStale.loanRevision, afterBump.loanRevision);
  assert.notEqual(afterStale.lifecycleState, "closed");
  assert.equal(afterStale.settlements, afterBump.settlements);
  assert.equal(afterStale.paymentEntries, afterBump.paymentEntries);
  await paymentPanel.getByRole("button", { name: "Check settlement amount", exact: true }).click();
  await paymentPanel.getByText("Settlement amount:", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
  const beforeCommit = await readLoanEvidence(page);
  await injectLoanAtomicCommitFailure(page, "__restoreSettlementLoanPut");
  const confirm = paymentPanel.getByRole("button", { name: "Confirm settlement and close Loan", exact: true });
  await confirm.click();
  await assertLoanCommitFailureAndRestore(page, "__restoreSettlementLoanPut", beforeCommit, "Settlement");
  await paymentPanel.getByRole("button", { name: "Close settlement draft", exact: true }).click();
  await paymentPanel.getByRole("button", { name: "Resume settlement draft", exact: true }).click();
  await paymentPanel.getByText("Settlement amount:", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await confirm.isEnabled(), true, "resumed pending settlement must be actionable for retry");
  await confirm.click();
  await paymentPanel.getByRole("status").filter({ hasText: "Final settlement recorded and Loan closed." }).waitFor({ state: "visible" });
  const afterRetry = await readLoanEvidence(page);
  assert.equal(afterRetry.loanRevision, beforeCommit.loanRevision + 1, "settlement retry must close the Loan exactly once");
  assert.equal(afterRetry.lifecycleState, "closed");
  assert.equal(afterRetry.settlements, beforeCommit.settlements + 1, "settlement retry must append exactly one ledger entry");
  assert.equal(afterRetry.paymentEntries, beforeCommit.paymentEntries + 1, "settlement retry must append one and only one payment-ledger entry");
}
