import assert from "node:assert/strict";

/** Legacy test helper: assert the current workspace has no Admin person setup. */
export async function saveSingleAdminIdentity(page, _displayName) {
  assert.equal(await page.getByRole("region", { name: "Admin identity setup" }).count(), 0,
    "the single-operator workspace must not render Admin identity enrollment");
  assert.equal(await page.getByLabel("Admin name").count(), 0,
    "business actions must not require an Admin person name");
}

/** Reuse the single operating Vehicle and Driver; create setup records only when absent. */
export async function createSingleOperatorProfile(page, input = {}) {
  const readRecords = async () => page.evaluate(async () => {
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
  let records = await readRecords();
  let vehicles = records.filter(row => row.id.startsWith("feature:vehicle:") &&
    row.data?.lifecycleState === "active");
  const vehicleTrigger = page.getByRole("button", { name: "Vehicle", exact: true });
  if (await vehicleTrigger.getAttribute("aria-expanded") !== "true") await vehicleTrigger.click();
  if (vehicles.length === 0) {
    const registration = input.registration ?? "MH99AA0001";
    await page.getByLabel("Registration number").waitFor({ state: "visible", timeout: 10000 });
    await page.getByLabel("Registration number").fill(registration);
    await page.getByLabel("Make").fill(input.make ?? "Acceptance Motors");
    await page.getByLabel("Model").fill(input.model ?? "Single Operator Car");
    await page.getByLabel("Vehicle type").fill("Car");
    await page.getByLabel("Fuel type").selectOption(input.fuelType ?? "CNG");
    await page.getByLabel("Year of manufacture").fill(String(input.year ?? 2024));
    await page.getByLabel("Ownership").selectOption(input.ownership ?? "Owned");
    await page.getByLabel("Lifecycle status").selectOption("active");
    await page.getByRole("button", { name: "Create vehicle", exact: true }).click();
    await page.locator("#admin-section-panel-vehicle").getByText(registration, { exact: true }).waitFor({ state: "visible" });
    records = await readRecords();
    vehicles = records.filter(row => row.id.startsWith("feature:vehicle:") &&
      row.data?.lifecycleState === "active");
  }
  assert.equal(vehicles.length, 1, "exactly one active operating Vehicle must exist");
  const vehicle = vehicles[0];

  let drivers = records.filter(row => row.id.startsWith("feature:driver-records:driver:") &&
    row.data?.lifecycleState === "active");
  const driverTrigger = page.getByRole("button", { name: "Driver", exact: true });
  if (await driverTrigger.getAttribute("aria-expanded") !== "true") await driverTrigger.click();
  if (drivers.length === 0) {
    const driverName = input.driverName ?? "Single Operator Driver";
    await page.getByLabel("Driver name").waitFor({ state: "visible", timeout: 10000 });
    await page.getByLabel("Driver name").fill(driverName);
    await page.getByLabel("Driving licence number").fill(input.licenceNumber ?? "ACCEPTANCE-LIC-1");
    await page.getByLabel("Mobile number").fill(input.mobileNumber ?? "9990001111");
    await page.getByLabel("Status").selectOption("active");
    await page.getByRole("button", { name: "Save driver", exact: true }).click();
    await page.getByText("Driver created.", { exact: false }).waitFor({ state: "visible" });
    records = await readRecords();
    drivers = records.filter(row => row.id.startsWith("feature:driver-records:driver:") &&
      row.data?.lifecycleState === "active");
  }
  assert.equal(drivers.length, 1, "exactly one active operating Driver must exist");
  const driver = drivers[0];
  const selected = records.find(row => row.id === "work:selected-driver" && !row.deletedAt);
  const assignment = records.find(row =>
    row.id === "feature:driver-records:assignment:" + driver.data.driverId && !row.deletedAt);
  const link = records.find(row =>
    row.id === "identity:driver-person-link:" + driver.data.driverId && !row.deletedAt);
  const activeAssignments = assignment?.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  assert.equal(selected?.data?.driverId, driver.data.driverId, "Work Driver selection must be automatic");
  assert.equal(activeAssignments.length, 1, "exactly one active Driver–Vehicle assignment must be persisted");
  assert.equal(activeAssignments[0].vehicleId, vehicle.id, "the active assignment must use the only active Vehicle");
  assert.equal(link, undefined, "the Driver must not require a person identity link");
  assert.equal(await page.getByRole("button", { name: "Add driver", exact: true }).count(), 0,
    "the single-operator workspace must not offer additional Driver creation");
  assert.equal(await page.getByRole("button", { name: "Add vehicle", exact: true }).count(), 0,
    "the single-operator workspace must not offer additional Vehicle creation");
  return Object.freeze({
    vehicleId: vehicle.id,
    registration: vehicle.data.registrationNumber,
    driverId: driver.data.driverId,
    driverName: driver.data.name,
  });
}
