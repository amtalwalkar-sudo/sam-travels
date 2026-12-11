import assert from "node:assert/strict";
import { exerciseWorkIntentPersistenceFailure, exerciseWorkFinancialCommitFailure } from "./work-persistence-failure-acceptance.mjs";

async function readBrowserRecords(page) {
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
    return rows;
  });
}

async function readBrowserDriverEvents(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("driverEvents", "readonly");
      const get = tx.objectStore("driverEvents").getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    db.close();
    return rows;
  });
}

async function waitForDriverGpsEvidence(page, eventId, status) {
  // Poll the durable IndexedDB record explicitly. Do not rely on a page
  // waitForFunction wrapper: the acceptance harness must distinguish a
  // missing/pending record from the requested terminal evidence state.
  const readEvidence = () => page.evaluate(async eventId => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const row = await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const read = tx.objectStore("records").get("location-evidence:driver_event:" + eventId);
      read.onsuccess = () => resolve(read.result ?? null);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return row;
  }, eventId);

  let lastRow = null;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    lastRow = await readEvidence();
    if (lastRow?.data?.status === status) return lastRow.data;
    await page.waitForTimeout(250);
  }
  throw new Error("GPS evidence did not reach " + status + " for " + eventId +
    "; last persisted row: " + JSON.stringify(lastRow));
}

async function readTripObligation(page, kind, status) {
  return page.evaluate(async ({ kind, status }) => {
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
    return rows.find(row => row.id.startsWith("work:trip-financial-obligation:") &&
      row.data?.kind === kind && row.data?.status === status) ?? null;
  }, { kind, status });
}

async function waitForTripObligation(page, kind, status) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const row = await readTripObligation(page, kind, status);
    if (row) return row;
    await page.waitForTimeout(250);
  }
  const message = await page.locator(".driver-message").textContent().catch(() => "");
  const rows = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const all = await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const get = tx.objectStore("records").getAll();
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    db.close();
    return all.filter(row => row.id?.startsWith("work:trip-financial-obligation:"))
      .map(row => ({ id: row.id, kind: row.data?.kind, status: row.data?.status }));
  });
  throw new Error(kind + "_" + status + "_not_committed: " +
    JSON.stringify({ message, rows }));
}

async function completeWorkSwipe(page, label) {
  const slider = page.getByRole("slider", { name: "Swipe to " + label });
  await slider.waitFor({ state: "visible", timeout: 15000 });
  const handle = await slider.elementHandle();
  if (!handle) throw new Error("work_swipe_control_missing: " + label);
  // The previous transition can render its new state before dispatch's
  // finally block clears driverBusy. Wait for the actual enabled control
  // instead of attempting a keyboard action against a transiently disabled
  // slider and then misreporting a persistence failure.
  await page.waitForFunction(element => !element.disabled, handle, { timeout: 15000 });
  await slider.focus();
  await slider.press("End");
}

export async function exerciseWorkTripEntryPaths(page, { adminName } = {}) {
  // Business state is committed independently of GPS. A denied fix changes
  // only the event's evidence sidecar; retry must never replay the action.
  await page.getByLabel("Shift-start odometer (km)").fill("1000");
  await page.evaluate(() => window.__workflowGeoSetMode("denied"));
  await exerciseWorkIntentPersistenceFailure(page,
    () => page.getByRole("button", { name: "Start shift", exact: true }).click(),
    () => page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" }),
    "shift_start");
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  const failedShiftStartEvents = await readBrowserDriverEvents(page);
  const shiftStartEvent = failedShiftStartEvents.find(event => event.command.eventType === "shift_start");
  assert.ok(shiftStartEvent, "the shift-start action must remain recorded after GPS denial");
  assert.equal(failedShiftStartEvents.filter(event => event.command.eventType === "shift_start").length, 1,
    "a denied GPS fix must not prevent exactly one shift-start business event");
  const failedShiftEvidence = await waitForDriverGpsEvidence(page, shiftStartEvent.eventId, "failed");
  assert.equal(failedShiftEvidence.reason, "permission_denied",
    "GPS denial must fail only the evidence sidecar; persisted evidence: " +
      JSON.stringify(failedShiftEvidence));
  await page.getByRole("button", { name: "Retry GPS", exact: true }).waitFor({ state: "visible" });
  await page.evaluate(() => window.__workflowGeoSetMode("pending"));
  await page.getByRole("button", { name: "Retry GPS", exact: true }).click();
  await page.locator(".driver-message").filter({
    hasText: "GPS evidence retry running in the background",
  }).waitFor({ state: "visible" });
  await page.waitForFunction(() => window.__workflowGeoPending());
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  await page.evaluate(() => {
    window.__workflowGeoSetMode("success");
    window.__workflowGeoResolve();
  });
  const verifiedShiftEvidence = await waitForDriverGpsEvidence(page, shiftStartEvent.eventId, "verified");
  assert.equal(verifiedShiftEvidence.subjectType, "driver_event");
  const recoveredShiftStartEvents = await readBrowserDriverEvents(page);
  assert.equal(recoveredShiftStartEvents.filter(event => event.command.eventType === "shift_start").length, 1,
    "evidence retry must not duplicate the already-recorded shift-start event");
  await page.evaluate(() => window.__workflowGeoSetMode("success"));

  // Repeat the same evidence-only retry contract for a trip transition.
  await page.evaluate(() => window.__workflowGeoSetMode("denied"));
  await exerciseWorkIntentPersistenceFailure(page,
    () => completeWorkSwipe(page, "Going to pickup"),
    () => page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" }),
    "trip_create");
  await page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" });
  const beforeRecovery = await readBrowserDriverEvents(page);
  const tripCreateEvent = beforeRecovery.find(event => event.command.eventType === "trip_create");
  assert.ok(tripCreateEvent, "the trip-create action must remain recorded after GPS denial");
  assert.equal(beforeRecovery.filter(event => event.command.eventType === "trip_create").length, 1,
    "a denied GPS fix must not prevent exactly one trip-create business event");
  const failedTripEvidence = await waitForDriverGpsEvidence(page, tripCreateEvent.eventId, "failed");
  assert.equal(failedTripEvidence.reason, "permission_denied");
  await page.getByRole("button", { name: "Retry GPS", exact: true }).waitFor({ state: "visible" });
  await page.evaluate(() => window.__workflowGeoSetMode("pending"));
  await page.getByRole("button", { name: "Retry GPS", exact: true }).click();
  await page.locator(".driver-message").filter({
    hasText: "GPS evidence retry running in the background",
  }).waitFor({ state: "visible" });
  await page.waitForFunction(() => window.__workflowGeoPending());
  await page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" });
  await page.evaluate(() => {
    window.__workflowGeoSetMode("success");
    window.__workflowGeoResolve();
  });
  await waitForDriverGpsEvidence(page, tripCreateEvent.eventId, "verified");
  const recoveredEvents = await readBrowserDriverEvents(page);
  assert.equal(recoveredEvents.filter(event => event.command.eventType === "trip_create").length, 1,
    "GPS evidence retry must not duplicate the already-recorded trip event");

  await page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" });
  await exerciseWorkIntentPersistenceFailure(page,
    () => completeWorkSwipe(page, "Start trip"),
    () => page.getByRole("heading", { name: "Trip Active", exact: true }).waitFor({ state: "visible" }),
    "start_ride");
  await exerciseWorkIntentPersistenceFailure(page,
    () => completeWorkSwipe(page, "End trip"),
    () => page.getByText("Fare and trip financials required", { exact: true }).waitFor({ state: "visible" }),
    "end_ride");

  const completedPending = await readTripObligation(page, "completed_ride_financials", "pending");
  if (!completedPending?.data?.tripId || !completedPending.data.tripContext?.driverId ||
      !completedPending.data.tripContext?.vehicleId) {
    throw new Error("completed_trip_entry_missing_trip_context_or_persisted_obligation");
  }
  await page.getByLabel("Fare in rupees").fill("150");
  await page.getByText("Add Toll (optional)", { exact: true }).click();
  await page.getByLabel("Toll in rupees").fill("20");
  await page.getByLabel("Toll paid by").selectOption("driver");
  await page.getByText("Add Parking (optional)", { exact: true }).click();
  await page.getByLabel("Parking in rupees").fill("10");
  await page.getByLabel("Parking paid by").selectOption("customer");
  const completedSaved = await exerciseWorkFinancialCommitFailure(page,
    () => page.getByRole("button", { name: "Submit trip financials", exact: true }).click(),
    () => waitForTripObligation(page, "completed_ride_financials", "submitted"), "completed_ride_financials");
  if (!completedSaved || completedSaved.id !== completedPending.id ||
      completedSaved.data.farePaise !== 15000 || completedSaved.data.tollPaise !== 2000 ||
      completedSaved.data.tollPayer !== "driver" || completedSaved.data.parkingPaise !== 1000 ||
      completedSaved.data.parkingPayer !== "customer" ||
      completedSaved.createdBy?.driverId !== completedPending.data.tripContext.driverId ||
      completedSaved.createdBy?.role !== "driver" ||
      completedSaved.updatedBy?.driverId !== completedPending.data.tripContext.driverId ||
      completedSaved.updatedBy?.role !== "driver" ||
      completedSaved.createdBy?.personId !== undefined || completedSaved.updatedBy?.personId !== undefined ||
      completedSaved.data.tripContext?.driverId !== completedPending.data.tripContext.driverId ||
      completedSaved.data.tripContext?.vehicleId !== completedPending.data.tripContext.vehicleId) {
    throw new Error("completed_trip_financial_entry_readback_or_driver_attribution_mismatch: " +
      JSON.stringify({id:completedSaved?.id,data:completedSaved?.data,createdBy:completedSaved?.createdBy,updatedBy:completedSaved?.updatedBy}));
  }

  // Fare submission completes the financial task only. Work returns to
  // shift_active; the driver must manually swipe to create the next trip.
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  await exerciseWorkIntentPersistenceFailure(page,
    () => completeWorkSwipe(page, "Going to pickup"),
    () => page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" }),
    "trip_create");
  await exerciseWorkIntentPersistenceFailure(page,
    () => page.getByRole("button", { name: "Cancel trip", exact: true }).click(),
    () => page.getByText("Cancellation fee required", { exact: true }).waitFor({ state: "visible" }),
    "cancel_ride");
  const cancellationPending = await readTripObligation(page, "cancellation_fee", "pending");
  if (!cancellationPending?.data?.tripId || !cancellationPending.data.tripContext?.driverId ||
      !cancellationPending.data.tripContext?.vehicleId) {
    throw new Error("cancelled_trip_entry_missing_trip_context_or_persisted_obligation");
  }
  await page.getByLabel("Cancellation fee in rupees").fill("12.50");
  const cancellationSaved = await exerciseWorkFinancialCommitFailure(page,
    () => page.getByRole("button", { name: "Save cancellation fee", exact: true }).click(),
    () => waitForTripObligation(page, "cancellation_fee", "submitted"), "cancellation_fee");
  if (!cancellationSaved || cancellationSaved.id !== cancellationPending.id ||
      cancellationSaved.data.feePaise !== 1250 ||
      cancellationSaved.createdBy?.driverId !== cancellationPending.data.tripContext.driverId ||
      cancellationSaved.createdBy?.role !== "driver" ||
      cancellationSaved.updatedBy?.driverId !== cancellationPending.data.tripContext.driverId ||
      cancellationSaved.updatedBy?.role !== "driver" ||
      cancellationSaved.createdBy?.personId !== undefined || cancellationSaved.updatedBy?.personId !== undefined ||
      cancellationSaved.data.tripContext?.driverId !== cancellationPending.data.tripContext.driverId ||
      cancellationSaved.data.tripContext?.vehicleId !== cancellationPending.data.tripContext.vehicleId) {
    throw new Error("cancellation_fee_entry_readback_or_driver_attribution_mismatch");
  }

  // Cancellation-fee submission returns to shift_active and must not
  // create a trip. End Shift is available at this ready stage; a manual swipe
  // is required before pickup approach begins again.
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  assert.equal(await page.getByLabel("Shift-end odometer (km)").count(), 1,
    "shift end must be offered at the ready shift_active stage");

  // End Shift is a business action and must commit even when its independent
  // GPS sidecar is denied. Retry repairs evidence only; it never replays shift_end.
  await page.getByLabel("Shift-end odometer (km)").fill("1000");
  const shiftEndCountBefore = (await readBrowserDriverEvents(page))
    .filter(event => event.command.eventType === "shift_end").length;
  await page.evaluate(() => window.__workflowGeoSetMode("denied"));
  await exerciseWorkIntentPersistenceFailure(page,
    () => page.getByRole("button", { name: "End shift", exact: true }).click(),
    () => page.getByRole("button", { name: "Retry GPS", exact: true }).waitFor({ state: "visible" }),
    "shift_end");
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  const endedEvents = await readBrowserDriverEvents(page);
  const shiftEndEvent = endedEvents.find(event => event.command.eventType === "shift_end");
  assert.ok(shiftEndEvent, "End Shift must remain committed when GPS permission is denied");
  assert.equal(endedEvents.filter(event => event.command.eventType === "shift_end").length,
    shiftEndCountBefore + 1, "End Shift must commit exactly once independently of GPS");
  const deniedShiftEvidence = await waitForDriverGpsEvidence(page, shiftEndEvent.eventId, "failed");
  assert.equal(deniedShiftEvidence.reason, "permission_denied");
  await page.evaluate(() => window.__workflowGeoSetMode("pending"));
  await page.getByRole("button", { name: "Retry GPS", exact: true }).click();
  await page.locator(".driver-message").filter({
    hasText: "GPS evidence retry running in the background",
  }).waitFor({ state: "visible" });
  await page.waitForFunction(() => window.__workflowGeoPending());
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  await page.evaluate(() => {
    window.__workflowGeoSetMode("success");
    window.__workflowGeoResolve();
  });
  await waitForDriverGpsEvidence(page, shiftEndEvent.eventId, "verified");
  assert.equal((await readBrowserDriverEvents(page))
    .filter(event => event.command.eventType === "shift_end").length, shiftEndCountBefore + 1,
  "GPS evidence retry must not duplicate the committed shift_end event");

  // Start the next shift at the confirmed odometer so the remainder of the
  // Work journey can still prove that pickup approach gates End Shift.
  await page.getByLabel("Shift-start odometer (km)").fill("1000");
  await page.evaluate(() => window.__workflowGeoSetMode("success"));
  await exerciseWorkIntentPersistenceFailure(page,
    () => page.getByRole("button", { name: "Start shift", exact: true }).click(),
    () => page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" }),
    "shift_start");
  assert.equal((await readBrowserDriverEvents(page))
    .filter(event => event.command.eventType === "shift_start").length, 2,
  "the follow-on shift must start exactly once after the recovered End Shift");
  await exerciseWorkIntentPersistenceFailure(page,
    () => completeWorkSwipe(page, "Going to pickup"),
    () => page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" }),
    "trip_create");
  assert.equal(await page.getByLabel("Shift-end odometer (km)").count(), 0,
    "shift end must not be offered while pickup approach is active");

  if (adminName) {
    const eventsBeforeCorrection = (await readBrowserDriverEvents(page))
      .map(event => ({ eventId: event.eventId, revision: event.revision, command: event.command, gps: event.gps }));
    await page.getByRole("button", { name: "Business", exact: true }).click();
    assert.equal(await page.getByRole("region", { name: "Admin identity setup" }).count(), 0,
      "business management must not require an Admin person identity");
    await page.getByRole("button", { name: "Driver", exact: true }).click();
    const correctionPanel = page.getByRole("region", { name: "Trip financial corrections" });
    await correctionPanel.getByLabel("Submitted trip").selectOption(completedSaved.id);
    await correctionPanel.getByLabel("Field to correct").selectOption("farePaise");
    await correctionPanel.getByLabel("Correct value").fill("175");
    await correctionPanel.getByLabel("Reason for correction").fill("Verified against the original trip receipt");
    await correctionPanel.getByRole("button", { name: "Record correction", exact: true }).click();
    await correctionPanel.getByRole("status").filter({
      hasText: "Trip financial correction recorded.",
    }).waitFor({ state: "visible" });
    await correctionPanel.getByText(/Fare ₹175.00/).waitFor({ state: "visible" });

    const afterCorrection = await readBrowserRecords(page);
    const immutableOriginal = afterCorrection.find(row => row.id === completedSaved.id);
    const correction = afterCorrection.find(row =>
      row.id.startsWith("historical-correction:") && row.data?.targetRecordId === completedSaved.id
    );
    assert.equal(immutableOriginal?.revision, completedSaved.revision);
    assert.equal(immutableOriginal?.data?.farePaise, 15000);
    assert.equal(correction?.data?.fieldPath, "farePaise");
    assert.equal(correction?.data?.beforeValue, 15000);
    assert.equal(correction?.data?.afterValue, 17500);
    assert.equal(correction?.data?.reason, "Verified against the original trip receipt");
    assert.equal(correction?.data?.actor?.role, "business");
    assert.equal(correction?.data?.actor?.actorId, "business");
    assert.equal(correction?.createdBy, undefined);
    assert.deepEqual((await readBrowserDriverEvents(page))
      .map(event => ({ eventId: event.eventId, revision: event.revision, command: event.command, gps: event.gps })), eventsBeforeCorrection,
    "trip financial correction must not mutate committed Work/GPS events");
  }
}
