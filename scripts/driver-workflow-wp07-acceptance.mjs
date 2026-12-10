import assert from "node:assert/strict";

export async function verifyCancellationFeeBlocksEndShift(page) {
  await page.locator('input[type="range"][aria-label="Swipe to Going to pickup"]').press("End");
  await page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Cancel trip", exact: true }).click();
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  await page.getByText("Cancellation fee required", { exact: true }).waitFor({ state: "visible" });
  const endShift = page.getByRole("button", { name: "End shift", exact: true });
  await endShift.waitFor({ state: "visible" });
  assert.equal(await endShift.isDisabled(), true, "pending Cancellation Fee must disable End Shift");
  await page.getByLabel("Cancellation fee in rupees").fill("0");
  await page.getByRole("button", { name: "Save cancellation fee", exact: true }).click();
  await page.getByText("Cancellation fee required", { exact: true }).waitFor({ state: "detached" });
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "End shift");
    const swipe = document.querySelector('input[type="range"][aria-label="Swipe to Going to pickup"]');
    return button instanceof HTMLButtonElement && !button.disabled && swipe instanceof HTMLInputElement && !swipe.disabled;
  }, null, { timeout: 15000 });
}

async function readWorkSnapshot(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const [state, events] = await Promise.all([
      new Promise((resolve, reject) => {
        const read = db.transaction("driverState", "readonly").objectStore("driverState").get("driver-state");
        read.onsuccess = () => resolve(read.result?.value ?? null);
        read.onerror = () => reject(read.error);
      }),
      new Promise((resolve, reject) => {
        const read = db.transaction("driverEvents", "readonly").objectStore("driverEvents").getAll();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      }),
    ]);
    db.close();
    return { state, eventIds: events.map(item => item.eventId), events };
  });
}

export async function verifyPendingFareAllowsEndShift(page) {
  const endShift = page.getByRole("button", { name: "End shift", exact: true });
  await endShift.waitFor({ state: "visible" });
  // End Ride commits before its independent GPS sidecar finishes. Do not
  // classify that legitimate short-lived recovery state as a Fare blocker:
  // wait until the command intents are fully recorded, then assert the Fare-only
  // End Shift contract against the settled rendered state.
  await page.waitForFunction(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const intents = await new Promise((resolve, reject) => {
      const read = db.transaction("driverIntents", "readonly").objectStore("driverIntents").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return intents.every(item => item.status === "recorded");
  }, null, { timeout: 15000 });
  await page.getByText("Fare and trip financials required", { exact: true }).waitFor({ state: "visible" });
  // The obligation workspace deliberately disables End Shift while its
  // cancellation-fee read is refreshing. Wait for that fail-closed read to
  // settle before asserting the Fare-only contract; intent recording alone
  // does not mean the independent obligation reads are ready.
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "End shift");
    return button instanceof HTMLButtonElement && !button.disabled;
  }, null, { timeout: 15000 });
  assert.equal(await endShift.isDisabled(), false, "pending Fare alone must not disable End Shift after obligation reads settle");
  await page.getByLabel("Shift-end odometer (km)").fill("1010");
  await endShift.click();
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  await page.getByText("Fare and trip financials required", { exact: true }).waitFor({ state: "visible" });
  const before = await readWorkSnapshot(page);
  assert.equal(before.state.state, "idle", "End Shift must leave Work Offline while Fare remains pending");
  const shiftEndEvent = before.events.find(item =>
    item.command.eventType === "shift_end" && item.command.odometer?.readingKm === 1010,
  );
  assert.ok(shiftEndEvent, "End Shift must commit its business event");
  await page.getByLabel("Fare in rupees").fill("0");
  await page.getByRole("button", { name: "Submit trip financials", exact: true }).click();
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  const after = await readWorkSnapshot(page);
  assert.deepEqual(after.state, before.state, "late Fare must not change the ended Work projection");
  assert.deepEqual(after.eventIds, before.eventIds, "late Fare must not create another Work event");
  return shiftEndEvent;
}
