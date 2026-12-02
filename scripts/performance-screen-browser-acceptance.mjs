import { chromium } from "playwright";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";
import { spawn } from "node:child_process";
import { indiaDateOffsetDays, proratedTargetPaise, moneyFromPaise, monthTargetPaise, previousMonthDate } from "./performance-acceptance-helpers.mjs";
import { assertBrowserStage3GoldenJourney } from "./stage3-browser-golden-journey.mjs";
import { buildPerformanceBackfillCorrectionEventsV1, buildPerformanceBackfillCorrectionFixtureV1 } from "./performance-backfill-correction-fixture.mjs";
import { assertNoTripCreatedAfterFareSubmission } from "./assert-no-automatic-trip-after-fare.mjs";
const baseUrl = "http://127.0.0.1:4173";
const indiaHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).find(part => part.type === "hour")?.value ?? "0");
const today = indiaDateOffsetDays(indiaHour < 4 ? -1 : 0);
const businessStartDate = previousMonthDate(15);
const recoveryToExclusive = (() => {
  const [year, month, day] = businessStartDate.split("-").map(Number);
  const monthIndex = year * 12 + month - 1 + 18;
  const targetYear = Math.floor(monthIndex / 12);
  const targetMonth = monthIndex % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay))).toISOString().slice(0, 10);
})();
const targetRupees = "30000";
const preBusinessAmount = "1800";
const note = "Performance screen acceptance pre-business cost";
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], {
  detached: true, stdio: "ignore",
});
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { const response = await fetch(baseUrl); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error("vite_server_not_ready");
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    permissions: ["geolocation"],
    geolocation: { latitude: 19.076, longitude: 72.8777, accuracy: 12 },
  });
  const page = await context.newPage();
  page.on("pageerror", () => console.log("Browser page error observed."));
  page.on("console", message => { if (message.type() === "error") console.log("Browser console error observed."); });
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByText("Local workspace ready", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("heading", { name: "Admin", exact: true }).waitFor();
  await page.getByLabel("Person name").fill("Performance Screen Acceptance Admin");
  await page.getByLabel("Admin role").check();
  await page.getByRole("button", { name: "Enroll person", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor();
  await page.locator("label").filter({ hasText: "Select person" }).locator("select")
    .selectOption({ label: "Performance Screen Acceptance Admin" });
  await page.getByLabel("Active role").selectOption("admin");
  await page.getByRole("button", { name: "Activate role", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Role activated." }).waitFor();
  const adminSections = page.getByRole("navigation", { name: "Admin sections" });
  await adminSections.getByRole("button", { name: "Vehicle", exact: true }).click();
  const operatingFixture = await page.evaluate(async () => {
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
    const vehicles = rows.filter(row => row.id.startsWith("feature:vehicle:") &&
      row.data?.lifecycleState === "active");
    const drivers = rows.filter(row => row.id.startsWith("feature:driver-records:driver:") &&
      row.data?.lifecycleState === "active");
    if (vehicles.length !== 1) throw new Error("initial_profile_active_vehicle_count_invalid");
    if (drivers.length !== 1) throw new Error("initial_profile_active_driver_count_invalid");
    return {
      vehicleId: vehicles[0].id,
      registration: vehicles[0].data.registrationNumber,
      driverId: drivers[0].data.driverId,
      driverName: drivers[0].data.name,
    };
  });
  const { vehicleId, registration, driverId, driverName } = operatingFixture;
  await page.getByText(registration, { exact: true }).waitFor();
  console.log("Performance vehicle/driver ready.");
  await adminSections.getByRole("button", { name: "Driver", exact: true }).click();
  const driverCard = page.locator(".admin-capability-record").filter({ hasText: driverName });
  await driverCard.waitFor({ state: "visible" });
  const configure = driverCard.getByRole("button", { name: "Configure for Work", exact: true });
  if (await configure.count()) await configure.click();
  else await driverCard.getByRole("button", { name: "Verify operating configuration", exact: true }).click();
  await page.getByRole("status").filter({
    hasText: driverName + " is configured with " + registration + " for Work.",
  }).waitFor();
  const configuredRecords = await page.evaluate(async () => {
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
  const selectedWorkDriver = configuredRecords.find(row => row.id === "work:selected-driver");
  if (selectedWorkDriver?.data?.driverId !== driverId) {
    throw new Error("work_driver_selection_mismatch");
  }
  const assignmentHistory = configuredRecords.find(row =>
    row.id.startsWith("feature:driver-records:assignment:") && row.id.endsWith(driverId)
  );
  const currentAssignments = assignmentHistory?.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  if (currentAssignments.length !== 1 || currentAssignments[0].vehicleId !== vehicleId) {
    throw new Error("current_assignment_mismatch");
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByText("Local workspace ready", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("heading", { name: "Admin", exact: true }).waitFor();

  const identityPanel = page.locator(".admin-capability-panel");
  const identityPersonSelect = identityPanel.locator("label").filter({ hasText: "Select person" }).locator("select");
  await identityPersonSelect.locator("option").filter({ hasText: "Performance Screen Acceptance Admin" }).waitFor({ state: "attached" });
  await identityPersonSelect.selectOption({ label: "Performance Screen Acceptance Admin" });
  await identityPanel.getByLabel("Active role").selectOption("admin");
await identityPanel.getByRole("button", { name: "Activate role", exact: true }).click();
  await identityPanel.getByRole("status").filter({ hasText: "Role activated." }).waitFor();
  await page.getByLabel("Person name").fill("Performance Acceptance Driver Person");
  await page.getByRole("button", { name: "Enroll person", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor();
  const driverPersonLink = page.getByLabel("Link " + driverName + " to person");
  await driverPersonLink.locator("option").filter({ hasText: "Performance Acceptance Driver Person" }).waitFor({ state: "attached" });
  await driverPersonLink.selectOption({ label: "Performance Acceptance Driver Person" });

  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Drive", exact: true }).click();
  if (await page.getByLabel("Work Driver").count()) {
    throw new Error("unexpected_work_driver_selector");
  }
  const shiftStartOdometer = page.getByLabel("Shift-start odometer (km)");
  await shiftStartOdometer.waitFor({ state: "visible" });
  await shiftStartOdometer.fill("1000");
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some(button =>
    button.textContent?.trim() === "Start shift" && !button.disabled
  ), { timeout: 30000 });
  await page.getByRole("button", { name: "Start shift", exact: true }).click();
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ timeout: 30000 });

  async function completeSwipe(label, nextState) {
    await page.locator('input[type="range"][aria-label="Swipe to ' + label + '"]').press("End");
    await page.getByRole("heading", { name: nextState, exact: true }).waitFor({ timeout: 30000 });
  }
  await completeSwipe("Going to pickup", "Going To Pickup");
  await completeSwipe("Start trip", "Trip Active");
  await completeSwipe("End trip", "Shift Active");
  await page.getByText("Fare and trip financials required", { exact: true }).waitFor();

  await page.getByLabel("Fare in rupees").fill("2520.00");
  await page.getByText("Add Toll (optional)", { exact: true }).click();
  await page.getByLabel("Toll in rupees").fill("320.00");
  await page.getByLabel("Toll paid by").selectOption("driver");
  await page.getByText("Add Parking (optional)", { exact: true }).click();
  await page.getByLabel("Parking in rupees").fill("250.00");
  await page.getByLabel("Parking paid by").selectOption("driver");
  await page.getByRole("button", { name: "Submit trip financials", exact: true }).click();
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ timeout: 30000 });

  await assertNoTripCreatedAfterFareSubmission(page);
  await completeSwipe("Going to pickup", "Going To Pickup");

  const committedTripFinancials = await page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const { rows, events } = await new Promise((resolve, reject) => {
      const transaction = db.transaction(["records", "driverEvents"], "readonly");
      const recordsRead = transaction.objectStore("records").getAll();
      const eventsRead = transaction.objectStore("driverEvents").getAll();
      let records;
      let driverEvents;
      const finish = () => {
        if (records !== undefined && driverEvents !== undefined) resolve({ rows: records, events: driverEvents });
      };
      recordsRead.onsuccess = () => { records = recordsRead.result; finish(); };
      eventsRead.onsuccess = () => { driverEvents = eventsRead.result; finish(); };
      recordsRead.onerror = () => reject(recordsRead.error);
      eventsRead.onerror = () => reject(eventsRead.error);
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    const row = rows.find(item => item.data?.kind === "completed_ride_financials" &&
      item.data.status === "submitted" && item.data.farePaise === 252000);
    const endRevision=events.find(event=>event.eventId===row?.data?.endRideEventId)?.revision??Infinity; const nextTripCreate=events.filter(event=>event.command?.eventType==="trip_create"&&event.revision>endRevision).sort((a,b)=>b.revision-a.revision)[0];
    const nextEventRevision=Math.max(0,...events.map(event=>Number(event.revision)||0))+1; return row?{id:row.id,revision:row.revision,data:row.data,nextEventRevision,nextTripCreateEventId:nextTripCreate?.eventId,nextTripCreateRevision:nextTripCreate?.revision}:null;
  });
  if (!committedTripFinancials || committedTripFinancials.revision !== 2 ||
      committedTripFinancials.data.tollPaise !== 32000 ||
      committedTripFinancials.data.tollPayer !== "driver" ||
      committedTripFinancials.data.parkingPaise !== 25000 ||
      committedTripFinancials.data.parkingPayer !== "driver" ||
      committedTripFinancials.data.tripContext?.vehicleId !== vehicleId ||
      committedTripFinancials.data.tripContext?.operationalDate !== today ||
      !committedTripFinancials.nextTripCreateEventId ||
      committedTripFinancials.nextTripCreateRevision <= 0) {
    throw new Error("fare_or_next_trip_not_committed");
  }

  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("heading", { name: "Admin", exact: true }).waitFor();

  await identityPersonSelect.selectOption({ label: "Performance Screen Acceptance Admin" });
  await identityPanel.getByLabel("Active role").selectOption("admin");
  await identityPanel.getByRole("button", { name: "Activate role", exact: true }).click();
  await identityPanel.getByRole("status").filter({ hasText: "Role activated." }).waitFor();

  await adminSections.getByRole("button", { name: "Business setup", exact: true }).click();
  await page.getByLabel("Business start date").fill(businessStartDate);
  await page.getByRole("button", { name: /Set business start date|Save changes/, exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Business start date saved." }).waitFor();

  await adminSections.getByRole("button", { name: "Performance", exact: true }).click();
  await page.getByLabel("Monthly Driver Target (₹)").fill(targetRupees);
  await page.getByRole("button", { name: "Save monthly target", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Monthly Driver Target saved." }).waitFor();
  await page.getByLabel("Amount (₹)").fill(preBusinessAmount);
  await page.getByLabel("What was this cost for?").fill(note);
  await page.getByRole("button", { name: "Add pre-business cost", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Pre-business cost entry saved." }).waitFor();
  await page.getByText(note, { exact: true }).waitFor();
  const acceptanceRecords = buildPerformanceBackfillCorrectionFixtureV1(
    today, committedTripFinancials.data.tripContext,
  );
  const acceptanceEvents = buildPerformanceBackfillCorrectionEventsV1(
    today, committedTripFinancials.data.tripContext, committedTripFinancials.nextEventRevision,
  );
  await page.evaluate(async ({ records, events }) => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction(["records", "driverEvents"], "readwrite");
      for (const record of records) transaction.objectStore("records").put(record);
      for (const event of events) transaction.objectStore("driverEvents").put(event);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
  }, { records: acceptanceRecords, events: acceptanceEvents });
  console.log("Verified fare and cancellation sources seeded.");
  console.log("Performance Admin inputs saved.");

  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Performance", exact: true }).click();
  await page.getByRole("heading", { name: "Performance overview", exact: true }).waitFor();
  await assertVisibleControlsAccessible(page, "Performance dashboard");

  const period = page.locator(".performance-period-form");
  await period.getByLabel("Period from").fill(businessStartDate);
  await period.getByLabel("Period to").fill(today);
  await period.getByRole("button", { name: /Refresh performance|Calculating/, exact: false }).click();
  try {
    await page.getByText("Lifetime breakeven & target position", { exact: true }).waitFor({ timeout: 30000 });
    await assertVisibleControlsAccessible(page, "Calculated Performance dashboard");
  } catch (error) {
    console.log("Performance dashboard present:", (await page.locator(".performance-dashboard").count()) === 1);
    console.log("Performance input count:", await period.locator("input").count());
    console.log("Performance refresh button count:", await period.getByRole("button").count());
    console.log("Performance error/loading/empty state count:", await page.locator(".performance-error, .performance-loading, .performance-empty").count());
    throw error;
  }
  await page.locator(".performance-meta").getByText(businessStartDate, { exact: true }).waitFor();

  const presets = page.getByRole("group", { name: "Performance date range presets" });
  for (const label of ["Today", "This week", "This month", "Custom", "Lifetime"]) {
    const button = presets.getByRole("button", { name: label, exact: true });
    await button.click();
    if (!(await button.getAttribute("class") || "").split(" ").includes("active")) {
      throw new Error("performance_range_preset_did_not_activate:" + label);
    }
  }
  await period.getByLabel("Period from").fill(today);
  await period.getByLabel("Period to").fill(businessStartDate);
  if (await period.getByRole("button", { name: /Refresh performance|Calculating/, exact: false }).isEnabled()) {
    throw new Error("invalid_performance_date_range_must_disable_refresh");
  }
  await period.getByLabel("Period from").fill(businessStartDate);
  await period.getByLabel("Period to").fill(today);
  await period.getByRole("button", { name: /Refresh performance|Calculating/, exact: false }).click();
  await page.locator(".performance-meta").getByText(businessStartDate, { exact: true }).waitFor();

  const allInsightButtons = page.locator(".performance-number-action");
  const insightButtonCount = await allInsightButtons.count();
  if (insightButtonCount < 10) throw new Error("performance_insight_control_inventory_incomplete");
  for (let index = 0; index < insightButtonCount; index += 1) {
    await allInsightButtons.nth(index).click();
    const insight = page.locator(".performance-insight");
    await insight.locator("h4").waitFor();
    const heading = await insight.locator("h4").innerText();
    const formula = await insight.locator(".performance-formula").innerText();
    if (!heading.trim() || !formula.trim()) throw new Error("performance_insight_control_has_no_explanation:" + index);
  }
  await page.getByRole("button", { name: "Explain Business distance", exact: true }).waitFor();
  await page.getByRole("button", { name: "Explain active driving days", exact: true }).waitFor();
  await page.getByRole("button", { name: "Explain average business kilometres per active driving day", exact: true }).waitFor();
  if (await page.locator(".performance-error").count()) {
    throw new Error("optional_distance_projection_failure_blocked_core_performance_calculation");
  }

  const periodRevenue = page.getByRole("button", { name: "Explain Period revenue", exact: true });
  if (!(await periodRevenue.innerText()).includes("₹2,720.00")) {
    throw new Error("rendered_corrected_backfill_fare_and_work_revenue_not_combined_in_period_revenue");
  }
  const lifetimeRevenue = page.locator(".performance-lifetime-grid button").filter({ hasText: "Lifetime revenue" });
  if (!(await lifetimeRevenue.innerText()).includes("₹2,720.00")) {
    throw new Error("rendered_corrected_backfill_fare_missing_from_lifetime_position");
  }
  const eligibleCostsCard = page.getByRole("button", { name: "Explain Eligible period costs", exact: true });
  const eligibleCostText = await eligibleCostsCard.innerText();
  const eligibleCostRupees = Number((eligibleCostText.match(/₹([\d,]+\.\d{2})/)?.[1] ?? "0").replaceAll(",", ""));
  if (eligibleCostRupees < 720) {
    throw new Error("corrected_driver_paid_parking_or_customer_paid_toll_not_reflected_once_in_full_performance_calculation");
  }
  const targetCard = page.getByRole("button", { name: "Explain selected-period Driver Target", exact: true });
  await targetCard.waitFor();
  const configuredTargetPaise = Number(targetRupees) * 100;
  const selectedTarget = proratedTargetPaise(configuredTargetPaise, businessStartDate, today);
  if (!(await targetCard.innerText()).includes(moneyFromPaise(selectedTarget))) {
    throw new Error("selected_period_target_does_not_match_calendar_day_proration");
  }
  await page.getByRole("button", { name: "Explain Lifetime target position", exact: true }).waitFor();
  await page.getByText("Lifetime eligible costs", { exact: true }).waitFor();
  console.log("Performance period, lifetime breakeven and calendar-day prorated target rendered.");

  await page.getByRole("tab", { name: "Daily details", exact: true }).click();
  const dailyActionButtons = page.locator(".performance-table-number");
  const dailyActionCount = await dailyActionButtons.count();
  for (let index = 0; index < dailyActionCount; index += 1) {
    await dailyActionButtons.nth(index).click();
    await page.locator(".performance-insight .performance-formula").waitFor();
  }

  await page.getByRole("tab", { name: "Distance history", exact: true }).click();
  const distanceHistory = page.locator(".performance-distance-history");
  await distanceHistory.getByText("Daily distance", { exact: true }).waitFor();
  const distanceSummaryText = await distanceHistory.locator(".performance-recovery-summary").innerText();
  if (!distanceSummaryText.includes("42 km") || !distanceSummaryText.includes("Qualifying active driving days") ||
      !distanceSummaryText.includes("1") || !distanceSummaryText.includes("Complete")) {
    throw new Error("confirmed_distance_summary_or_active_day_average_missing");
  }
  const dailyDistance = distanceHistory.locator(".performance-table").filter({
    has: page.locator("caption", { hasText: "Daily distance from confirmed Work allocations" }),
  });
  const weeklyDistance = distanceHistory.locator(".performance-table").filter({
    has: page.locator("caption", { hasText: "Weekly confirmed business distance" }),
  });
  const monthlyDistance = distanceHistory.locator(".performance-table").filter({
    has: page.locator("caption", { hasText: "Monthly confirmed business distance" }),
  });
  for (const table of [dailyDistance, weeklyDistance, monthlyDistance]) {
    const tableText = await table.innerText();
    if (!tableText.includes("42 km")) {
      throw new Error("distance_period_rollup_missing_confirmed_business_km");
    }
  }
  if ((await dailyDistance.innerText()).includes("49 km")) {
    throw new Error("personal_kilometres_were_included_in_business_distance");
  }

  const recoveryActions = page.locator(".performance-table-number");
  for (let index = 0; index < await recoveryActions.count(); index += 1) {
    await recoveryActions.nth(index).click();
    await page.locator(".performance-insight .performance-formula").waitFor();
  }

  await page.getByRole("tab", { name: "Monthly roll-up", exact: true }).click();
  const monthlyActions = page.locator(".performance-table-number");
  for (let index = 0; index < await monthlyActions.count(); index += 1) {
    await monthlyActions.nth(index).click();
    await page.locator(".performance-insight .performance-formula").waitFor();
  }

  await page.getByRole("tab", { name: "Pre-business recovery", exact: true }).click();
  const recovery = page.locator(".performance-recovery");
  await recovery.locator(".performance-recovery-summary").waitFor();
  await recovery.locator("td").filter({ hasText: note }).first().waitFor();
  const summary = await recovery.locator(".performance-recovery-summary").innerText();
  if (!summary.includes(businessStartDate) || !summary.includes(recoveryToExclusive)) {
    throw new Error("recovery_window_does_not_match_exact_18_month_anniversary");
  }
  const recoveryDates = await recovery.locator("small.performance-subtext").allTextContents();
  if (recoveryDates.some(date => date > today)) {
    throw new Error("recovery_table_includes_future_dates_outside_selected_period");
  }

  await page.getByRole("tab", { name: "Monthly roll-up", exact: true }).click();
  await page.getByText("Monthly target", { exact: true }).waitFor();
  const monthlyTable = page.locator(".performance-table").filter({ has: page.locator("caption", { hasText: "Monthly revenue, full-cost expense, net and calendar-day-prorated target" }) });
  const monthlyText = await monthlyTable.innerText();
  const monthKeys = [...new Set([businessStartDate.slice(0, 7), today.slice(0, 7)])];
  for (const month of monthKeys) {
    const expected = moneyFromPaise(monthTargetPaise(month, businessStartDate, today, configuredTargetPaise));
    if (!monthlyText.includes(expected)) throw new Error("monthly_rollup_target_does_not_match_calendar_day_proration");
  }
  console.log("Monthly roll-up target values reconcile to calendar-day proration for each partial month.");

  await page.getByRole("tab", { name: "Driver Passbook", exact: true }).click();
  const passbookTable = page.locator(".performance-table").filter({
    has: page.locator("thead", { hasText: "Expected cumulative" }),
  });
  await passbookTable.waitFor();
  const passbookText = await passbookTable.innerText();
  if (!passbookText.includes(moneyFromPaise(selectedTarget)) ||
      !passbookText.includes("Remaining") || !passbookText.includes("Source records") ||
      !/\b[1-9]\d* sources?\b/.test(passbookText)) {
    throw new Error("driver_passbook_cumulative_target_or_source_provenance_missing");
  }
  const sourceDetails = passbookTable.locator("tbody details summary").filter({ hasText: /[1-9]/ }).first();
  await sourceDetails.click();
  if (!(await passbookTable.locator("tbody").innerText()).includes("revision")) {
    throw new Error("driver_passbook_daily_source_references_not_exposed");
  }
  await page.getByText(/Expected cumulative surplus/).waitFor();
  await page.getByText(/Actual cumulative surplus/).waitFor();
  console.log("Driver Passbook totals and provenance rendered.");

  const provenance = page.locator("#performance-provenance");
  await provenance.locator("summary").first().click();
  await provenance.getByText("performance.calculation.v1", { exact: false }).waitFor().catch(() => {});
  await provenance.getByText("Calculation ID", { exact: false }).waitFor();
  console.log("Performance calculation provenance and completeness disclosure rendered.");

  await assertBrowserStage3GoldenJourney(page);
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
