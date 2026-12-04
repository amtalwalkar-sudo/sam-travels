import { exerciseAdminRecordCommitFailure } from "./admin-production-failure-acceptance.mjs";

export async function reloadAdminSection(page, sectionName) {
  // Remount the Business workspace to reload its durable pending form copy while
  // preserving the in-memory active-driver session used by business commands.
  await page.getByRole("button", { name: "Drive", exact: true }).click();
  await page.getByRole("button", { name: "Business", exact: true }).click();
  const section = page.getByRole("button", { name: sectionName, exact: true });
  await section.waitFor({ state: "visible" });
  if (await section.getAttribute("aria-expanded") !== "true") await section.click();
}

export async function waitForPendingExpenseForm(page) {
  await page.getByRole("button", { name: "Save expense", exact: true }).first()
    .waitFor({ state: "visible" });
  await page.waitForFunction(() => Array.from(document.querySelectorAll("form"))
    .filter(form => form.getClientRects().length > 0)
    .some(form => {
      const submit = form.querySelector('button[type="submit"]');
      const fields = Array.from(form.querySelectorAll("input, select, textarea"));
      return submit?.textContent?.trim() === "Save expense" && !submit.disabled &&
        fields.some(field => field.disabled) && form.textContent?.includes("Draft · pending");
    }));
}

export async function exerciseVehicleRecordCommitFailure(page) {
  const registration = "MH99ZZ9999";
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
