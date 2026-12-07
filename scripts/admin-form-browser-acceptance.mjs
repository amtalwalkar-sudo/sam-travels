import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";
import { exerciseStalePrepaymentPreview, exerciseStaleSettlementPreview } from "./admin-form-finance-preview-acceptance.mjs";
import { exerciseFinancePaymentCommitFailure, exerciseFinanceReversalCommitFailure } from "./admin-finance-failure-acceptance.mjs";
import { exerciseAdminRecordCommitFailure } from "./admin-production-failure-acceptance.mjs";
import { reloadAdminSection, waitForPendingExpenseForm } from "./admin-form-recovery-acceptance.mjs";
const baseUrl = "http://127.0.0.1:4173";
let vehicleId = "";
let registration;
function indiaDateOffsetDays(offset) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const base = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
  return new Date(base + offset * 86_400_000).toISOString().slice(0, 10);
}
const today = indiaDateOffsetDays(0);
function futureDateOffsetDays(offset) {
  return indiaDateOffsetDays(offset);
}
function monthDateOffset(offset) {
  const parts = today.split("-").map(Number);
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, 1));
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}
const loanStartDate = monthDateOffset(-7);
const firstEmiDate = monthDateOffset(-6);
const complianceValidTo = monthDateOffset(12);
const nextServiceDate = monthDateOffset(6);
const nextEmiDueDate = monthDateOffset(1);
const futurePaymentDate = futureDateOffsetDays(1);
const nextEmiAfterFuturePaymentDate = futurePaymentDate < nextEmiDueDate
  ? nextEmiDueDate
  : monthDateOffset(2);

const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], {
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
  const page = await browser.newPage();
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByText("Local workspace ready", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Business", exact: true }).click();
  await page.getByRole("heading", { name: "Business", exact: true }).waitFor();
  await assertVisibleControlsAccessible(page, "Business forms workspace");
  console.log("Business forms are available without an Admin person identity.");
  await page.getByRole("button", { name: "Vehicle", exact: true }).click();
  await page.getByLabel("Business start date").waitFor({ state: "visible" });
  await assertVisibleControlsAccessible(page, "Business Setup form");
  await page.getByLabel("Business start date").fill("2024-01-01");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: /Set business start date|Save changes/, exact: true }).click(),
    "Business start date saved.", "Business start date");

  console.log("Business Setup form saved and authoritative setting rendered.");
  // The business has exactly one operating Vehicle and one Driver. Reuse
  // existing records; only expose setup when a record is genuinely absent.
  const readOperatingRecords = async () => page.evaluate(async () => {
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
    const vehicles = rows.filter(row => row.id.startsWith("feature:vehicle:") && row.data?.lifecycleState === "active");
    const drivers = rows.filter(row => row.id.startsWith("feature:driver-records:driver:") && row.data?.lifecycleState === "active");
    const selected = rows.find(row => row.id === "work:selected-driver" && !row.deletedAt);
    return { vehicles, drivers, selected, rows };
  });
  if (await page.getByRole("button", { name: "Vehicle", exact: true }).getAttribute("aria-expanded") !== "true") {
    await page.getByRole("button", { name: "Vehicle", exact: true }).click();
  }
  let operatingRecords = await readOperatingRecords();
  if (operatingRecords.vehicles.length === 0) {
    if (await page.getByLabel("Registration number").count() === 0) {
      await page.getByRole("button", { name: "Set up vehicle", exact: true }).click();
    }
    await page.getByLabel("Registration number").fill("MH99AA0001");
    await page.getByLabel("Make").fill("Acceptance Motors");
    await page.getByLabel("Model").fill("Single Operator Car");
    await page.getByLabel("Vehicle type").fill("Car");
    await page.getByLabel("Fuel type").selectOption("CNG");
    await page.getByLabel("Year of manufacture").fill("2024");
    await page.getByLabel("Ownership").selectOption("Owned");
    await page.getByLabel("Lifecycle status").selectOption("active");
    await page.getByRole("button", { name: "Create vehicle", exact: true }).click();
    await page.getByText("MH99AA0001", { exact: true }).waitFor({ state: "visible" });
    operatingRecords = await readOperatingRecords();
  }
  if (operatingRecords.vehicles.length !== 1) throw new Error("single_operating_vehicle_count_invalid");
  vehicleId = operatingRecords.vehicles[0].id;
  registration = operatingRecords.vehicles[0].data.registrationNumber;
  if (await page.getByRole("button", { name: "Add vehicle", exact: true }).count()) {
    throw new Error("multiple_vehicle_creation_action_must_not_be_available");
  }
  console.log("Single operating Vehicle is present and used automatically:", registration);

  await page.getByRole("button", { name: "Driver", exact: true }).click();
  operatingRecords = await readOperatingRecords();
  if (operatingRecords.drivers.length === 0) {
    if (await page.getByLabel("Driver name").count() === 0) {
      await page.getByRole("button", { name: "Set up driver", exact: true }).click();
    }
    await page.getByLabel("Driver name").fill("Admin Form Acceptance Driver");
    await page.getByLabel("Driving licence number").fill("ACCEPTANCE-LIC-1");
    await page.getByLabel("Mobile number").fill("9990001111");
    await page.getByLabel("Status").selectOption("active");
    await page.getByRole("button", { name: "Save driver", exact: true }).click();
    await page.getByText("Driver created.", { exact: false }).waitFor({ state: "visible" });
    operatingRecords = await readOperatingRecords();
  }
  if (operatingRecords.drivers.length !== 1) throw new Error("single_operating_driver_count_invalid");
  const driver = operatingRecords.drivers[0];
  const selectedDriverId = operatingRecords.selected?.data?.driverId;
  if (selectedDriverId !== driver.data.driverId) throw new Error("single_operating_driver_not_selected_for_work");
  const assignment = operatingRecords.rows.find(row =>
    row.id === "feature:driver-records:assignment:" + driver.data.driverId && !row.deletedAt);
  const activeAssignments = assignment?.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  if (activeAssignments.length !== 1 || activeAssignments[0].vehicleId !== vehicleId) {
    throw new Error("automatic_single_vehicle_driver_assignment_not_persisted");
  }
  if (await page.getByRole("button", { name: "Add driver", exact: true }).count()) {
    throw new Error("multiple_driver_creation_action_must_not_be_available");
  }
  console.log("Single operating Driver is selected automatically for Work and attached to the single Vehicle.");

  await page.getByRole("button", { name: "Compliance", exact: true }).click();
  if (await page.getByLabel("Compliance type / name").count() === 0) {
    await page.getByRole("button", { name: "Add compliance / renewal", exact: true }).click();
  }
  await page.getByLabel("Compliance type / name").fill("Acceptance Insurance");
  await page.getByLabel("Valid from").fill(today);
  await page.getByLabel("Valid until").fill(complianceValidTo);
  await page.getByLabel("Total cost (₹)").fill("12000");
  await page.getByLabel("Document reference (optional)").fill("INS-ACCEPTANCE-1");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save record", exact: true }).click(),
    "Compliance record saved.", "Compliance create/renew");

  await page.getByRole("heading", { name: "Traffic Challans", exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Payment date").fill(today);
  await page.getByLabel("Vehicle", { exact: true }).fill(vehicleId);
  await page.getByLabel("Challan amount (₹)").fill("500");
  await page.getByLabel("Reason").fill("Signal violation");
  await page.getByLabel("Challan / transaction reference").fill("CHALLAN-ACCEPTANCE-1");
  await page.getByLabel("Payment status").selectOption("unpaid");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save expense", exact: true }).click(),
    "Saved.", "Traffic Challan",
    async () => {
      await reloadAdminSection(page, "Compliance");
      await waitForPendingExpenseForm(page);
    });
  console.log("Compliance coverage and Traffic Challan records submitted.");
  await page.getByRole("button", { name: "Costs & EMI", exact: true }).click();
  if (await page.getByLabel("Loan name").count() === 0) {
    await page.getByRole("button", { name: "Add loan", exact: true }).click();
  }
  await page.getByLabel("Loan name").fill("Admin Browser Loan");
  await page.getByLabel("Lender name").fill("Acceptance Bank");
  await page.getByLabel("Original principal (₹)").fill("100000");
  await page.getByLabel("Annual interest rate (%)").fill("12");
  await page.getByLabel("Tenure (months)").fill("12");
  await page.getByLabel("Loan start date").fill(loanStartDate);
  await page.getByLabel("First EMI date (first day of month)").fill(firstEmiDate);
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save loan details", exact: true }).click(),
    "Loan details saved as an immutable historical record.", "Loan setup",
    async () => {
      await page.getByRole("button", { name: "Close and keep draft", exact: true }).click();
      await page.getByRole("button", { name: "Resume draft", exact: true }).click();
    });
  const loanCard = page.locator(".loan-record").filter({ hasText: "Admin Browser Loan" });
  await loanCard.waitFor({ state: "visible", timeout: 15000 });
  console.log("Loan details saved as an immutable historical record and rendered in Finance.");
  const paymentPanel = loanCard.locator(".loan-payment-panel");
  await paymentPanel.getByRole("button", { name: "Record payment", exact: true }).click();
  await paymentPanel.getByLabel("Payment date").fill(today);
  await paymentPanel.getByLabel("Amount paid (₹)").fill("100000");
  await paymentPanel.getByLabel("Transaction reference (optional)").fill("EMI-ACCEPTANCE-1");
  await paymentPanel.getByRole("button", { name: "Suggest oldest-due-first allocation", exact: true }).click();
  await paymentPanel.getByText("Review allocation", { exact: false }).waitFor({ state: "visible" });
  await exerciseFinancePaymentCommitFailure(page, paymentPanel);
  await paymentPanel.getByRole("button", { name: "Record payment", exact: true }).click();
  await paymentPanel.getByLabel("Payment date").fill(today);
  await paymentPanel.getByLabel("Amount paid (₹)").fill("50");
  await paymentPanel.getByLabel("Transaction reference (optional)").fill("CREDIT-ACCEPTANCE-1");
  await paymentPanel.getByRole("button", { name: "Save payment", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Payment recorded atomically." }).waitFor({ state: "visible" });
  console.log("Separate unallocated credit payment saved for reversal coverage.");
  page.on("dialog", async dialog => {
    if (dialog.type() === "prompt") await dialog.accept("Acceptance full reversal reason");
    else await dialog.accept();
  });
  const creditPaymentRow = paymentPanel.locator(".loan-payment-row").filter({ hasText: "CREDIT-ACCEPTANCE-1" });
  await exerciseFinanceReversalCommitFailure(page, paymentPanel, creditPaymentRow, today);
  console.log("Finance payment and reversal failure/retry acceptance passed without partial ledger commits.");
  await exerciseStalePrepaymentPreview(page, paymentPanel, today);
  await paymentPanel.getByRole("button", { name: "Record payment", exact: true }).click();
  await paymentPanel.getByLabel("Payment date").fill(futurePaymentDate);
  // The prior prepayment creates schedule v2 effective today. Select that effective
  // schedule explicitly; the restored payment draft may still carry v1.
  await paymentPanel.getByLabel("Schedule version").selectOption("2");
  await paymentPanel.getByLabel("Amount paid (₹)").fill("10000");
  await paymentPanel.getByLabel("Transaction reference (optional)").fill("EMI-FUTURE-ACCEPTANCE-1");
  await paymentPanel.getByRole("button", { name: "Suggest oldest-due-first allocation", exact: true }).click();
  const allocationStatus = paymentPanel.getByRole("status");
  await allocationStatus.waitFor({ state: "visible" });
  const allocationMessage = (await allocationStatus.allTextContents()).join(" ");
  if (futurePaymentDate < nextEmiDueDate) {
    if (!allocationMessage.includes("No eligible due EMI was suggested; amount will remain unallocated unless you add an allocation.")) {
      throw new Error("admin_future_payment_allocation_result_mismatch");
    }
    console.log("Future-dated payment before the next due date remains unallocated.");
  } else if (!allocationMessage.includes("Suggested oldest-due-first allocation.")) {
    throw new Error("admin_due_date_payment_allocation_result_mismatch");
  } else {
    console.log("Payment on the next EMI due date is allocated to the due installment.");
  }
  await paymentPanel.getByRole("button", { name: "Save payment", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Payment recorded atomically." }).waitFor({ state: "visible" });
  await paymentPanel.getByText("EMI-FUTURE-ACCEPTANCE-1", { exact: false }).waitFor({ state: "visible" });
  if (futurePaymentDate < nextEmiDueDate) console.log("Future-dated payment correctly remains unallocated before the next EMI due-date cutoff.");
  await paymentPanel.getByRole("button", { name: "Record payment", exact: true }).click();
  await paymentPanel.getByLabel("Payment date").fill(nextEmiAfterFuturePaymentDate);
  await paymentPanel.getByLabel("Schedule version").selectOption("2");
  await paymentPanel.getByLabel("Amount paid (₹)").fill("10000");
  await paymentPanel.getByLabel("Transaction reference (optional)").fill("EMI-NEXT-DUE-ACCEPTANCE-1");
  await paymentPanel.getByRole("button", { name: "Suggest oldest-due-first allocation", exact: true }).click();
  await paymentPanel.getByText("Review allocation", { exact: false }).waitFor({ state: "visible" });
  await paymentPanel.getByRole("button", { name: "Save payment", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Payment recorded atomically." }).waitFor({ state: "visible" });
    await exerciseStaleSettlementPreview(page, paymentPanel, nextEmiAfterFuturePaymentDate);
  await page.getByRole("heading", { name: "Platform Fees", exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Fee date").fill(today);
  await page.getByLabel("Vehicle", { exact: true }).first().fill(vehicleId);
  await page.getByLabel("Fee amount (₹)").fill("120");
  await page.getByLabel("Trip / settlement reference").fill("SETTLEMENT-ACCEPTANCE-1");
  await page.getByLabel("Note").fill("Acceptance platform fee");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save expense", exact: true }).first().click(),
    "Saved.", "Platform Fee",
    async () => {
      await reloadAdminSection(page, "Costs & EMI");
      await waitForPendingExpenseForm(page);
    });
  await page.getByRole("heading", { name: "Miscellaneous Business Expenses", exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Expense date").fill(today);
  await page.getByRole("textbox", { name: "Category", exact: true }).fill("Parking");
  await page.getByLabel("Toll / parking treatment (required for Toll or Parking category)").selectOption("standalone");
  await page.getByLabel("Amount (₹)").last().fill("50");
  await page.getByLabel("Vehicle", { exact: true }).last().fill(vehicleId);
  await page.getByLabel("Description").fill("Acceptance parking");
  await page.getByLabel("Receipt / source reference").fill("PARKING-ACCEPTANCE-1");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save expense", exact: true }).last().click(),
    "Saved.", "Miscellaneous business expense",
    async () => {
      await reloadAdminSection(page, "Costs & EMI");
      await waitForPendingExpenseForm(page);
    });
  console.log("Loan, payment, reversal, prepayment, settlement, Platform Fee and Miscellaneous Expense workflows submitted.");
  await page.getByRole("button", { name: "Vehicle", exact: true }).click();
  await page.getByRole("button", { name: "Start service visit", exact: true }).click();
  await page.getByLabel("Maintenance type").fill("Scheduled service");
  await page.getByLabel("Date", { exact: true }).fill(today);
  await page.getByLabel("Provider / garage (optional)").fill("Acceptance Garage");
  await page.getByLabel("Odometer km (optional)").fill("55000");
  await page.getByLabel("Next service date (optional)").fill(nextServiceDate);
  await page.getByLabel("Next service at km (optional)").fill("60000");
  await page.getByLabel("Description").fill("Scheduled maintenance check");
  await page.getByLabel("Item 1").fill("Oil and filter");
  await page.getByLabel("Amount (₹)").fill("1200");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save maintenance record", exact: true }).click(),
    "Service visit saved.", "Maintenance service visit",
    async () => {
      await page.getByRole("button", { name: "Close and keep draft", exact: true }).click();
      await page.getByRole("button", { name: "Resume draft", exact: true }).click();
    });

  await page.locator("#admin-section-panel-vehicle .admin-vehicle-context select").first().selectOption("expense");
  await page.getByRole("button", { name: "Start general expense", exact: true }).click();
  await page.getByLabel("Expense name").fill("Acceptance tyre repair");
  await page.getByLabel("Date", { exact: true }).fill(today);
  await page.getByLabel("Provider / garage (optional)").fill("Acceptance Garage");
  await page.getByLabel("Odometer km (optional)").fill("55100");
  await page.getByLabel("Amount (₹)").fill("4000");
  await page.getByLabel("Description").fill("Tyre repair receipt");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save maintenance record", exact: true }).click(),
    "Maintenance expense saved.", "Maintenance general expense",
    async () => {
      await page.getByRole("button", { name: "Close and keep draft", exact: true }).click();
      await page.getByRole("button", { name: "Resume draft", exact: true }).click();
    });
  await page.getByRole("button", { name: "Change per-kilometre rate", exact: true }).click();
  await page.getByLabel("New rate (₹ per km)").fill("2.50");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save rate", exact: true }).click(),
    "Per-kilometre rate saved with effective-date history.", "Maintenance per-kilometre rate",
    async () => {
      await page.getByRole("button", { name: "Close and keep draft", exact: true }).click();
      await page.getByRole("button", { name: "Resume draft", exact: true }).click();
    });
  console.log("Maintenance visit, general expense and effective-date rate workflows submitted.");
  await page.getByRole("button", { name: "Driver", exact: true }).click();
  await page.getByLabel("Monthly Driver Target (₹)").fill("45000");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: "Save monthly target", exact: true }).click(),
    "Monthly Driver Target saved.", "Monthly Driver Target");

  await page.getByRole("button", { name: "Costs & EMI", exact: true }).click();
  const costsPanel = page.locator("#admin-section-panel-costs");
  await costsPanel.getByLabel("Amount (₹)").fill("12500");
  await costsPanel.getByLabel("What was this cost for?").fill("Pre-launch vehicle registration");
  await exerciseAdminRecordCommitFailure(page,
    () => costsPanel.getByRole("button", { name: "Add pre-business cost", exact: true }).click(),
    "Pre-business cost entry saved.", "Pre-business cost");

  await costsPanel.getByText("Pre-launch vehicle registration", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Driver", exact: true }).click();
  await page.getByLabel("Operational date").fill(today);
  await page.getByRole("button", { name: "Refresh calculation diagnostics", exact: true }).click();
  await page.getByRole("heading", { name: "Calculation diagnostics", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("list", { name: "Calculation source readiness" }).waitFor({ state: "visible", timeout: 30000 });
  await page.getByRole("list", { name: "Calculation source revisions" }).waitFor({ state: "visible" });
  await page.getByText("active-driving-days", { exact: true }).waitFor({ state: "visible" });
  await page.getByText("driver-target-achievement", { exact: true }).waitFor({ state: "visible" });
  await page.getByText("Affected calculations:", { exact: false }).first().waitFor({ state: "visible" });
  console.log("Admin calculation diagnostics rendered source readiness, active-day/target dependency states and source revisions.");
  console.log("Performance monthly Driver Target and multiple-entry pre-business cost Admin forms passed.");
  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("button", { name: "Performance", exact: true }).click();
  await page.getByRole("heading", { name: "Performance overview", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Refresh performance", exact: true }).click();
  try {
    await page.getByRole("heading", { name: "Lifetime breakeven & target position", exact: true }).waitFor({ state: "visible", timeout: 30000 });
  } catch (error) {
    console.log("Performance dashboard alert count:", await page.locator("[role=alert]").count());
    console.log("Performance dashboard status count:", await page.locator("[role=status]").count());
    console.log("Performance dashboard present:", (await page.locator(".performance-dashboard").count()) === 1);
    throw new Error("performance_dashboard_results_not_rendered");
  }
  await page.getByRole("heading", { name: "Monthly Driver Target", exact: true }).waitFor({ state: "visible" });
  await page.getByText("Fixed monthly surplus target above Full-Cost; active days do not prorate it", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("tab", { name: "Monthly roll-up", exact: true }).click();
  await page.getByRole("columnheader", { name: "Ledger cost subtotal", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("tab", { name: "Pre-business recovery", exact: true }).click();
  await page.getByText("Recovery window", { exact: false }).waitFor({ state: "visible" });
  await page.locator(".performance-provenance > summary").click();
  await page.locator(".performance-provenance").getByText("Calculation ID performance.calculation.v1", { exact: false }).waitFor({ state: "visible" });
  console.log("Performance dashboard browser acceptance passed: period and lifetime KPI, fixed monthly target, monthly roll-up, recovery and provenance rendered.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
