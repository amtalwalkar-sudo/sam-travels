import { chromium } from "playwright";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";
import { exercisePerformanceRangeAndInsightControls, exercisePerformanceDailyTableControls, exercisePerformanceRecoveryTableControls, exercisePerformanceMonthlyTableControls } from "./performance-control-acceptance.mjs";
import { spawn } from "node:child_process";
import { indiaDateOffsetDays, proratedTargetPaise, moneyFromPaise, monthTargetPaise, previousMonthDate } from "./performance-acceptance-helpers.mjs";
import { assertBrowserStage3GoldenJourney } from "./stage3-browser-golden-journey.mjs";
import { buildPerformanceBackfillCorrectionEventsV1, buildPerformanceBackfillCorrectionFixtureV1 } from "./performance-backfill-correction-fixture.mjs";
import { assertNoTripCreatedAfterFareSubmission } from "./assert-no-automatic-trip-after-fare.mjs";
import { saveSingleAdminIdentity, createSingleOperatorProfile } from "./single-operator-browser-setup.mjs";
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
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByText("Local workspace ready", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Business", exact: true }).click();
  await page.getByRole("heading", { name: "Business", exact: true }).waitFor();
  await saveSingleAdminIdentity(page, "Performance Screen Acceptance Admin");
  const adminSections = page.getByRole("navigation", { name: "Business sections" });
  const { vehicleId, registration, driverId, driverName } = await createSingleOperatorProfile(page, {
    registration: "MH99PR0001", driverName: "Performance Screen Acceptance Driver",
    licenceNumber: "PERF-ACCEPTANCE-1",
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Business", exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Business", exact: true }).click();
  await page.getByRole("heading", { name: "Business", exact: true }).waitFor();

  await saveSingleAdminIdentity(page, "Performance Screen Acceptance Admin");

  await page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Drive", exact: true }).click();
  if (await page.getByLabel("Work Driver").count()) {
    throw new Error("unexpected_work_driver_selector");
  }
  const shiftStartOdometer = page.getByLabel("Shift-start odometer (km)");
  await shiftStartOdometer.waitFor({ state: "visible" });
  await shiftStartOdometer.fill("1000");
  try {
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some(button =>
      button.textContent?.trim() === "Start shift" && !button.disabled
    ), { timeout: 30000 });
  } catch (error) {
    const readiness = await page.evaluate(async () => {
      const card = document.querySelector(".work-driver-card");
      const button = [...document.querySelectorAll("button")].find(item => item.textContent?.trim() === "Start shift");
      const request = indexedDB.open("sam-travels-browser");
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const rows = await new Promise((resolve, reject) => {
        const transaction = db.transaction("records", "readonly");
        const read = transaction.objectStore("records").getAll();
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      });
      db.close();
      return {
        driverCard: card?.innerText ?? null,
        startShiftDisabled: button?.disabled ?? null,
        odometerInputs: [...(card?.querySelectorAll('input[type="number"]') ?? [])].map(input => ({
          label: input.getAttribute("aria-label") ?? input.parentElement?.textContent?.trim(),
          value: input.value,
          disabled: input.disabled,
        })),
        operatingRecords: rows.filter(row =>
          row.id === "work:selected-driver" ||
          row.id.startsWith("feature:driver-records:driver:") ||
          row.id.startsWith("feature:vehicle:") ||
          row.id.startsWith("feature:driver-records:assignment:") ||
          row.id.startsWith("driver-odometer-draft:")
        ).map(row => ({ id: row.id, deletedAt: row.deletedAt ?? null, data: row.data })),
      };
    });
    console.log("Performance acceptance Work startup readiness diagnostic:", JSON.stringify(readiness));
    throw error;
  }
  await page.getByRole("button", { name: "Start shift", exact: true }).click();
  await page.getByRole("heading", { name: "Shift Active", exact: true }).waitFor({ timeout: 30000 });

  async function completeSwipe(label, nextState) {
    const slider = page.locator('input[type="range"][aria-label="Swipe to ' + label + '"]');
    await slider.waitFor({ state: "visible", timeout: 30000 });
    // The state heading is published as soon as the durable transition commits.
    // Its async outbox delivery can still be finishing, during which the next
    // swipe is intentionally disabled. Wait for the actual control readiness,
    // not just the optimistic/committed heading, before sending keyboard input.
    await page.waitForFunction((expectedLabel) => {
      const input = document.querySelector('input[type="range"]');
      return input instanceof HTMLInputElement &&
        input.getAttribute("aria-label") === "Swipe to " + expectedLabel &&
        !input.disabled;
    }, label, { timeout: 30000 });
    await slider.press("End");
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
    .getByRole("button", { name: "Business", exact: true }).click();
  await page.getByRole("heading", { name: "Business", exact: true }).waitFor();

  await saveSingleAdminIdentity(page, "Performance Screen Acceptance Admin");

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
  const sourceReadiness = page.locator('[aria-label="Independent calculation source readiness"]');
  await sourceReadiness.getByRole("heading", { name: "Source results", exact: true }).waitFor();
  if (await sourceReadiness.locator("li").count() !== 9) {
    throw new Error("performance_source_readiness_components_not_rendered");
  }
  if (!(await sourceReadiness.innerText()).includes("Sources:")) {
    throw new Error("performance_source_readiness_provenance_not_rendered");
  }
  const fullCostReadiness = page.locator(".performance-full-cost-readiness");
  await fullCostReadiness.getByRole("heading", { name: "Shared prerequisites", exact: true }).waitFor();
  const prerequisiteRows = fullCostReadiness.locator("ul").nth(0).locator("li");
  if (await prerequisiteRows.count() !== 3) {
    throw new Error("full_cost_shared_prerequisites_not_rendered");
  }
  for (const label of ["Business Start Date", "Operating vehicle identity"]) {
    const prerequisiteRow = prerequisiteRows.filter({ has: page.locator("strong", { hasText: label }) });
    const rowText = await prerequisiteRow.innerText();
    const valueText = await prerequisiteRow.locator("span").innerText();
    if (!valueText.trim() || /(unavailable|incomplete|review-required)/.test(valueText) || !rowText.includes("Sources:")) {
      throw new Error("full_cost_shared_prerequisite_missing_value_or_provenance:" + label);
    }
  }
  await fullCostReadiness.getByRole("heading", { name: "Full-Cost component results", exact: true }).waitFor();
  const costComponentRows = fullCostReadiness.locator("ul").nth(1).locator("li");
  if (await costComponentRows.count() !== 9) {
    throw new Error("full_cost_component_readiness_not_rendered");
  }
  const activeDaysRow = costComponentRows.filter({
    has: page.locator("strong", { hasText: "Active working days" }),
  });
  if (await activeDaysRow.count() !== 1 || !(await activeDaysRow.innerText()).includes("Sources:")) {
    throw new Error("full_cost_active_working_day_readiness_missing_or_unproven");
  }
  for (const label of [
    "Fuel", "Maintenance", "Platform fees", "Paid traffic challans",
    "Miscellaneous expenses", "Compliance", "Loan EMI",
  ]) {
    const componentRow = costComponentRows.filter({
      has: page.locator("strong", { hasText: label }),
    });
    if (await componentRow.count() !== 1) {
      throw new Error("full_cost_component_readiness_row_missing:" + label);
    }
    const rowText = await componentRow.innerText();
    if (/(unavailable|incomplete|review-required)/.test(rowText) && /₹[\d,]+\.\d{2}/.test(rowText)) {
      throw new Error("full_cost_withheld_component_leaked_numeric_value:" + label);
    }
    if (/(unavailable|incomplete|review-required)/.test(rowText) && !/(reason|failed|missing|unavailable|incomplete|review)/i.test(rowText)) {
      throw new Error("full_cost_withheld_component_missing_explanation:" + label);
    }
  }
  } catch (error) {
    console.log("Performance dashboard present:", (await page.locator(".performance-dashboard").count()) === 1);
    console.log("Performance input count:", await period.locator("input").count());
    console.log("Performance refresh button count:", await period.getByRole("button").count());
    console.log("Performance error/loading/empty state count:", await page.locator(".performance-error, .performance-loading, .performance-empty").count());
    throw error;
  }
  await page.locator(".performance-meta").getByText(businessStartDate, { exact: true }).waitFor();

  await exercisePerformanceRangeAndInsightControls(page, period, businessStartDate, today);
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
  const eligibleCostsCard = page.getByRole("button", { name: "Explain Performance ledger cost subtotal", exact: true });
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
  await page.locator(".performance-lifetime-grid").getByText(/Lifetime ledger|Lifetime subtotal|Verified lifetime cost subtotal/).waitFor();

  await page.getByRole("tab", { name: "Daily details", exact: true }).click();
  await exercisePerformanceDailyTableControls(page);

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
  await exercisePerformanceRecoveryTableControls(page);

  await page.getByRole("tab", { name: "Monthly roll-up", exact: true }).click();
  await exercisePerformanceMonthlyTableControls(page);
  await page.getByText("Monthly target", { exact: true }).waitFor();
  const monthlyTable = page.locator(".performance-table").filter({ has: page.locator("caption", { hasText: "Ledger includes challans and recovery; breakeven outputs separate." }) });
  const monthlyText = await monthlyTable.innerText();
  const monthKeys = [...new Set([businessStartDate.slice(0, 7), today.slice(0, 7)])];
  for (const month of monthKeys) {
    const expected = moneyFromPaise(monthTargetPaise(month, businessStartDate, today, configuredTargetPaise));
    if (!monthlyText.includes(expected)) throw new Error("monthly_rollup_target_does_not_match_calendar_day_proration");
  }

  await page.getByRole("tab", { name: "Driver Passbook", exact: true }).click();
  const passbookUnavailable = page.getByRole("status").filter({
    hasText: "Driver Passbook unavailable",
  });
  await passbookUnavailable.waitFor();
  const passbookTable = page.locator(".performance-table").filter({
    has: page.locator("thead", { hasText: "Expected cumulative" }),
  });
  if (await passbookTable.count()) {
    throw new Error("driver_passbook_presents_target_claim_while_dependencies_are_unavailable");
  }
  if (await page.getByText(/Actual cumulative surplus/).count()) {
    throw new Error("driver_passbook_presents_actual_surplus_while_dependencies_are_unavailable");
  }

  const provenance = page.locator("#performance-provenance");
  await provenance.locator("summary").first().click();
  await provenance.getByText("performance.calculation.v1", { exact: false }).waitFor().catch(() => {});
  await provenance.getByText("Calculation ID", { exact: false }).waitFor();

  await assertBrowserStage3GoldenJourney(page);
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
