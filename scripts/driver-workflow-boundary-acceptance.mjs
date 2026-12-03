import assert from "node:assert/strict";

export async function exerciseDeferredBoundaryAfterFare(page) {
  // The current trip was created before 04:00. Enter the active-ride state
  // before advancing the controlled clock across the operational boundary.
  await page.locator('input[type="range"][aria-label="Swipe to Start trip"]').press("End");
  await page.getByRole("heading", { name: "Trip Active", exact: true }).waitFor({ state: "visible" });
  const boundary = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const row = await new Promise((resolve, reject) => {
      const read = db.transaction("driverState", "readonly").objectStore("driverState").get("driver-state");
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    const startedMs = Date.parse(row.value.shiftStartedAt);
    const localClock = new Date(startedMs + 330 * 60_000);
    localClock.setUTCHours(4, 0, 0, 0);
    if (localClock.getTime() <= startedMs + 330 * 60_000) localClock.setUTCDate(localClock.getUTCDate() + 1);
    const boundaryMs = localClock.getTime() - 330 * 60_000;
    window.__workflowSetNow(boundaryMs + 60_000);
    return { boundaryAt: new Date(boundaryMs).toISOString(), now: new Date().toISOString() };
  });
  assert.ok(Date.parse(boundary.now) > Date.parse(boundary.boundaryAt),
    "the controlled browser clock must cross the next 04:00 Asia/Kolkata boundary");
  // Allow the Work clock subscription to observe the controlled time before
  // asserting that an active ride suppresses the boundary prompt.
  await page.waitForTimeout(1100);
  assert.equal(await page.getByText("04:00 operational-day boundary reached", { exact: true }).count(), 0,
    "04:00 odometer confirmation must not interrupt an active ride");

  await page.locator('input[type="range"][aria-label="Swipe to End trip"]').press("End");
  await page.getByText("Fare and trip financials required", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.getByText("04:00 operational-day boundary reached", { exact: true }).count(), 0,
    "04:00 odometer confirmation must remain deferred while the required Fare is unsaved");
  await page.getByLabel("Fare in rupees").fill("0");
  await page.getByRole("button", { name: "Submit trip financials", exact: true }).click();
  await page.getByText("Fare and trip financials submitted", { exact: true }).waitFor({ state: "visible" });
  await page.getByText("04:00 operational-day boundary reached", { exact: true }).waitFor({ state: "visible" });
  const boundaryOdometer = page.getByLabel("Boundary odometer (km)");
  assert.equal(await boundaryOdometer.inputValue(), "1000",
    "deferred boundary confirmation must prefill the last confirmed odometer");
  await boundaryOdometer.fill("1010");
  const rotateButton = page.getByRole("button", { name: "Confirm odometer and rotate shift", exact: true });
  assert.equal(await rotateButton.isEnabled(), true, "the odometer confirmation must be actionable after Fare is saved");
  await rotateButton.click();
  let rotationEvents = [];
  let rotationSnapshot;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    rotationSnapshot = await page.evaluate(async () => {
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
      const stores = Array.from(db.objectStoreNames);
      db.close();
      return { rows, stores };
    });
    rotationEvents = rotationSnapshot.rows.filter(event => event.command.eventType === "shift_rotate");
    if (rotationEvents.length > 0) break;
    await page.waitForTimeout(250);
  }
  assert.equal(rotationEvents.length, 1,
    "the deferred 04:00 boundary must rotate exactly once; " +
    JSON.stringify({
      driverMessage: await page.locator(".driver-message").textContent().catch(() => ""),
      state: await page.getByRole("heading").allTextContents(),
      stores: rotationSnapshot?.stores,
      events: rotationSnapshot?.rows?.map(event => ({
        eventType: event.command?.eventType, status: event.status, reason: event.reason,
      })),
    }));
  assert.equal(rotationEvents[0].command.rotation.boundaryAt, boundary.boundaryAt);
  assert.equal(rotationEvents[0].command.odometer.readingKm, 1010,
    "the edited boundary reading must be the authoritative shared end/start odometer");
  assert.equal(rotationEvents[0].command.odometer.businessKm, 10,
    "an upward edit at the 04:00 boundary belongs to outgoing-day business kilometres");
  assert.equal(rotationEvents[0].command.odometer.personalKm, undefined,
    "the 04:00 boundary increase must not be classified as personal kilometres");
  assert.equal(rotationEvents[0].command.odometer.previousConfirmedKm, undefined,
    "the 04:00 boundary must not use the normal inter-shift personal-gap fields");
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  const eventId = rotationEvents[0].eventId;
  const dailyDistance = await page.evaluate(async (eventId) => {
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
    return rows.find(row => row.id.startsWith("work:daily-business-km:") &&
      row.data?.entries?.some(entry => entry.shiftEndEventId === eventId));
  }, eventId);
  assert.ok(dailyDistance, "the 04:00 rotation must create its outgoing daily business-kilometre contribution");
  assert.equal(dailyDistance.data.totalBusinessKm, 10,
    "the edited boundary increase must be allocated to the outgoing operational day's business total");
}
