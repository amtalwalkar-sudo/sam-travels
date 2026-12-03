import assert from "node:assert/strict";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";

async function readWorkAuthoritativeSnapshot(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["driverEvents", "driverState", "driverIntents", "records"], "readonly");
    const readAll = store => new Promise((resolve, reject) => {
      const get = tx.objectStore(store).getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    const state = new Promise((resolve, reject) => {
      const get = tx.objectStore("driverState").get("driver-state");
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    const [events, intents, records, driverState] = await Promise.all([
      readAll("driverEvents"), readAll("driverIntents"), readAll("records"), state,
    ]);
    db.close();
    return {
      events, intents, driverState,
      continuationRecords: records.filter(row => row.id.startsWith("work:trip-financial-continuation:")),
    };
  });
}

async function installWorkIntentCommitFailure(page) {
  await page.evaluate(() => {
    const originalAdd = IDBObjectStore.prototype.add;
    let failed = false;
    IDBObjectStore.prototype.add = function(value, ...args) {
      if (!failed && this.name === "driverIntents") {
        failed = true;
        this.transaction.abort();
        throw new Error("injected_work_intent_persistence_failure");
      }
      return originalAdd.call(this, value, ...args);
    };
    window.__restoreWorkIntentAdd = () => { IDBObjectStore.prototype.add = originalAdd; };
    window.__workIntentFailureWasInjected = () => failed;
  });
}

async function readTripFinancialObligations(page) {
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
    return rows.filter(row => row.id.startsWith("work:trip-financial-obligation:"));
  });
}

export async function exerciseWorkFinancialCommitFailure(page, submit, retryAssertion, kind) {
  const before = await readTripFinancialObligations(page);
  const pending = before.find(row => row.data?.kind === kind && row.data?.status === "pending");
  assert.ok(pending, kind + " must have an authoritative pending obligation before submission");
  await assertVisibleControlsAccessible(page, kind + " financial form before submit");
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    const originalAdd = IDBObjectStore.prototype.add;
    let failed = false;
    const shouldFail = function(value) {
      return !failed && this.name === "records" &&
        value?.id?.startsWith("work:trip-financial-obligation:");
    };
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail.call(this, value)) {
        failed = true;
        this.transaction.abort();
        throw new Error("injected_work_financial_commit_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    IDBObjectStore.prototype.add = function(value, ...args) {
      if (shouldFail.call(this, value)) {
        failed = true;
        this.transaction.abort();
        throw new Error("injected_work_financial_commit_failure");
      }
      return originalAdd.call(this, value, ...args);
    };
    window.__restoreWorkFinancialCommitFailure = () => {
      IDBObjectStore.prototype.put = originalPut;
      IDBObjectStore.prototype.add = originalAdd;
    };
    window.__workFinancialFailureWasInjected = () => failed;
  });
  await submit();
  await page.locator(".driver-message").filter({
    hasText: "injected_work_financial_commit_failure",
  }).waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__workFinancialFailureWasInjected?.()), true,
    kind + " must exercise the production Work financial-record persistence boundary");
  assert.deepEqual(await readTripFinancialObligations(page), before,
    kind + " failed submission must preserve the pending obligation and create no partial financial result");
  await assertVisibleControlsAccessible(page, kind + " financial form after failed submit");
  await page.evaluate(() => window.__restoreWorkFinancialCommitFailure?.());
  await submit();
  await retryAssertion();
  const after = await readTripFinancialObligations(page);
  const saved = after.find(row => row.id === pending.id);
  assert.ok(saved, kind + " retry must update the original obligation rather than create a second record");
  assert.equal(saved.revision, pending.revision + 1,
    kind + " retry must commit exactly one new obligation revision");
  assert.equal(saved.data.status, "submitted",
    kind + " retry must move the original obligation to submitted");
  return saved;
}

export async function exerciseWorkIntentPersistenceFailure(page, action, retryAssertion, eventType) {
  const before = await readWorkAuthoritativeSnapshot(page);
  const beforeCount = before.events.filter(event => event.command.eventType === eventType).length;
  await assertVisibleControlsAccessible(page, eventType + " Work action before persistence attempt");
  await installWorkIntentCommitFailure(page);
  await action();
  await page.locator(".driver-message").filter({
    hasText: "injected_work_intent_persistence_failure",
  }).waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__workIntentFailureWasInjected?.()), true,
    eventType + " must exercise the production PWA intent-persistence boundary");
  assert.deepEqual(await readWorkAuthoritativeSnapshot(page), before,
    eventType + " persistence failure must leave event, state, intent and continuation records unchanged");
  await assertVisibleControlsAccessible(page, eventType + " Work action after persistence failure");
  await page.evaluate(() => window.__restoreWorkIntentAdd?.());
  await action();
  await retryAssertion();
  const after = await readWorkAuthoritativeSnapshot(page);
  const committedCount = after.events.filter(event => event.command.eventType === eventType).length;
  if (committedCount === beforeCount) {
    assert.equal(after.intents.filter(item => item.command.eventType === eventType &&
      (item.status === "pending_location" || item.status === "needs_attention")).length, 1,
    eventType + " retry must retain exactly one durable pending/needs-attention intent while GPS is unresolved");
  } else {
    assert.equal(committedCount, beforeCount + 1,
      eventType + " retry must commit exactly one authoritative event");
  }
}
