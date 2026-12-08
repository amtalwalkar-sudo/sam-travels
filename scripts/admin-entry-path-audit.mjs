import { exerciseWorkIntentPersistenceFailure, exerciseWorkFinancialCommitFailure } from "./work-persistence-failure-acceptance.mjs";
import assert from "node:assert/strict";
export async function exerciseWorkShiftEntryPath(page) {
  await page.getByLabel("Shift-start odometer (km)").fill("1000");
  await page.getByRole("button", { name: "Start shift", exact: true }).click();
  await page.getByLabel("Shift-end odometer (km)").waitFor({ state: "visible" });
  await page.getByLabel("Shift-end odometer (km)").fill("1000");
  await page.getByRole("button", { name: "End shift", exact: true }).click();
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  await page.getByText("1,050 km", { exact: true }).waitFor({ state: "visible" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  await page.getByText("1,050 km", { exact: true }).waitFor({ state: "visible" });
}
export async function exerciseComplianceRenewalEntryPath(page, monthDateOffset, complianceValidTo) {
  await page.getByRole("button", { name: "Add compliance / renewal", exact: true }).click();
  await page.getByLabel("Compliance type / name").fill("Acceptance Insurance");
  await page.getByLabel("Valid from").fill(monthDateOffset(13));
  await page.getByLabel("Valid until").fill(monthDateOffset(25));
  await page.getByLabel("Total cost (₹)").fill("13000");
  await page.getByLabel("Renewing previous record").selectOption({
    label: "Acceptance Insurance · valid to " + complianceValidTo,
  });
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Compliance record saved." }).last().waitFor({ state: "visible" });
  await page.getByText("Renewal linked to previous record", { exact: true }).waitFor({ state: "visible" });
}
export async function enrollAndLinkDriverPerson(page, driverName) {
  await page.getByLabel("Person name").fill(driverName);
  await page.getByLabel("Driver role").check();
  await page.getByRole("button", { name: "Enroll person", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).last().waitFor({ state: "visible" });
  await page.getByLabel("Link " + driverName + " to person").selectOption({ label: driverName });
  await page.getByRole("status").filter({ hasText: "Driver profile link saved." }).waitFor({ state: "visible" });
}

async function readDriverPersonLink(page, driverId) {
  return page.evaluate(async id => {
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
    return rows.find(row => row.id === "identity:driver-person-link:" + id && !row.deletedAt)?.data?.personId ?? null;
  }, driverId);
}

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
  await page.waitForFunction(async ({ eventId, status }) => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const row = await new Promise((resolve, reject) => {
      const read = db.transaction("records", "readonly").objectStore("records")
        .get("location-evidence:driver_event:" + eventId);
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return row?.data?.status === status;
  }, { eventId, status }, { timeout: 15000 });
  return (await readBrowserRecords(page)).find(row =>
    row.id === "location-evidence:driver_event:" + eventId
  );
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
  assert.equal(failedShiftStartEvents.filter(event => event.command.eventType === "shift_start").length, 1,
    "a denied GPS fix must not prevent exactly one shift-start business event");
  const failedShiftEvidence = await waitForDriverGpsEvidence(page, shiftStartEvent.eventId, "failed");
  assert.equal(failedShiftEvidence.data.reason, "permission_denied",
    "GPS denial must fail only the evidence sidecar");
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
  assert.equal(verifiedShiftEvidence.data.subjectType, "driver_event");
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
  assert.equal(beforeRecovery.filter(event => event.command.eventType === "trip_create").length, 1,
    "a denied GPS fix must not prevent exactly one trip-create business event");
  const failedTripEvidence = await waitForDriverGpsEvidence(page, tripCreateEvent.eventId, "failed");
  assert.equal(failedTripEvidence.data.reason, "permission_denied");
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
  const recoveredEvents = await readBrowserDriverEvents(page);
  assert.equal(recoveredEvents.filter(event => event.command.eventType === "trip_create").length, 1,
    "retry must commit exactly one trip event for the original pending action");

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

  // Verify End Shift has the same durable pending/failure/retry discipline:
  // a denied fix must not close the shift, a pending fix must not advance it,
  // and retry must commit exactly one shift_end event.
  await page.getByLabel("Shift-end odometer (km)").fill("1000");
  const shiftEndCountBefore = (await readBrowserDriverEvents(page))
    .filter(event => event.command.eventType === "shift_end").length;
  await page.evaluate(() => window.__workflowGeoSetMode("denied"));
  await exerciseWorkIntentPersistenceFailure(page,
    () => page.getByRole("button", { name: "End shift", exact: true }).click(),
    () => page.getByRole("button", { name: "Retry GPS", exact: true }).waitFor({ state: "visible" }),
    "shift_end");
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  assert.equal((await readBrowserDriverEvents(page))
    .filter(event => event.command.eventType === "shift_end").length, shiftEndCountBefore,
  "failed End Shift GPS must not commit a shift_end event");
  await page.evaluate(() => window.__workflowGeoSetMode("pending"));
  await page.getByRole("button", { name: "Retry GPS", exact: true }).click();
  await page.getByText("GPS check running in the background", { exact: true }).waitFor({ state: "visible" });
  await page.waitForFunction(() => window.__workflowGeoPending());
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  await page.evaluate(() => {
    window.__workflowGeoSetMode("success");
    window.__workflowGeoResolve();
  });
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  assert.equal((await readBrowserDriverEvents(page))
    .filter(event => event.command.eventType === "shift_end").length, shiftEndCountBefore + 1,
  "End Shift retry must commit exactly one shift_end event");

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

export async function assertFinanceAdminActorProvenance(page) {
  const audit = await page.evaluate(async () => {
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
    const loan = rows.find(row => row.id?.startsWith("feature:finance:loan:") &&
      row.data?.details?.loanName === "Admin Browser Loan");
    if (!loan) return null;
    const suffix = loan.id.slice("feature:finance:loan:".length);
    const ledger = rows.find(row => row.id === "feature:finance:payments:" + suffix)?.data;
    const prepayments = rows.find(row => row.id === "feature:finance:prepayments:" + suffix)?.data;
    return { entries: ledger?.entries ?? [], revisions: prepayments?.revisions ?? [] };
  });
  const entries = audit?.entries ?? [];
  const kinds = new Set(entries.map(entry => entry.kind));
  const eventsValid = entries.length > 0 &&
    ["payment", "reversal", "settlement"].every(kind => kinds.has(kind)) &&
    entries.every(entry => entry.createdBy === undefined);
  const prepaymentsValid = (audit?.revisions?.length ?? 0) > 0 &&
    audit.revisions.every(revision => revision.createdBy === undefined);
  if (!eventsValid || !prepaymentsValid) {
    throw new Error("finance_business_unassigned_provenance_missing_or_invalid: " +
      JSON.stringify({ entries: entries.map(entry => ({kind:entry.kind,createdBy:entry.createdBy})),
        revisions: audit?.revisions?.map(revision => revision.createdBy) }));
  }
  console.log("Browser/Dexie readback verified Finance payments, reversal, prepayment and settlement are unassigned to a person.");
}
