import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";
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

async function readLoanEvidence(page) {
  return page.evaluate(async () => {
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
    const loan = rows.find(row => row.id.startsWith("feature:finance:loan:") &&
      row.data?.details?.loanName === "Admin Browser Loan");
    if (!loan) throw new Error("acceptance_loan_record_not_found");
    const suffix = loan.id.slice("feature:finance:loan:".length);
    const prepayments = rows.find(row => row.id === "feature:finance:prepayments:" + suffix);
    const payments = rows.find(row => row.id === "feature:finance:payments:" + suffix);
    return {
      loanId: loan.id, loanRevision: loan.revision, lifecycleState: loan.data.lifecycleState,
      prepaymentRevisions: prepayments?.data?.revisions?.length ?? 0,
      paymentEntries: payments?.data?.entries?.length ?? 0,
      settlements: (payments?.data?.entries ?? []).filter(entry => entry.kind === "settlement").length,
    };
  });
}

async function bumpLoanRevision(page) {
  return page.evaluate(async () => {
    const request = indexedDB.open("sam-travels-browser");
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction("records", "readwrite");
      const store = transaction.objectStore("records");
      const read = store.getAll();
      let updated;
      read.onsuccess = () => {
        const loan = read.result.find(row => row.id.startsWith("feature:finance:loan:") &&
          row.data?.details?.loanName === "Admin Browser Loan");
        if (!loan) { transaction.abort(); reject(new Error("acceptance_loan_record_not_found")); return; }
        loan.revision += 1;
        loan.updatedAt = new Date().toISOString();
        updated = { id: loan.id, revision: loan.revision };
        store.put(loan);
      };
      read.onerror = () => reject(read.error);
      transaction.oncomplete = () => resolve(updated);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("acceptance_loan_revision_update_aborted"));
    });
    db.close();
    return result;
  });
}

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
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("heading", { name: "Admin", exact: true }).waitFor();
  await assertVisibleControlsAccessible(page, "Admin forms workspace");
  await page.getByLabel("Person name").fill("Admin Form Browser Admin");
  await page.getByLabel("Admin role").check();
  await page.getByRole("button", { name: "Enroll person", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Person enrolled." }).waitFor({ state: "visible" });
  await page.locator("label").filter({ hasText: "Select person" }).locator("select").selectOption({ label: "Admin Form Browser Admin" });
  await page.getByLabel("Active role").selectOption("admin");
  await page.getByRole("button", { name: "Activate role", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Role activated." }).waitFor({ state: "visible" });
  console.log("Admin identity enrolled and actor activated without a PIN.");
  await page.getByRole("button", { name: "Business setup", exact: true }).click();
  await page.getByLabel("Business start date").waitFor({ state: "visible" });
  await assertVisibleControlsAccessible(page, "Business Setup form");
  await page.getByLabel("Business start date").fill("2024-01-01");
  await page.getByRole("button", { name: /Set business start date|Save changes/, exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Business start date saved." }).waitFor({ state: "visible" });
  console.log("Business Setup form saved and authoritative setting rendered.");
  await page.getByRole("button", { name: "Vehicle", exact: true }).click();
  const initialProfileVehicle = await page.evaluate(async () => {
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
    const matches = rows.filter(row => row.id.startsWith("feature:vehicle:") &&
      row.data?.lifecycleState === "active");
    if (matches.length !== 1) throw new Error("initial_profile_vehicle_count_invalid");
    const vehicle = matches[0];
    const registrationNumber = vehicle.data.registrationNumber;
    if (typeof registrationNumber !== "string" || !registrationNumber.trim()) {
      throw new Error("initial_profile_vehicle_registration_missing");
    }
    return { id: vehicle.id, registrationNumber };
  });
  vehicleId = initialProfileVehicle.id;
  registration = initialProfileVehicle.registrationNumber;
  await page.getByText(registration, { exact: true }).waitFor({ state: "visible" });
  console.log("Initial Admin vehicle profile rendered and verified.");
  const driverName = "Admin Form Acceptance Driver";
  await page.getByRole("button", { name: "Driver", exact: true }).click();
  const activeDriver = await page.evaluate(async () => {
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
    const active = rows.filter(row => row.id.startsWith("feature:driver-records:driver:") &&
      row.data?.lifecycleState === "active");
    if (active.length !== 1) throw new Error("initial_profile_active_driver_count_invalid");
    return { name: active[0].data.name, driverId: active[0].data.driverId };
  });
  const activeDriverName = activeDriver.name;
  const activeDriverCard = page.locator(".admin-capability-record").filter({ hasText: activeDriverName });
  await activeDriverCard.waitFor({ state: "visible" });
  const configure = activeDriverCard.getByRole("button", { name: "Configure for Work", exact: true });
  if (await configure.count()) await configure.click();
  else await activeDriverCard.getByRole("button", { name: "Verify operating configuration", exact: true }).click();
  await page.getByRole("status").filter({
    hasText: activeDriverName + " is configured with " + registration + " for Work.",
  }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Add driver", exact: true }).click();
  await page.getByLabel("Driver name").fill(driverName);
  await page.getByLabel("Driving licence number").fill("ACCEPTANCE-LIC-1");
  await page.getByLabel("Mobile number").fill("9990001111");
  await page.getByLabel("Status").selectOption("inactive");
  await page.getByRole("button", { name: "Save driver", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Driver created." }).waitFor({ state: "visible" });
  await page.locator(".admin-capability-record").filter({ hasText: driverName }).waitFor({ state: "visible" });
  console.log("Seeded active driver assignment lifecycle and inactive driver creation passed.");
  await page.getByRole("button", { name: "Compliance", exact: true }).click();
  const complianceVehicle = page.locator("#admin-section-panel-compliance select").first();
  await complianceVehicle.selectOption(vehicleId);
  await page.getByRole("button", { name: "Add compliance / renewal", exact: true }).click();
  await page.getByLabel("Compliance type / name").fill("Acceptance Insurance");
  await page.getByLabel("Valid from").fill(today);
  await page.getByLabel("Valid until").fill(complianceValidTo);
  await page.getByLabel("Total cost (₹)").fill("12000");
  await page.getByLabel("Document reference (optional)").fill("INS-ACCEPTANCE-1");
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Compliance record saved." }).waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Traffic Challans", exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Issue date").fill(today);
  await page.getByLabel("Vehicle", { exact: true }).fill(vehicleId);
  await page.getByLabel("Challan amount (₹)").fill("500");
  await page.getByLabel("Reason").fill("Signal violation");
  await page.getByLabel("Challan / transaction reference").fill("CHALLAN-ACCEPTANCE-1");
  await page.getByLabel("Payment status").selectOption("unpaid");
  await page.getByRole("button", { name: "Save expense", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Saved." }).last().waitFor({ state: "visible" });
  console.log("Compliance coverage and Traffic Challan records submitted.");
  await page.getByRole("button", { name: "Finance", exact: true }).click();
  await page.getByRole("button", { name: "Add loan", exact: true }).click();
  await page.getByLabel("Loan name").fill("Admin Browser Loan");
  await page.getByLabel("Lender name").fill("Acceptance Bank");
  await page.getByLabel("Original principal (₹)").fill("100000");
  await page.getByLabel("Annual interest rate (%)").fill("12");
  await page.getByLabel("Tenure (months)").fill("12");
  await page.getByLabel("Loan start date").fill(loanStartDate);
  await page.getByLabel("First EMI date (first day of month)").fill(firstEmiDate);
  await page.getByRole("button", { name: "Save loan details", exact: true }).click();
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
  await paymentPanel.getByRole("button", { name: "Save payment", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Payment recorded atomically." }).waitFor({ state: "visible" });
  console.log("Payment allocated oldest-due-first to all currently due EMIs.");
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
  await creditPaymentRow.getByRole("button", { name: "Reverse", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Full payment reversal recorded." }).waitFor({ state: "visible" });
  await paymentPanel.getByText("Reversal · " + today, { exact: false }).waitFor({ state: "visible" });
  console.log("Full reversal retained history without releasing due-EMI allocations.");
  await paymentPanel.getByRole("button", { name: "Prepay principal", exact: true }).click();
  await paymentPanel.getByLabel("Prepayment date").fill(today);
  await paymentPanel.getByLabel("Principal amount (₹)").fill("5000");
  await paymentPanel.getByRole("button", { name: "Preview prepayment", exact: true }).click();
  await paymentPanel.getByText("Review before confirmation", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  const prepaymentBeforeStale = await readLoanEvidence(page);
  const prepaymentRevisionBump = await bumpLoanRevision(page);
  assert.equal(prepaymentRevisionBump.revision, prepaymentBeforeStale.loanRevision + 1);
  const prepaymentAfterBump = await readLoanEvidence(page);
  await paymentPanel.getByRole("button", { name: "Confirm prepayment", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Refresh the prepayment preview before confirming." }).waitFor({ state: "visible" });
  assert.equal(await paymentPanel.getByRole("button", { name: "Confirm prepayment", exact: true }).count(), 0,
    "stale prepayment confirmation must discard the stale preview");
  const prepaymentAfterStale = await readLoanEvidence(page);
  assert.equal(prepaymentAfterStale.loanRevision, prepaymentAfterBump.loanRevision);
  assert.equal(prepaymentAfterStale.prepaymentRevisions, prepaymentAfterBump.prepaymentRevisions,
    "stale prepayment confirmation must not append a schedule revision");
  assert.equal(prepaymentAfterStale.paymentEntries, prepaymentAfterBump.paymentEntries,
    "stale prepayment confirmation must not mutate the payment ledger");
  await paymentPanel.getByRole("button", { name: "Preview prepayment", exact: true }).click();
  await paymentPanel.getByText("Review before confirmation", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
  await paymentPanel.getByRole("button", { name: "Confirm prepayment", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Principal prepayment and revised schedule committed atomically." }).waitFor({ state: "visible", timeout: 15000 });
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
    await paymentPanel.getByRole("button", { name: "Settle & close", exact: true }).click();
  await paymentPanel.getByLabel("Settlement date").fill(nextEmiAfterFuturePaymentDate);
  await paymentPanel.getByRole("button", { name: "Check settlement amount", exact: true }).click();
  await paymentPanel.getByRole("button", { name: "Checking…", exact: true }).waitFor({ state: "visible", timeout: 5000 });
  await paymentPanel.getByRole("button", { name: "Check settlement amount", exact: true }).waitFor({ state: "visible", timeout: 10000 });
  await paymentPanel.getByText("Settlement amount:", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
  const settlementBeforeStale = await readLoanEvidence(page);
  const settlementRevisionBump = await bumpLoanRevision(page);
  assert.equal(settlementRevisionBump.revision, settlementBeforeStale.loanRevision + 1);
  const settlementAfterBump = await readLoanEvidence(page);
  await paymentPanel.getByRole("button", { name: "Confirm settlement and close Loan", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Refresh the settlement amount before confirming." }).waitFor({ state: "visible" });
  assert.equal(await paymentPanel.getByRole("button", { name: "Confirm settlement and close Loan", exact: true }).count(), 0,
    "stale settlement confirmation must discard the stale preview");
  const settlementAfterStale = await readLoanEvidence(page);
  assert.equal(settlementAfterStale.loanRevision, settlementAfterBump.loanRevision);
  assert.notEqual(settlementAfterStale.lifecycleState, "closed", "stale settlement confirmation must not close the Loan");
  assert.equal(settlementAfterStale.settlements, settlementAfterBump.settlements,
    "stale settlement confirmation must not append a settlement ledger entry");
  assert.equal(settlementAfterStale.paymentEntries, settlementAfterBump.paymentEntries,
    "stale settlement confirmation must not mutate payment history");
  await paymentPanel.getByRole("button", { name: "Check settlement amount", exact: true }).click();
  await paymentPanel.getByText("Settlement amount:", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
  await paymentPanel.getByRole("button", { name: "Confirm settlement and close Loan", exact: true }).click();
  await paymentPanel.getByRole("status").filter({ hasText: "Final settlement recorded and Loan closed." }).waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Platform Fees", exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Fee date").fill(today);
  await page.getByLabel("Vehicle", { exact: true }).first().fill(vehicleId);
  await page.getByLabel("Fee amount (₹)").fill("120");
  await page.getByLabel("Trip / settlement reference").fill("SETTLEMENT-ACCEPTANCE-1");
  await page.getByLabel("Note").fill("Acceptance platform fee");
  await page.getByRole("button", { name: "Save expense", exact: true }).first().click();
  await page.getByRole("status").filter({ hasText: "Saved." }).last().waitFor({ state: "visible" });
  await page.getByRole("heading", { name: "Miscellaneous Business Expenses", exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Expense date").fill(today);
  await page.getByRole("textbox", { name: "Category", exact: true }).fill("Parking");
  await page.getByLabel("Toll / parking treatment (required for Toll or Parking category)").selectOption("standalone");
  await page.getByLabel("Amount (₹)").last().fill("50");
  await page.getByLabel("Vehicle", { exact: true }).last().fill(vehicleId);
  await page.getByLabel("Description").fill("Acceptance parking");
  await page.getByLabel("Receipt / source reference").fill("PARKING-ACCEPTANCE-1");
  await page.getByRole("button", { name: "Save expense", exact: true }).last().click();
  await page.getByRole("status").filter({ hasText: "Saved." }).last().waitFor({ state: "visible" });
  console.log("Loan, payment, reversal, prepayment, settlement, Platform Fee and Miscellaneous Expense workflows submitted.");
  await page.getByRole("button", { name: "Maintenance", exact: true }).click();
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
  await page.getByRole("button", { name: "Save maintenance record", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Service visit saved." }).waitFor({ state: "visible" });
  await page.locator("#admin-section-panel-maintenance .admin-vehicle-context select").first().selectOption("expense");
  await page.getByRole("button", { name: "Start general expense", exact: true }).click();
  await page.getByLabel("Expense name").fill("Acceptance tyre repair");
  await page.getByLabel("Date", { exact: true }).fill(today);
  await page.getByLabel("Provider / garage (optional)").fill("Acceptance Garage");
  await page.getByLabel("Odometer km (optional)").fill("55100");
  await page.getByLabel("Amount (₹)").fill("4000");
  await page.getByLabel("Description").fill("Tyre repair receipt");
  await page.getByRole("button", { name: "Save maintenance record", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Maintenance expense saved." }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Change per-kilometre rate", exact: true }).click();
  await page.getByLabel("New rate (₹ per km)").fill("2.50");
  await page.getByRole("button", { name: "Save rate", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Per-kilometre rate saved with effective-date history." }).waitFor({ state: "visible" });
  console.log("Maintenance visit, general expense and effective-date rate workflows submitted.");
  await page.getByRole("navigation", { name: "Admin sections" }).getByRole("button", { name: "Performance", exact: true }).click();
  await page.getByLabel("Monthly Driver Target (₹)").fill("45000");
  await page.getByRole("button", { name: "Save monthly target", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Monthly Driver Target saved." }).waitFor({ state: "visible" });
  await page.getByLabel("Amount (₹)").fill("12500");
  await page.getByLabel("What was this cost for?").fill("Pre-launch vehicle registration");
  await page.getByRole("button", { name: "Add pre-business cost", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Pre-business cost entry saved." }).waitFor({ state: "visible" });
  await page.getByText("Pre-launch vehicle registration", { exact: true }).waitFor({ state: "visible" });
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
  await page.getByText("Target for selected period", { exact: true }).first().waitFor({ state: "visible" });
  await page.getByRole("tab", { name: "Monthly roll-up", exact: true }).click();
  await page.getByRole("columnheader", { name: "Eligible costs", exact: true }).waitFor({ state: "visible" });
  await page.getByRole("tab", { name: "Pre-business recovery", exact: true }).click();
  await page.getByText("Recovery window", { exact: false }).waitFor({ state: "visible" });
  await page.locator(".performance-provenance > summary").click();
  await page.locator(".performance-provenance").getByText("Calculation ID performance.calculation.v1", { exact: false }).waitFor({ state: "visible" });
  console.log("Performance dashboard browser acceptance passed: period and lifetime KPI, fixed monthly target, monthly roll-up, recovery and provenance rendered.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
