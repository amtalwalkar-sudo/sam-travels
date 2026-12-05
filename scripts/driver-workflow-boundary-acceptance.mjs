import assert from "node:assert/strict";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";

async function installBoundaryIntentCommitFailure(page) {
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
    window.__restoreBoundaryIntentAdd = () => { IDBObjectStore.prototype.add = originalAdd; };
    window.__boundaryIntentFailureWasInjected = () => failed;
  });
}

async function readRotationEvents(page) {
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
    return rows.filter(event => event.command.eventType === "shift_rotate");
  });
}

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
  try {
    await page.getByText("Fare and trip financials required", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  } catch (cause) {
    const diagnostic = await page.evaluate(async () => {
      const request = indexedDB.open("sam-travels-browser");
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const read = (store, key) => new Promise((resolve, reject) => {
        const req = key === undefined ? db.transaction(store, "readonly").objectStore(store).getAll()
          : db.transaction(store, "readonly").objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const [state, intents, events, records] = await Promise.all([
        read("driverState", "driver-state"), read("driverIntents"), read("driverEvents"), read("records"),
      ]);
      db.close();
      return {
        driverMessage: document.querySelector(".driver-message")?.textContent ?? "",
        driverState: state?.value ?? null,
        pendingIntents: intents.filter(item => item.status !== "recorded").map(item => ({
          eventType: item.command?.eventType, status: item.status, reason: item.reason,
        })),
        latestEvents: events.slice(-4).map(item => ({
          eventType: item.command?.eventType, revision: item.revision, committedAt: item.committedAt,
        })),
        financialObligations: records.filter(item => item.id?.startsWith("work:trip-financial-obligation:"))
          .map(item => ({ id: item.id, kind: item.data?.kind, status: item.data?.status, endRideEventId: item.data?.endRideEventId })),
      };
    });
    throw new Error("Completed-ride financial obligation was not rendered after end_ride: " +
      JSON.stringify(diagnostic) + "; original=" + (cause instanceof Error ? cause.message : String(cause)));
  }
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.getByText("04:00 operational-day boundary reached", { exact: true }).count(), 0,
    "04:00 odometer confirmation must remain deferred while the required Fare is unsaved");
  await page.getByLabel("Fare in rupees").fill("250");
  await page.getByText("Add Toll (optional)", { exact: true }).click();
  await page.getByLabel("Toll in rupees").fill("10");
  await page.getByLabel("Toll paid by").selectOption("driver");
  await page.getByText("Add Parking (optional)", { exact: true }).click();
  await page.getByLabel("Parking in rupees").fill("5");
  await page.getByLabel("Parking paid by").selectOption("customer");
  await page.getByRole("button", { name: "Submit trip financials", exact: true }).click();
  await page.getByText("Fare and trip financials submitted", { exact: true }).waitFor({ state: "visible" });
  await page.getByText("04:00 operational-day boundary reached", { exact: true }).waitFor({ state: "visible" });
  const boundaryOdometer = page.getByLabel("Boundary odometer (km)");
  assert.equal(await boundaryOdometer.inputValue(), "1000",
    "deferred boundary confirmation must prefill the last confirmed odometer");
  await boundaryOdometer.fill("1010");
  const rotateButton = page.getByRole("button", { name: "Confirm odometer and rotate shift", exact: true });
  assert.equal(await rotateButton.isEnabled(), true, "the odometer confirmation must be actionable after Fare is saved");
  const rotationsBeforeFailure = await readRotationEvents(page);
  await assertVisibleControlsAccessible(page, "04:00 boundary confirmation before persistence attempt");
  await installBoundaryIntentCommitFailure(page);
  await rotateButton.click();
  await page.locator(".driver-message").filter({
    hasText: "injected_work_intent_persistence_failure",
  }).waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__boundaryIntentFailureWasInjected?.()), true);
  assert.equal(await rotateButton.isEnabled(), true, "failed 04:00 rotation must remain actionable for retry");
  assert.equal((await readRotationEvents(page)).length, rotationsBeforeFailure.length,
    "failed 04:00 rotation must not leave a partial shift_rotate event");
  await assertVisibleControlsAccessible(page, "04:00 boundary confirmation after persistence failure");
  await page.evaluate(() => window.__restoreBoundaryIntentAdd?.());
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

  const outgoingShiftId = rotationEvents[0].command.rotation.outgoingShiftId;
  const ownership = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["records", "driverState", "driverEvents"], "readonly");
    const recordsRequest = tx.objectStore("records").getAll();
    const stateRequest = tx.objectStore("driverState").get("driver-state");
    const selectedRequest = tx.objectStore("records").get("work:selected-driver");
    const eventsRequest = tx.objectStore("driverEvents").getAll();
    const [records, stateRow, selected, events] = await Promise.all([
      new Promise((resolve, reject) => { recordsRequest.onsuccess = () => resolve(recordsRequest.result); recordsRequest.onerror = () => reject(recordsRequest.error); }),
      new Promise((resolve, reject) => { stateRequest.onsuccess = () => resolve(stateRequest.result); stateRequest.onerror = () => reject(stateRequest.error); }),
      new Promise((resolve, reject) => { selectedRequest.onsuccess = () => resolve(selectedRequest.result); selectedRequest.onerror = () => reject(selectedRequest.error); }),
      new Promise((resolve, reject) => { eventsRequest.onsuccess = () => resolve(eventsRequest.result); eventsRequest.onerror = () => reject(eventsRequest.error); }),
    ]);
    db.close();
    const financials = records.filter(row =>
      row.id.startsWith("work:trip-financial-obligation:") &&
      row.data?.kind === "completed_ride_financials" &&
      row.data?.status === "submitted" &&
      row.data?.tripContext?.shiftId
    );
    const outgoingTrip = events.filter(event => event.command?.eventType === "end_ride")
      .sort((left, right) => left.committedAt.localeCompare(right.committedAt)).at(-1);
    return { financials, outgoingTrip, state: stateRow?.value, selected: selected?.data };
  });
  const outgoingFinancials = ownership.financials.filter(row =>
    row.data.tripContext.shiftId === outgoingShiftId
  );
  assert.ok(outgoingFinancials.length >= 1,
    "submitted financial records from completed trips must retain outgoing-shift ownership");
  const currentTripFinancials = outgoingFinancials.filter(row =>
    row.data.endRideEventId === ownership.outgoingTrip?.eventId
  );
  assert.equal(currentTripFinancials.length, 1,
    "the trip completed immediately before boundary rotation must have exactly one submitted financial obligation");
  const financial = currentTripFinancials[0].data;
  assert.equal(financial.farePaise, 25000, "the submitted Fare must remain attached to the outgoing shift");
  assert.equal(financial.tollPaise, 1000, "the submitted Toll must remain attached to the outgoing shift");
  assert.equal(financial.tollPayer, "driver", "the Toll payer must be preserved with the outgoing trip financials");
  assert.equal(financial.parkingPaise, 500, "the submitted Parking must remain attached to the outgoing shift");
  assert.equal(financial.parkingPayer, "customer", "the Parking payer must be preserved with the outgoing trip financials");
  assert.equal(financial.tripContext.operationalDate, dailyDistance.data.operationalDate,
    "trip financials and the outgoing daily business-kilometre contribution must share the outgoing operational date");
  assert.equal(financial.tripContext.shiftId, outgoingShiftId,
    "the trip financial source context must not be reassigned to the incoming shift");

  assert.equal(ownership.state?.shiftId, eventId,
    "the incoming shift state must use the rotation event as its new shift identity");
  assert.equal(ownership.state?.shiftStartedAt, boundary.boundaryAt,
    "the incoming shift must start at the confirmed operational boundary");
  assert.equal(ownership.state?.shiftStartOdometerKm, 1010,
    "the incoming shift baseline must equal the outgoing shift's confirmed end reading");
  assert.equal(ownership.state?.lastConfirmedOdometerKm, 1010,
    "the latest confirmed odometer must be the shared boundary reading");
  assert.equal(ownership.state?.shiftStartPersonalKm, 0,
    "the shared boundary reading must not create an inter-shift personal-distance gap");
  assert.equal(ownership.selected?.lockedShiftId, eventId,
    "the continuous driver assignment lock must move to the incoming shift exactly once");
}
