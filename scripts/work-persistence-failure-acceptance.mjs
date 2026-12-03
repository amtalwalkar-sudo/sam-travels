import assert from "node:assert/strict";

async function readDriverEvents(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const read = db.transaction("driverEvents", "readonly").objectStore("driverEvents").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return rows;
  });
}

async function readPendingIntents(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const read = db.transaction("driverIntents", "readonly").objectStore("driverIntents").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return rows;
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

export async function exerciseWorkIntentPersistenceFailure(page, action, retryAssertion, eventType) {
  const before = await readDriverEvents(page);
  const beforeCount = before.filter(event => event.command.eventType === eventType).length;
  await installWorkIntentCommitFailure(page);
  await action();
  await page.locator(".driver-message").filter({
    hasText: "injected_work_intent_persistence_failure",
  }).waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__workIntentFailureWasInjected?.()), true,
    eventType + " must exercise the production PWA intent-persistence boundary");
  assert.equal((await readDriverEvents(page)).length, before.length,
    eventType + " persistence failure must not commit an event or advance durable workflow state");
  await page.evaluate(() => window.__restoreWorkIntentAdd?.());
  await action();
  await retryAssertion();
  const after = await readDriverEvents(page);
  const committedCount = after.filter(event => event.command.eventType === eventType).length;
  if (committedCount === beforeCount) {
    const pending = await readPendingIntents(page);
    assert.equal(pending.filter(item => item.command.eventType === eventType &&
      (item.status === "pending_location" || item.status === "needs_attention")).length, 1,
    eventType + " retry must retain exactly one durable pending/needs-attention intent while GPS is unresolved");
  } else {
    assert.equal(committedCount, beforeCount + 1,
      eventType + " retry must commit exactly one authoritative event");
  }
}
