import assert from "node:assert/strict";

/** Create or reuse the one Admin identity without exposing manual role/link selection. */
export async function saveSingleAdminIdentity(page, displayName) {
  const panel = page.getByRole("region", { name: "Admin identity setup" });
  const nameInput = panel.getByLabel("Admin name");
  if (await nameInput.count()) {
    await nameInput.fill(displayName);
    await panel.getByRole("button", { name: "Save Admin name", exact: true }).click();
    await panel.getByRole("status").filter({ hasText: "Admin identity saved." }).waitFor({ state: "visible" });
  } else {
    await panel.getByText(displayName, { exact: false }).waitFor({ state: "visible" });
  }
}

/** Enter the single active Vehicle and Driver and assert the app pairs them automatically. */
export async function createSingleOperatorProfile(page, input) {
  const registration = input.registration ?? "MH99AA0001";
  const driverName = input.driverName ?? "Single Operator Driver";
  await page.getByRole("button", { name: "Vehicle", exact: true }).click();
  await page.getByRole("button", { name: "Add vehicle", exact: true }).click();
  await page.getByLabel("Registration number").fill(registration);
  await page.getByLabel("Make").fill(input.make ?? "Acceptance Motors");
  await page.getByLabel("Model").fill(input.model ?? "Single Operator Car");
  await page.getByLabel("Vehicle type").fill("Car");
  await page.getByLabel("Fuel type").selectOption(input.fuelType ?? "CNG");
  await page.getByLabel("Year of manufacture").fill(String(input.year ?? 2024));
  await page.getByLabel("Ownership").selectOption(input.ownership ?? "Owned");
  await page.getByLabel("Lifecycle status").selectOption("active");
  await page.getByRole("button", { name: "Create vehicle", exact: true }).click();
  await page.getByText(registration, { exact: true }).waitFor({ state: "visible" });

  await page.getByRole("button", { name: "Driver", exact: true }).click();
  await page.getByRole("button", { name: "Add driver", exact: true }).click();
  await page.getByLabel("Driver name").fill(driverName);
  await page.getByLabel("Driving licence number").fill(input.licenceNumber ?? "ACCEPTANCE-LIC-1");
  await page.getByLabel("Mobile number").fill(input.mobileNumber ?? "9990001111");
  await page.getByLabel("Status").selectOption("active");
  await page.getByRole("button", { name: "Save driver", exact: true }).click();
  await page.getByText("Automatically configured for Work", { exact: false }).waitFor({ state: "visible" });

  const records = await page.evaluate(async () => {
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
  const vehicle = records.find(row => row.id === "feature:vehicle:" + registration &&
    row.data?.lifecycleState === "active");
  const driver = records.find(row => row.id.startsWith("feature:driver-records:driver:") &&
    row.data?.name === driverName && row.data?.lifecycleState === "active");
  const selected = records.find(row => row.id === "work:selected-driver" && !row.deletedAt);
  const assignment = driver && records.find(row =>
    row.id === "feature:driver-records:assignment:" + driver.data.driverId && !row.deletedAt);
  const link = driver && records.find(row =>
    row.id === "identity:driver-person-link:" + driver.data.driverId && !row.deletedAt);
  const person = link && records.find(row =>
    row.id === "identity:person:" + link.data.personId && !row.deletedAt);
  const activeAssignments = assignment?.data?.assignments?.filter(item => !item.unassignedAt) ?? [];
  assert.ok(vehicle, "the user-entered Vehicle must be persisted");
  assert.ok(driver, "the user-entered Driver must be persisted");
  assert.equal(selected?.data?.driverId, driver.data.driverId, "Work Driver selection must be automatic");
  assert.equal(activeAssignments.length, 1, "exactly one active Driver–Vehicle assignment must be persisted");
  assert.equal(activeAssignments[0].vehicleId, vehicle.id, "the active assignment must use the only active Vehicle");
  assert.ok(person?.data?.roles?.includes("admin"), "the Admin identity must remain an Admin");
  assert.ok(person?.data?.roles?.includes("driver"), "the same person must automatically receive Driver role");
  return Object.freeze({
    vehicleId: vehicle.id, registration, driverId: driver.data.driverId,
    driverName, personId: person.data.personId,
  });
}
