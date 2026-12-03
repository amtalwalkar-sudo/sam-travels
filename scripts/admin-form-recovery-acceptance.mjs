import { exerciseAdminRecordCommitFailure } from "./admin-production-failure-acceptance.mjs";

export async function reloadAdminSection(page, sectionName) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("button", { name: sectionName, exact: true }).click();
}

export async function waitForLabeledValue(page, labelText, expectedValue) {
  const field = page.getByLabel(labelText);
  await field.waitFor({ state: "visible" });
  await page.waitForFunction(({ labelText, expectedValue }) => {
    const label = Array.from(document.querySelectorAll("label"))
      .find(item => item.textContent?.includes(labelText));
    const field = label?.querySelector("input, select, textarea");
    return field?.value === expectedValue;
  }, { labelText, expectedValue });
}

export async function exerciseVehicleRecordCommitFailure(page) {
  const registration = "A15-ASSURANCE-INACTIVE";
  await page.getByRole("button", { name: "Add vehicle", exact: true }).click();
  await page.getByLabel("Registration number").fill(registration);
  await page.getByLabel("Make").fill("Assurance");
  await page.getByLabel("Model").fill("Test Vehicle");
  await page.getByLabel("Vehicle type").fill("Car");
  await page.getByLabel("Fuel type").selectOption("CNG");
  await page.getByLabel("Year of manufacture").fill("2020");
  await page.getByLabel("Ownership").selectOption("Owned");
  await page.getByLabel("Lifecycle status").selectOption("inactive");
  const card = page.locator(".admin-capability-record").filter({ hasText: registration });
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: /Create vehicle|Retry save/, exact: true }).click(),
    () => card.waitFor({ state: "visible" }), "Vehicle create",
    async () => {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.getByRole("button", { name: "Add vehicle", exact: true }).click();
      await page.getByRole("button", { name: "Retry save", exact: true }).waitFor({ state: "visible" });
    });
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Model").fill("Updated Test Vehicle");
  await exerciseAdminRecordCommitFailure(page,
    () => page.getByRole("button", { name: /Save vehicle|Retry save/, exact: true }).click(),
    () => card.getByText("Updated Test Vehicle", { exact: false }).waitFor({ state: "visible" }),
    "Vehicle edit",
    async () => {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await card.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByRole("button", { name: "Retry save", exact: true }).waitFor({ state: "visible" });
    });
  console.log("Vehicle create/edit failure recovery passed without changing the active operating vehicle.");
}
