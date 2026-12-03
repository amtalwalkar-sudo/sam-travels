import assert from "node:assert/strict";

async function readAuthoritativeRecords(page) {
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
    return rows;
  });
}

async function installNextAdminRecordCommitFailure(page) {
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    const originalAdd = IDBObjectStore.prototype.add;
    let failed = false;
    const shouldFail = function(value) {
      return !failed && this.name === "records" && typeof value?.id === "string";
    };
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail.call(this, value)) {
        failed = true;
        this.transaction.abort();
        throw new Error("injected_admin_record_commit_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    IDBObjectStore.prototype.add = function(value, ...args) {
      if (shouldFail.call(this, value)) {
        failed = true;
        this.transaction.abort();
        throw new Error("injected_admin_record_commit_failure");
      }
      return originalAdd.call(this, value, ...args);
    };
    window.__restoreAdminRecordCommitFailure = () => {
      IDBObjectStore.prototype.put = originalPut;
      IDBObjectStore.prototype.add = originalAdd;
    };
    window.__adminRecordCommitFailureWasInjected = () => failed;
  });
}

/** Injects one failure into the production-composed Admin action's authoritative IndexedDB record write. */
export async function exerciseAdminRecordCommitFailure(page, submit, successText, actionName) {
  const before = await readAuthoritativeRecords(page);
  await installNextAdminRecordCommitFailure(page);
  await submit();
  await page.getByRole("status").filter({
    hasText: "injected_admin_record_commit_failure",
  }).last().waitFor({ state: "visible", timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__adminRecordCommitFailureWasInjected?.()), true,
    actionName + " must reach the authoritative records persistence boundary");
  assert.deepEqual(await readAuthoritativeRecords(page), before,
    actionName + " failure must leave authoritative records unchanged");
  await page.evaluate(() => window.__restoreAdminRecordCommitFailure?.());
  await submit();
  await page.getByRole("status").filter({ hasText: successText }).last().waitFor({
    state: "visible", timeout: 15000,
  });
  const afterRetry = await readAuthoritativeRecords(page);
  assert.notDeepEqual(afterRetry, before,
    actionName + " retry must produce an authoritative durable record change");
  console.log("[admin-production-failure] " + actionName + ": atomic failure, unchanged read-back and successful retry passed");
}
