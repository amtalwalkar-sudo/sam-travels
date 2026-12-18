import assert from "node:assert/strict";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";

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
    return rows.filter(row => !row.id.startsWith("__sam_travels_form_working_copy__:"));
  });
}

async function readFormWorkingCopies(page) {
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
    return rows.filter(row => row.id.startsWith("__sam_travels_form_working_copy__:"))
      .map(row => row.data);
  });
}

async function readVisibleAdminFormValues(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll(
    "form input, form select, form textarea",
  )).filter(element => element.getClientRects().length > 0).map(element => ({
    tag: element.tagName,
    name: element.getAttribute("aria-label") ??
      Array.from(element.labels ?? []).map(label => label.textContent?.trim() ?? "").join(" "),
    type: element.getAttribute("type") ?? "",
    value: element.value,
    checked: typeof element.checked === "boolean" ? element.checked : undefined,
    selectedIndex: typeof element.selectedIndex === "number" ? element.selectedIndex : undefined,
  })));
}

async function installNextAdminRecordCommitFailure(page) {
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    const originalAdd = IDBObjectStore.prototype.add;
    let failed = false;
    const shouldFail = function(value) {
      return !failed && this.name === "records" && typeof value?.id === "string" &&
        !value.id.startsWith("__sam_travels_form_working_copy__:");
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
export async function exerciseAdminRecordCommitFailure(page, submit, successAssertion, actionName, prepareRetry) {
  const before = await readAuthoritativeRecords(page);
  const formValuesBefore = await readVisibleAdminFormValues(page);
  await assertVisibleControlsAccessible(page, actionName + " form before submit");
  await installNextAdminRecordCommitFailure(page);
  await submit();
  try {
    await page.getByRole("status").filter({
      hasText: "injected_admin_record_commit_failure",
    }).last().waitFor({ state: "visible", timeout: 15000 });
  } catch (error) {
    const statusTexts = await page.getByRole("status").allTextContents();
    const injected = await page.evaluate(() => window.__adminRecordCommitFailureWasInjected?.());
    const values = await readVisibleAdminFormValues(page);
    const workingCopies = await readFormWorkingCopies(page);
    throw new Error(actionName + " commit-failure injection did not surface; injected=" +
      JSON.stringify(injected) + "; statuses=" + JSON.stringify(statusTexts) +
      "; formValues=" + JSON.stringify(values) + "; workingCopies=" + JSON.stringify(workingCopies) +
      "; cause=" + String(error));
  }
  assert.equal(await page.evaluate(() => window.__adminRecordCommitFailureWasInjected?.()), true,
    actionName + " must reach the authoritative records persistence boundary");
  assert.deepEqual(await readAuthoritativeRecords(page), before,
    actionName + " failure must leave authoritative records unchanged");
  assert.deepEqual(await readVisibleAdminFormValues(page), formValuesBefore,
    actionName + " failure must retain every visible form value for retry");
  await assertVisibleControlsAccessible(page, actionName + " failed-save retry state");
  await page.evaluate(() => window.__restoreAdminRecordCommitFailure?.());
  if (prepareRetry) await prepareRetry();
  await assertVisibleControlsAccessible(page, actionName + " resumed pending draft");
  await submit();
  if (typeof successAssertion === "function") await successAssertion();
  else {
    const success = page.getByRole("status").filter({ hasText: successAssertion }).last();
    try {
      await success.waitFor({ state: "visible", timeout: 15000 });
    } catch (error) {
      const statusTexts = await page.getByRole("status").allTextContents();
      throw new Error(actionName + " retry did not reach success status " +
        JSON.stringify(successAssertion) + "; rendered statuses: " + JSON.stringify(statusTexts) +
        "; cause: " + String(error));
    }
  }
  const afterRetry = await readAuthoritativeRecords(page);
  assert.notDeepEqual(afterRetry, before,
    actionName + " retry must produce an authoritative durable record change");
  console.log("[admin-production-failure] " + actionName + ": atomic failure, unchanged read-back and successful retry passed");
}
