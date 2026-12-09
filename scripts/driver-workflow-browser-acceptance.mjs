import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { assertVisibleControlsAccessible, exerciseVisibleDisclosureControls } from "./assert-visible-controls.mjs";
import { exerciseWorkTripEntryPaths } from "./admin-entry-path-audit.mjs";
import { exerciseDeferredBoundaryAfterFare } from "./driver-workflow-boundary-acceptance.mjs";
import { installWorkflowBrowserHooks } from "./driver-workflow-browser-hooks.mjs";
import { saveSingleAdminIdentity, createSingleOperatorProfile } from "./single-operator-browser-setup.mjs";
import { exerciseAutomaticWorkDriverSetupFailure } from "./admin-identity-failure-acceptance.mjs";

const baseUrl = "http://127.0.0.1:4175";
const server = spawn("npm", ["run", "dev", "--", "--host", "127.0.0.1", "--port", "4175"], {
  stdio: "ignore",
});
let browser;

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("driver_workflow_browser_server_did_not_start");
}

async function assertSelectedNavigation(page, label) {
  const navigation = page.getByRole("navigation", { name: "Primary navigation" });
  const selected = await navigation.locator("button[aria-current='page']").allTextContents();
  const active = await navigation.locator("button.active").allTextContents();
  assert.deepEqual(selected.map(value => value.trim()), [label], "exactly one primary destination must expose aria-current=page");
  assert.deepEqual(active.map(value => value.trim()), [label], "the selected destination must have the visible active marker");
}

async function exerciseSelectedNavigation(page) {
  const navigation = page.getByRole("navigation", { name: "Primary navigation" });
  for (const label of ["Drive", "Timeline", "Performance", "Business"]) {
    await navigation.getByRole("button", { name: label, exact: true }).click();
    await assertSelectedNavigation(page, label);
  }
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  assert.equal(await settings.getAttribute("aria-expanded"), "true", "Settings must expose its selected/open state");
  await page.locator("#application-settings").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Close settings", exact: true }).click();
  assert.equal(await settings.getAttribute("aria-expanded"), "false", "closing Settings must clear its selected/open state");
}

async function readBrowserRecords(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const transaction = db.transaction("records", "readonly");
      const read = transaction.objectStore("records").getAll();
      let result;
      read.onsuccess = () => { result = read.result; };
      read.onerror = () => reject(read.error);
      transaction.oncomplete = () => resolve(result ?? []);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("browser_records_read_aborted"));
    });
    db.close();
    return rows;
  });
}

try {
  await waitForServer();
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.on("pageerror", error => console.error("BROWSER PAGE ERROR", error.stack ?? error.message));
  await installWorkflowBrowserHooks(page);
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByText("Local workspace ready", { exact: true }).waitFor({ timeout: 30000 });
  await exerciseSelectedNavigation(page);
  await page.getByRole("button", { name: "Business", exact: true }).click();
  await page.getByRole("heading", { name: "Business", exact: true }).waitFor();
  await saveSingleAdminIdentity(page, "Workflow Browser Admin");

  await page.getByRole("button", { name: "Business setup", exact: true }).click();
  await page.getByLabel("Business start date").fill("2024-01-01");
  await page.getByRole("button", { name: /Set business start date|Save changes/, exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Business start date saved." }).waitFor({ state: "visible" });

  const { vehicleId, registration, driverId, driverName } = await createSingleOperatorProfile(page, {
    registration: "MH99WK0001", driverName: "Workflow Browser Driver",
    licenceNumber: "WORKFLOW-ACCEPTANCE-1",
  });
  const configuredPair = await readBrowserRecords(page);
  const selectedWorkDriver = configuredPair.find(row => row.id === "work:selected-driver");
  assert.equal(selectedWorkDriver?.data?.driverId, driverId,
    "the single Work Driver selection must be created automatically");
  const assignmentHistory = configuredPair.find(row =>
    row.id.startsWith("feature:driver-records:assignment:") && row.id.endsWith(driverId)
  );
  assert.ok(assignmentHistory, "the automatic Driver assignment history must be persisted");
  const currentAssignments = assignmentHistory.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  assert.equal(currentAssignments.length, 1, "the configured Driver must have one current assignment");
  assert.equal(currentAssignments[0].vehicleId, vehicleId, "the Driver must be paired with the sole active Vehicle");
  await exerciseAutomaticWorkDriverSetupFailure(page, driverId, vehicleId);

  const configuredDriver = configuredPair.find(row =>
    row.id.startsWith("feature:driver-records:driver:") && row.data?.name === driverName
  );
  assert.ok(configuredDriver, "The historical trip must use the saved Driver identity");
  const backfillReference = "workflow-missing-trip-" + Date.now();
  const backfillPanel = page.getByRole("region", { name: "Historical trip backfill" });
  await backfillPanel.getByRole("button", { name: "Add missing historical trip", exact: true }).click();
  await backfillPanel.locator("select").first().selectOption(configuredDriver.data.driverId);
  await backfillPanel.getByLabel("Vehicle").selectOption(vehicleId);
  await backfillPanel.getByLabel("Trip started (India time)").fill("2026-11-10T08:00");
  await backfillPanel.getByLabel("Trip ended (India time)").fill("2026-11-10T08:30");
  await backfillPanel.getByLabel("Fare (₹)").fill("250");
  await backfillPanel.getByLabel("Toll (₹, optional)").fill("10");
  await backfillPanel.getByLabel("Toll paid by").selectOption("driver");
  await backfillPanel.getByLabel("Parking (₹, optional)").fill("5");
  await backfillPanel.getByLabel("Parking paid by").selectOption("customer");
  await backfillPanel.getByLabel("Backfill reference (optional)").fill(backfillReference);
  await backfillPanel.getByLabel("Reason / source of historical information").fill("Reconciled from the paper trip sheet");
  await backfillPanel.getByRole("button", { name: "Save historical trip", exact: true }).click();
  await backfillPanel.getByRole("status").filter({ hasText: "Historical trip recorded as an Admin-declared entry" }).waitFor({ state: "visible" });
  const afterBackfill = await readBrowserRecords(page);
  const backfillRecord = afterBackfill.find(row => row.id === "historical-trip-backfill:" + backfillReference);
  assert.ok(backfillRecord, "Missing trip must be persisted through the Business PWA entry path");
  assert.equal(backfillRecord.data.farePaise, 25000);
  assert.equal(backfillRecord.data.tollPaise, 1000);
  assert.equal(backfillRecord.data.tollPayer, "driver");
  assert.equal(backfillRecord.data.parkingPaise, 500);
  assert.equal(backfillRecord.data.parkingPayer, "customer");
  for (const key of ["eventId", "startEventId", "endEventId", "gps", "startGps", "endGps", "odometerKm", "tripContext"]) {
    assert.equal(backfillRecord.data[key], undefined, "Admin backfill must not fabricate Work/GPS/odometer evidence: " + key);
  }



  await page.getByRole("button", { name: "Drive", exact: true }).click();
  await page.locator(".driver-card").waitFor({ state: "visible", timeout: 15000 });
  await assertVisibleControlsAccessible(page, "Work screen");
  const tripHistory = page.getByRole("region", { name: "Trip history" });
  const insertedTrip = tripHistory.locator(".trip-history-item").filter({ hasText: backfillReference });
  await insertedTrip.getByText("TOLL · DRIVER", { exact: true }).waitFor({ state: "visible" });
  await insertedTrip.getByText("PARKING · CUSTOMER", { exact: true }).waitFor({ state: "visible" });
  await exerciseWorkTripEntryPaths(page, { adminName: "Workflow Browser Admin" });
  await page.getByRole("button", { name: "Drive", exact: true }).click();
  await page.locator(".driver-card").waitFor({ state: "visible" });

  await page.addStyleTag({ content: ":root { --app-safe-area-inset-bottom: 24px !important; }" });
  const workLayout = await page.evaluate(async () => {
    const scroller = document.querySelector(".screen-scroll");
    const action = document.querySelector(".work-driver-card .swipe-action-bar");
    const navigation = document.querySelector(".bottom-navigation");
    const history = document.querySelector(".trip-history");
    if (!(scroller instanceof HTMLElement) || !(action instanceof HTMLElement) ||
        !(navigation instanceof HTMLElement) || !(history instanceof HTMLElement)) {
      throw new Error("work_safe_area_acceptance_elements_missing");
    }
    scroller.scrollTop = scroller.scrollHeight;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = (element) => {
      const value = element.getBoundingClientRect();
      return { top: value.top, bottom: value.bottom, height: value.height };
    };
    return {
      action: rect(action), navigation: rect(navigation), history: rect(history),
      viewportHeight: window.innerHeight, scrollTop: scroller.scrollTop,
      scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight,
    };
  });
  assert.ok(workLayout.action.bottom <= workLayout.navigation.top + 1,
    "the fixed Work swipe bar must sit above bottom navigation with the configured safe-area inset");
  assert.ok(workLayout.navigation.bottom <= workLayout.viewportHeight + 1,
    "bottom navigation must remain within the viewport including the safe-area inset");
  assert.ok(workLayout.history.bottom <= workLayout.action.top + 1,
    "scrolling to the end of Work history must not leave content obscured behind the fixed swipe bar");
  assert.ok(workLayout.scrollTop > 0 && workLayout.scrollHeight > workLayout.clientHeight,
    "Work content must remain independently scrollable beneath the fixed controls");

  const persistedState = await page.evaluate(async () => {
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
    return row?.value ?? null;
  });
  assert.equal(persistedState?.state, "going_to_pickup", "the final explicit Going to pickup swipe must create the next trip after financial submission returned Work to shift_active");
  assert.equal(persistedState?.revision, 9, "the two shifts, six trip transitions and final trip creation must commit exactly nine transitions");
  const committedEvents = await page.evaluate(async () => {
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
  committedEvents.sort((left, right) => left.revision - right.revision);
  assert.equal(committedEvents.length, 9, "the rendered journey must commit all nine Work events");
  assert.deepEqual(committedEvents.map(event => event.command.eventType),
    ["shift_start", "trip_create", "start_ride", "end_ride", "trip_create", "cancel_ride", "shift_end", "shift_start", "trip_create"]);
  const evidenceRows = await readBrowserRecords(page);
  const evidenceByEventId = new Map(committedEvents.map(event => {
    const row = evidenceRows.find(item => item.id === "location-evidence:driver_event:" + event.eventId);
    assert.ok(row, "every committed Work event must have an independent GPS evidence sidecar: " + event.command.eventType);
    assert.equal(row.data.status, "verified", "every simulated successful GPS capture must be verified");
    return [event.eventId, row.data.gps];
  }));
  const evidenceFixes = committedEvents.map(event => evidenceByEventId.get(event.eventId));
  assert.equal(new Set(evidenceFixes.map(fix => fix.fixAt)).size, 9,
    "each independent GPS evidence sidecar must retain its own fix timestamp");
  assert.equal(new Set(evidenceFixes.map(fix => fix.latitude)).size, 9,
    "each independent GPS evidence sidecar must retain its own independently acquired coordinates");
  assert.equal(await page.evaluate(() => Number(localStorage.getItem("__workflow_geo_calls") || "0")), 12,
    "each committed event plus the three deliberate failed-and-retried GPS attempts (initial shift start, trip creation and shift end) must acquire its own fix request");
  await page.waitForFunction(async eventIds => {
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
    return eventIds.every(id => rows.some(row => row.id === "timeline-enrichment:" + id));
  }, committedEvents.map(event => event.eventId), { timeout: 15000 });
  const enrichmentRows = await readBrowserRecords(page);
  for (const source of committedEvents) {
    const row = enrichmentRows.find(item => item.id === "timeline-enrichment:" + source.eventId);
    assert.ok(row, "every committed Work location source must enter Timeline enrichment: " + source.command.eventType);
    assert.deepEqual(
      [row.data.eventId, row.data.latitude, row.data.longitude, row.data.fixAt, row.data.createdAt],
      [source.eventId, evidenceByEventId.get(source.eventId).latitude, evidenceByEventId.get(source.eventId).longitude,
        evidenceByEventId.get(source.eventId).fixAt, source.committedAt],
      "Timeline enrichment must retain the exact source event and GPS evidence: " + source.command.eventType,
    );
  }

  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  const timeline = page.getByRole("region", { name: "Timeline history" });
  await timeline.waitFor({ state: "visible" });
  await assertVisibleControlsAccessible(page, "Timeline screen");
  await page.getByText("Shift started", { exact: true }).first().waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await page.getByRole("region", { name: "Week activity summary" }).waitFor({ state: "visible" });
  assert.equal(await page.locator(".timeline-week-day").count(), 7,
    "Timeline week navigation must render seven selectable calendar days");
  const dayWithActivity = page.locator(".timeline-week-day").filter({ hasText: /[1-9] events/ }).first();
  await dayWithActivity.click();
  await page.getByRole("button", { name: /Ride completed/ }).first().click();
  await page.getByRole("dialog").waitFor({ state: "visible" });
  await assertVisibleControlsAccessible(page, "Timeline event details");
  await exerciseVisibleDisclosureControls(page, "Timeline event details");
  await page.getByText("GPS evidence is attached to this event", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Close event details", exact: true }).click();
  await page.getByRole("button", { name: "Previous day", exact: true }).click();
  await page.getByRole("button", { name: "Next day", exact: true }).click();
  await page.getByRole("button", { name: "Previous day", exact: true }).click();
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByText("Shift started", { exact: true }).first().waitFor({ state: "visible" });

  await page.getByRole("button", { name: "Drive", exact: true }).click();
  await exerciseDeferredBoundaryAfterFare(page);

  // A pending Cancellation Fee is a separate End Shift blocker. Resolve it
  // explicitly before continuing to the completed-ride Fare acceptance below.
  await page.locator('input[type="range"][aria-label="Swipe to Going to pickup"]').press("End");
  await page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Cancel trip", exact: true }).click();
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  await page.getByText("Cancellation fee required", { exact: true }).waitFor({ state: "visible" });
  const endShiftWhileFeePending = page.getByRole("button", { name: "End shift", exact: true });
  await endShiftWhileFeePending.waitFor({ state: "visible" });
  assert.equal(await endShiftWhileFeePending.isDisabled(), true,
    "a pending Cancellation Fee must keep the rendered End Shift action disabled");
  await page.getByLabel("Cancellation fee (₹)").fill("0");
  await page.getByRole("button", { name: "Save cancellation fee", exact: true }).click();
  await page.getByText("Cancellation fee required", { exact: true }).waitFor({ state: "detached" });
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "End shift");
    const swipe = document.querySelector('input[type="range"][aria-label="Swipe to Going to pickup"]');
    return button instanceof HTMLButtonElement && !button.disabled &&
      swipe instanceof HTMLInputElement && !swipe.disabled;
  }, null, { timeout: 15000 });

  await page.locator('input[type="range"][aria-label="Swipe to Going to pickup"]').press("End");
  await page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" });
  const startTripSwipe = page.locator('input[type="range"][aria-label="Swipe to Start trip"]');
  await startTripSwipe.waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const control = document.querySelector('input[type="range"][aria-label="Swipe to Start trip"]');
    return control instanceof HTMLInputElement && !control.disabled;
  }, null, { timeout: 15000 });
  await startTripSwipe.press("End");
  await page.getByRole("heading", { name: "Trip Active", exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const endTripSwipe = page.locator('input[type="range"][aria-label="Swipe to End trip"]');
  await endTripSwipe.waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const control = document.querySelector('input[type="range"][aria-label="Swipe to End trip"]');
    return control instanceof HTMLInputElement && !control.disabled;
  }, null, { timeout: 15000 });
  await endTripSwipe.press("End");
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
        latestEvents: events.slice(-6).map(item => ({
          eventType: item.command?.eventType, revision: item.revision, committedAt: item.committedAt,
        })),
        financialObligations: records.filter(item => item.id?.startsWith("work:trip-financial-obligation:"))
          .map(item => ({ id: item.id, kind: item.data?.kind, status: item.data?.status, endRideEventId: item.data?.endRideEventId })),
      };
    });
    throw new Error("Completed-ride financial obligation was not rendered after end_ride: " +
      JSON.stringify(diagnostic) + "; original=" + (cause instanceof Error ? cause.message : String(cause)));
  }
  const endShiftWhileFarePending = page.getByRole("button", { name: "End shift", exact: true });
  await endShiftWhileFarePending.waitFor({ state: "visible" });
  assert.equal(await endShiftWhileFarePending.isDisabled(), false,
    "a pending completed-ride Fare alone must not disable rendered End Shift");
  await page.getByLabel("Shift-end odometer (km)").fill("1010");
  await endShiftWhileFarePending.click();
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  await page.getByText("Fare and trip financials required", { exact: true }).waitFor({ state: "visible" });
  const stateBeforeLateFare = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const read = db.transaction("driverState", "readonly").objectStore("driverState").get("driver-state");
      read.onsuccess = () => resolve(read.result?.value ?? null);
      read.onerror = () => reject(read.error);
    });
    const events = await new Promise((resolve, reject) => {
      const read = db.transaction("driverEvents", "readonly").objectStore("driverEvents").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return { state, eventIds: events.map(item => item.eventId) };
  });
  assert.equal(stateBeforeLateFare.state.state, "idle", "End Shift must leave Work Offline while Fare remains pending");
  const shiftEndEvent = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const events = await new Promise((resolve, reject) => {
      const read = db.transaction("driverEvents", "readonly").objectStore("driverEvents").getAll();
      read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error);
    });
    db.close();
    return events.find(item => item.command.eventType === "shift_end" && item.command.odometer?.readingKm === 1010) ?? null;
  });
  assert.ok(shiftEndEvent, "End Shift must commit its business event independently of GPS");
  assert.equal(shiftEndEvent.command.odometer.readingKm, 1010, "End Shift must persist the submitted authoritative odometer");

  // Submitting the late Fare must resolve only its financial obligation. It
  // must not reopen the ended shift or append another Work event.
  await page.getByLabel("Fare in rupees").fill("0");
  await page.getByRole("button", { name: "Submit trip financials", exact: true }).click();
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  const stateAfterLateFare = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const state = await new Promise((resolve, reject) => {
      const read = db.transaction("driverState", "readonly").objectStore("driverState").get("driver-state");
      read.onsuccess = () => resolve(read.result?.value ?? null);
      read.onerror = () => reject(read.error);
    });
    const events = await new Promise((resolve, reject) => {
      const read = db.transaction("driverEvents", "readonly").objectStore("driverEvents").getAll();
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(read.error);
    });
    db.close();
    return { state, eventIds: events.map(item => item.eventId) };
  });
  assert.deepEqual(stateAfterLateFare.state, stateBeforeLateFare.state,
    "late Fare submission must leave the ended Work projection unchanged");
  assert.deepEqual(stateAfterLateFare.eventIds, stateBeforeLateFare.eventIds,
    "late Fare submission must not synthesize a shift or trip event");
  await page.waitForFunction(async expected => {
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
    const evidence = rows.find(item => item.id === "location-evidence:driver_event:" + expected.eventId);
    const row = rows.find(item => item.id === "timeline-enrichment:" + expected.eventId);
    return evidence?.data?.status === "verified" && row?.data?.fixAt === evidence.data.gps?.fixAt && row?.data?.createdAt === expected.createdAt;
  }, { eventId: shiftEndEvent.eventId, createdAt: shiftEndEvent.committedAt }, { timeout: 15000 });
  const shiftEndEvidence = (await readBrowserRecords(page)).find(row =>
    row.id === "location-evidence:driver_event:" + shiftEndEvent.eventId)?.data;
  const shiftEndGps = shiftEndEvidence?.gps;
  assert.equal(shiftEndEvidence.status, "verified", "End Shift must persist verified GPS in its independent sidecar");
  assert.ok(shiftEndGps?.fixAt, "End Shift GPS sidecar must retain its own fix timestamp");
  const shiftEndEnrichment = (await readBrowserRecords(page)).find(
    row => row.id === "timeline-enrichment:" + shiftEndEvent.eventId,
  );
  assert.deepEqual(
    [shiftEndEnrichment?.data?.fixAt, shiftEndEnrichment?.data?.createdAt],
    [shiftEndGps.fixAt, shiftEndEvent.committedAt],
    "End Shift GPS sidecar must reach Timeline enrichment without changing its event timestamp",
  );

  console.log("Rendered Timeline acceptance passed: day/week navigation, seven-day selection, persisted Work event readback, event details, GPS evidence and refresh verified.");
  console.log("Rendered End Shift acceptance passed: trip financial completion, shift-end odometer, event-scoped GPS and persisted return to idle verified.");
  console.log("Rendered Work acceptance passed: Fare/cancellation, manual swipes, immutable events, GPS sidecars and retries verified.");
} finally {
  await browser?.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill("SIGTERM"); }
}
