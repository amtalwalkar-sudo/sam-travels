import assert from "node:assert/strict";

async function readPaymentLedger(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const get = tx.objectStore("records").getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    db.close();
    return rows.filter(row => row.id.startsWith("feature:finance:payments:"))
      .flatMap(row => row.data?.entries ?? []);
  });
}

export async function exerciseFinancePaymentCommitFailure(page, paymentPanel) {
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail && this.name === "records" &&
          value?.id?.startsWith("feature:finance:payments:")) {
        shouldFail = false;
        this.transaction.abort();
        throw new Error("injected_finance_payment_commit_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    window.__restoreFinancePaymentPut = () => { IDBObjectStore.prototype.put = originalPut; };
  });
  const savePayment = paymentPanel.getByRole("button", { name: "Save payment", exact: true });
  await savePayment.click();
  await paymentPanel.getByRole("status").filter({ hasText: "injected_finance_payment_commit_failure" }).waitFor();
  assert.equal(await savePayment.isEnabled(), true, "failed Finance payment must be retryable");
  assert.equal(await paymentPanel.getByLabel("Amount paid (₹)").inputValue(), "100000",
    "failed Finance payment must retain its amount");
  assert.equal(await paymentPanel.getByLabel("Transaction reference (optional)").inputValue(), "EMI-ACCEPTANCE-1",
    "failed Finance payment must retain its reference");
  assert.equal((await readPaymentLedger(page)).some(entry => entry.reference === "EMI-ACCEPTANCE-1"), false,
    "failed Finance payment must not leave a partial ledger entry");
  await page.evaluate(() => window.__restoreFinancePaymentPut?.());
  // The shared form runtime durably retains a pending submission intent after
  // the injected commit failure. Close and resume the draft so the UI reloads
  // that authoritative pending revision before replaying the same operation.
  await paymentPanel.getByRole("button", { name: "Close payment draft", exact: true }).click();
  await paymentPanel.getByRole("button", { name: "Resume payment draft", exact: true }).click();
  await paymentPanel.getByLabel("Amount paid (₹)").waitFor({ state: "visible" });
  assert.equal(await paymentPanel.getByLabel("Amount paid (₹)").inputValue(), "100000",
    "resumed pending payment must restore the original amount");
  assert.equal(await paymentPanel.getByLabel("Transaction reference (optional)").inputValue(), "EMI-ACCEPTANCE-1",
    "resumed pending payment must restore the original reference");
  const resumedSavePayment = paymentPanel.getByRole("button", { name: "Save payment", exact: true });
  await resumedSavePayment.click();
  await paymentPanel.getByRole("status").filter({ hasText: "Payment recorded atomically." }).waitFor({ state: "visible" });
}

export async function exerciseFinanceReversalCommitFailure(page, paymentPanel, creditPaymentRow, today) {
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail && this.name === "records" &&
          value?.id?.startsWith("feature:finance:payments:")) {
        shouldFail = false;
        this.transaction.abort();
        throw new Error("injected_finance_reversal_commit_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    window.__restoreFinanceReversalPut = () => { IDBObjectStore.prototype.put = originalPut; };
  });
  const reversePayment = creditPaymentRow.getByRole("button", { name: "Reverse", exact: true });
  await reversePayment.click();
  await paymentPanel.getByRole("status").filter({ hasText: "injected_finance_reversal_commit_failure" }).waitFor();
  assert.equal(await reversePayment.isEnabled(), true, "failed Finance reversal must be retryable");
  assert.equal(await paymentPanel.getByText("Reversal · " + today, { exact: false }).count(), 0,
    "failed Finance reversal must not render as committed");
  const ledgerAfterFailedReversal = await readPaymentLedger(page);
  const originalCredit = ledgerAfterFailedReversal.find(entry =>
    entry.kind === "payment" && entry.reference === "CREDIT-ACCEPTANCE-1");
  assert.ok(originalCredit, "the original credit payment must remain in the ledger");
  assert.equal(ledgerAfterFailedReversal.some(entry =>
    entry.kind === "reversal" && entry.paymentId === originalCredit.id), false,
  "failed Finance reversal must not leave a partial ledger entry");
  await page.evaluate(() => window.__restoreFinanceReversalPut?.());
  await reversePayment.click();
  await paymentPanel.getByRole("status").filter({ hasText: "Full payment reversal recorded." }).waitFor({ state: "visible" });
  await paymentPanel.getByText("Reversal · " + today, { exact: false }).waitFor({ state: "visible" });
}
