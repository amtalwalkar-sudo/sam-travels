export { exerciseWorkTripEntryPaths } from "./work-trip-entry-acceptance.mjs";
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
