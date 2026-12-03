import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { assertVisibleControlsAccessible, exerciseVisibleDisclosureControls } from "./assert-visible-controls.mjs";
import { exerciseWorkTripEntryPaths } from "./admin-entry-path-audit.mjs";
import { exerciseDeferredBoundaryAfterFare } from "./driver-workflow-boundary-acceptance.mjs";
import { installWorkflowBrowserHooks } from "./driver-workflow-browser-hooks.mjs";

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
  for (const label of ["Drive", "Timeline", "Performance", "Admin"]) {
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
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("heading", { name: "Admin", exact: true }).waitFor();
  await page.getByLabel("Person name").fill("Workflow Browser Admin");
  await page.getByLabel("Admin role").check();
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail && this.name === "records" &&
          typeof value?.id === "string" && value.id.startsWith("identity:person:")) {
        shouldFail = false;
        this.transaction.abort();
        throw new Error("injected_identity_enrollment_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    window.__restoreIdentityEnrollmentPut = () => { IDBObjectStore.prototype.put = originalPut; };
  });
  const enrollPerson = page.getByRole("button", { name: "Enroll person", exact: true });
  await enrollPerson.click();
  await page.getByRole("status").filter({ hasText: "injected_identity_enrollment_failure" }).waitFor({ state: "visible" });
  if (await enrollPerson.isDisabled() ||
      await page.getByLabel("Person name").inputValue() !== "Workflow Browser Admin") {
    throw new Error("failed_identity_enrollment_lost_draft_or_was_not_retryable");
  }
  const failedEnrollmentRows = (await readBrowserRecords(page))
    .filter(row => row.id.startsWith("identity:person:") && row.data?.displayName === "Workflow Browser Admin");
  if (failedEnrollmentRows.length !== 0) throw new Error("failed_identity_enrollment_left_partial_person");
  await page.evaluate(() => window.__restoreIdentityEnrollmentPut?.());
  await enrollPerson.click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor({ state: "visible" });
  const workflowAdminIdentity = (await readBrowserRecords(page))
    .find(row => row.id.startsWith("identity:person:") && row.data?.displayName === "Workflow Browser Admin");
  if (!workflowAdminIdentity) throw new Error("identity_enrollment_retry_did_not_persist_person");
  await page.locator("label").filter({ hasText: "Select person" }).locator("select").selectOption({ label: "Workflow Browser Admin" });
  await page.getByLabel("Active role").selectOption("admin");
  await page.evaluate(personId => {
    const originalGet = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function(key, ...args) {
      if (this.name === "records" && key === "identity:person:" + personId) {
        throw new Error("injected_identity_activation_read_failure");
      }
      return originalGet.call(this, key, ...args);
    };
    window.__restoreIdentityActivationGet = () => { IDBObjectStore.prototype.get = originalGet; };
  }, workflowAdminIdentity.data.personId);
  const activateAdmin = page.getByRole("button", { name: "Activate role", exact: true });
  await activateAdmin.click();
  await page.getByRole("status").filter({ hasText: "injected_identity_activation_read_failure" }).waitFor({ state: "visible" });
  if (await activateAdmin.isDisabled()) throw new Error("failed_identity_role_activation_not_retryable");
  await page.evaluate(() => window.__restoreIdentityActivationGet?.());
  await activateAdmin.click();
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
  // Remove only the test profile's prior Work selection so this acceptance
  // deterministically exercises the selected-driver persistence boundary.
  const assignmentBeforeConfigure = (await readBrowserRecords(page)).find(row =>
    row.id.startsWith("feature:driver-records:assignment:") && row.id.endsWith(driver.data.driverId));
  await page.evaluate(async assignmentId => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      const store = tx.objectStore("records");
      store.delete("work:selected-driver");
      if (assignmentId) store.delete(assignmentId);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, assignmentBeforeConfigure?.id ?? null);
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail && this.name === "records" &&
          value?.id?.startsWith("feature:driver-records:assignment:")) {
        shouldFail = false;
        this.transaction.abort();
        throw new Error("injected_work_driver_assignment_commit_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    window.__restoreWorkDriverAssignmentPut = () => { IDBObjectStore.prototype.put = originalPut; };
  });
  const configure = driverCard.getByRole("button", {
    name: /Configure for Work|Verify operating configuration/,
  });
  await configure.click();
  await page.getByRole("status").filter({ hasText: "injected_work_driver_assignment_commit_failure" }).waitFor({ state: "visible" });
  if (await configure.isDisabled()) throw new Error("failed_work_driver_configuration_not_retryable");
  const partialConfiguration = await readBrowserRecords(page);
  if (partialConfiguration.some(row => row.id === "work:selected-driver" && !row.deletedAt) ||
      partialConfiguration.some(row => row.id.startsWith("feature:driver-records:assignment:") &&
        row.id.endsWith(driver.data.driverId))) {
    throw new Error("failed_work_driver_configuration_left_partial_assignment_or_selection");
  }
  await page.evaluate(() => window.__restoreWorkDriverAssignmentPut?.());
  await configure.click();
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
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail && this.name === "records" &&
          typeof value?.id === "string" && value.id.startsWith("identity:person:")) {
        shouldFail = false;
        this.transaction.abort();
        throw new Error("injected_driver_identity_enrollment_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    window.__restoreDriverIdentityEnrollmentPut = () => { IDBObjectStore.prototype.put = originalPut; };
  });
  const enrollDriverPerson = page.getByRole("button", { name: "Enroll person", exact: true });
  await enrollDriverPerson.click();
  await page.getByRole("status").filter({ hasText: "injected_driver_identity_enrollment_failure" }).waitFor({ state: "visible" });
  if (await enrollDriverPerson.isDisabled() ||
      await page.getByLabel("Person name").inputValue() !== driverName) {
    throw new Error("failed_driver_identity_enrollment_lost_draft_or_was_not_retryable");
  }
  await page.evaluate(() => window.__restoreDriverIdentityEnrollmentPut?.());
  await enrollDriverPerson.click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor({ state: "visible" });
  const driverIdentity = (await readBrowserRecords(page))
    .find(row => row.id.startsWith("identity:person:") && row.data?.displayName === driverName);
  if (!driverIdentity) throw new Error("driver_identity_enrollment_retry_did_not_persist_person");
  const driverLink = page.getByLabel("Link " + driverName + " to person");
  await page.evaluate(() => {
    const originalPut = IDBObjectStore.prototype.put;
    let shouldFail = true;
    IDBObjectStore.prototype.put = function(value, ...args) {
      if (shouldFail && this.name === "records" &&
          value?.id?.startsWith("identity:driver-person-link:")) {
        shouldFail = false;
        this.transaction.abort();
        throw new Error("injected_driver_profile_link_failure");
      }
      return originalPut.call(this, value, ...args);
    };
    window.__restoreDriverProfileLinkPut = () => { IDBObjectStore.prototype.put = originalPut; };
  });
  await driverLink.selectOption({ label: driverName });
  await page.getByRole("status").filter({ hasText: "injected_driver_profile_link_failure" }).waitFor({ state: "visible" });
  if (await driverLink.inputValue() !== "") throw new Error("failed_driver_profile_link_was_rendered_as_saved");
  const failedLink = (await readBrowserRecords(page)).find(row =>
    row.id === "identity:driver-person-link:" + driver.data.driverId && !row.deletedAt);
  if (failedLink) throw new Error("failed_driver_profile_link_left_partial_record");
  await page.evaluate(() => window.__restoreDriverProfileLinkPut?.());
  await driverLink.selectOption({ label: driverName });
  await page.getByRole("status").filter({ hasText: "Driver profile link saved." }).waitFor({ state: "visible" });
  await page.locator("label").filter({ hasText: "Select person" }).locator("select").selectOption({ label: driverName });
  await page.getByLabel("Active role").selectOption("driver");
  await page.evaluate(personId => {
    const originalGet = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function(key, ...args) {
      if (this.name === "records" && key === "identity:person:" + personId) {
        throw new Error("injected_driver_role_activation_read_failure");
      }
      return originalGet.call(this, key, ...args);
    };
    window.__restoreDriverRoleActivationGet = () => { IDBObjectStore.prototype.get = originalGet; };
  }, driverIdentity.data.personId);
  const activateDriver = page.getByRole("button", { name: "Activate role", exact: true });
  await activateDriver.click();
  await page.getByRole("status").filter({ hasText: "injected_driver_role_activation_read_failure" }).waitFor({ state: "visible" });
  if (await activateDriver.isDisabled()) throw new Error("failed_driver_role_activation_not_retryable");
  await page.evaluate(() => window.__restoreDriverRoleActivationGet?.());
  await activateDriver.click();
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
  await exerciseDeferredBoundaryAfterFare(page);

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
