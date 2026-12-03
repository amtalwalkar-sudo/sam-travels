import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { assertVisibleControlsAccessible, exerciseVisibleDisclosureControls } from "./assert-visible-controls.mjs";
import { exerciseWorkTripEntryPaths } from "./admin-entry-path-audit.mjs";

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
  await page.addInitScript(() => {
    const NativeDate = Date;
    let controlledNow = NativeDate.now();
    class WorkflowDate extends NativeDate {
      constructor(...args) {
        if (args.length === 0) super(controlledNow);
        else super(...args);
      }
      static now() { return controlledNow; }
    }
    window.Date = WorkflowDate;
    window.__workflowSetNow = value => {
      const next = typeof value === "number" ? value : NativeDate.parse(value);
      if (!Number.isFinite(next)) throw new Error("invalid_workflow_test_clock");
      controlledNow = next;
    };

    let pendingGeoSuccess;
    window.__workflowGeoSetMode = mode => { window.__workflowGeoMode = mode; };
    window.__workflowGeoPending = () => typeof pendingGeoSuccess === "function";
    window.__workflowGeoResolve = () => {
      if (!pendingGeoSuccess) throw new Error("no_pending_workflow_geo_fix");
      const resolve = pendingGeoSuccess;
      pendingGeoSuccess = undefined;
      resolve();
    };
    window.__workflowGeoMode = "success";
    const nextPosition = calls => ({
      coords: { latitude: 19.076 + calls * 0.0001, longitude: 72.8777, accuracy: 8 },
      timestamp: Date.now() + calls,
    });
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(success) {
          const calls = Number(localStorage.getItem("__workflow_geo_calls") || "0") + 1;
          localStorage.setItem("__workflow_geo_calls", String(calls));
          success(nextPosition(calls));
        },
        watchPosition(success, failure) {
          const calls = Number(localStorage.getItem("__workflow_geo_calls") || "0") + 1;
          localStorage.setItem("__workflow_geo_calls", String(calls));
          const mode = window.__workflowGeoMode;
          if (mode === "pending") {
            pendingGeoSuccess = () => success(nextPosition(calls));
          } else if (mode === "denied") {
            failure?.({ code: 1 });
          } else {
            success(nextPosition(calls));
          }
          return calls;
        },
        clearWatch() {},
      },
    });
  });
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByText("Local workspace ready", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("heading", { name: "Admin", exact: true }).waitFor();
  await page.getByLabel("Person name").fill("Workflow Browser Admin");
  await page.getByLabel("Admin role").check();
  await page.getByRole("button", { name: "Enroll person", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor({ state: "visible" });
  await page.locator("label").filter({ hasText: "Select person" }).locator("select").selectOption({ label: "Workflow Browser Admin" });
  await page.getByLabel("Active role").selectOption("admin");
  await page.getByRole("button", { name: "Activate role", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Role activated." }).waitFor({ state: "visible" });

  await page.getByRole("button", { name: "Business setup", exact: true }).click();
  await page.getByLabel("Business start date").fill("2024-01-01");
  await page.getByRole("button", { name: /Set business start date|Save changes/, exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Business start date saved." }).waitFor({ state: "visible" });

  await page.getByRole("button", { name: "Vehicle", exact: true }).click();
  const vehicleRows = await readBrowserRecords(page);
  const vehicles = vehicleRows.filter(row =>
    row.id.startsWith("feature:vehicle:") && row.data?.lifecycleState === "active"
  );
  assert.equal(vehicles.length, 1, "Work acceptance must use the single imported active vehicle");
  const vehicle = vehicles[0];
  const vehicleId = vehicle.id;
  const registration = vehicle.data.registrationNumber;
  assert.equal(typeof registration, "string");
  assert.ok(registration.length > 0);
  await page.getByText(registration, { exact: true }).waitFor({ state: "visible" });

  await page.getByRole("button", { name: "Driver", exact: true }).click();
  const driverRows = await readBrowserRecords(page);
  const drivers = driverRows.filter(row =>
    row.id.startsWith("feature:driver-records:driver:") && row.data?.lifecycleState === "active"
  );
  assert.equal(drivers.length, 1, "Work acceptance must use the single imported active driver");
  const driver = drivers[0];
  const driverName = driver.data.name;
  const driverCard = page.locator(".admin-capability-record").filter({ hasText: driverName });
  await driverCard.waitFor({ state: "visible" });
  const configure = driverCard.getByRole("button", { name: "Configure for Work", exact: true });
  if (await configure.count()) await configure.click();
  else await driverCard.getByRole("button", { name: "Verify operating configuration", exact: true }).click();
  await page.getByRole("status").filter({
    hasText: driverName + " is configured with " + registration + " for Work.",
  }).waitFor({ state: "visible" });
  const configuredPair = await readBrowserRecords(page);
  const selectedWorkDriver = configuredPair.find(row => row.id === "work:selected-driver");
  assert.equal(selectedWorkDriver?.data?.driverId, driver.data.driverId,
    "Admin must persist the canonical Work Driver selection");
  const assignmentHistory = configuredPair.find(row =>
    row.id.startsWith("feature:driver-records:assignment:") && row.id.endsWith(driver.data.driverId)
  );
  assert.ok(assignmentHistory, "Admin must persist the Driver assignment history");
  const currentAssignments = assignmentHistory.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  assert.equal(currentAssignments.length, 1, "the configured Driver must have one current assignment");
  assert.equal(currentAssignments[0].vehicleId, vehicleId, "the configured Driver must be paired with the sole active Vehicle");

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
  assert.ok(backfillRecord, "Missing trip must be persisted through the Admin PWA entry path");
  assert.equal(backfillRecord.data.farePaise, 25000);
  assert.equal(backfillRecord.data.tollPaise, 1000);
  assert.equal(backfillRecord.data.tollPayer, "driver");
  assert.equal(backfillRecord.data.parkingPaise, 500);
  assert.equal(backfillRecord.data.parkingPayer, "customer");
  for (const key of ["eventId", "startEventId", "endEventId", "gps", "startGps", "endGps", "odometerKm", "tripContext"]) {
    assert.equal(backfillRecord.data[key], undefined, "Admin backfill must not fabricate Work/GPS/odometer evidence: " + key);
  }

  await page.getByLabel("Person name").fill(driverName);
  await page.getByLabel("Driver role").check();
  await page.getByRole("button", { name: "Enroll person", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor({ state: "visible" });
  await page.getByLabel("Link " + driverName + " to person").selectOption({ label: driverName });
  await page.getByRole("status").filter({ hasText: "Driver profile link saved." }).waitFor({ state: "visible" });
  await page.locator("label").filter({ hasText: "Select person" }).locator("select").selectOption({ label: driverName });
  await page.getByLabel("Active role").selectOption("driver");
  await page.getByRole("button", { name: "Activate role", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Role activated." }).waitFor({ state: "visible" });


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
  assert.equal(persistedState?.revision, 7, "six event types plus the second trip creation must commit exactly seven transitions");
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
  assert.equal(committedEvents.length, 7, "the rendered journey must commit all seven Work events");
  assert.deepEqual(committedEvents.map(event => event.command.eventType),
    ["shift_start", "trip_create", "start_ride", "end_ride", "trip_create", "cancel_ride", "trip_create"]);
  assert.equal(new Set(committedEvents.map(event => event.gps.fixAt)).size, 7,
    "each persisted Work event must retain its own GPS fix timestamp");
  assert.equal(new Set(committedEvents.map(event => event.gps.latitude)).size, 7,
    "each persisted Work event must retain its own independently acquired coordinates");
  assert.equal(await page.evaluate(() => Number(localStorage.getItem("__workflow_geo_calls") || "0")), 8,
    "each committed event plus the deliberate failed-and-retried GPS attempt must acquire its own fix request");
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
      [source.eventId, source.gps.latitude, source.gps.longitude, source.gps.fixAt, source.committedAt],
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
  await page.getByRole("button", { name: "Confirm odometer and rotate shift", exact: true }).click();
  await page.waitForFunction(async () => {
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
    return rows.some(event => event.command.eventType === "shift_rotate");
  }, { timeout: 15000 });
  const rotationEvents = await page.evaluate(async () => {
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
  assert.equal(rotationEvents.length, 1, "the deferred 04:00 boundary must rotate exactly once");
  assert.equal(rotationEvents[0].command.rotation.boundaryAt, boundary.boundaryAt);
  assert.equal(rotationEvents[0].command.odometer.readingKm, 1000);
  assert.equal(rotationEvents[0].command.odometer.businessKm, 0);
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });

  await page.locator('input[type="range"][aria-label="Swipe to Going to pickup"]').press("End");
  await page.getByRole("heading", { name: "Going To Pickup", exact: true }).waitFor({ state: "visible" });
  await page.locator('input[type="range"][aria-label="Swipe to Start trip"]').press("End");
  await page.getByRole("heading", { name: "Trip Active", exact: true }).waitFor({ state: "visible" });
  await page.locator('input[type="range"][aria-label="Swipe to End trip"]').press("End");
  await page.getByText("Fare and trip financials required", { exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Fare in rupees").fill("0");
  await page.getByRole("button", { name: "Submit trip financials", exact: true }).click();
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Shift-end odometer (km)").fill("1010");
  await page.getByRole("button", { name: "End shift", exact: true }).click();
  await page.getByRole("button", { name: "Start shift", exact: true }).waitFor({ state: "visible" });
  const shiftEndEvent = await page.evaluate(async () => {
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
    return rows.find(event => event.command.eventType === "shift_end") ?? null;
  });
  assert.ok(shiftEndEvent?.gps?.fixAt, "End Shift must commit its own event-scoped GPS evidence");
  assert.equal(shiftEndEvent.command.odometer.readingKm, 1010, "End Shift must persist the submitted authoritative odometer");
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
    const row = rows.find(item => item.id === "timeline-enrichment:" + expected.eventId);
    return row?.data?.fixAt === expected.fixAt && row?.data?.createdAt === expected.createdAt;
  }, {
    eventId: shiftEndEvent.eventId,
    fixAt: shiftEndEvent.gps.fixAt,
    createdAt: shiftEndEvent.committedAt,
  }, { timeout: 15000 });
  const shiftEndEnrichment = (await readBrowserRecords(page)).find(
    row => row.id === "timeline-enrichment:" + shiftEndEvent.eventId,
  );
  assert.deepEqual(
    [shiftEndEnrichment?.data?.fixAt, shiftEndEnrichment?.data?.createdAt],
    [shiftEndEvent.gps.fixAt, shiftEndEvent.committedAt],
    "End Shift GPS evidence must reach Timeline enrichment without changing its event timestamp",
  );

  console.log("Rendered Timeline acceptance passed: day/week navigation, seven-day selection, persisted Work event readback, event details, GPS evidence and refresh verified.");
  console.log("Rendered End Shift acceptance passed: trip financial completion, shift-end odometer, event-scoped GPS and persisted return to idle verified.");
  console.log("Rendered Work acceptance passed: Fare and cancellation submissions return to shift_active, manual swipes alone create subsequent trips, Admin fare correction, immutable Work/GPS events, actor provenance and seven committed event fixes plus one failed/retried GPS acquisition verified.");
} finally {
  await browser?.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill("SIGTERM"); }
}
