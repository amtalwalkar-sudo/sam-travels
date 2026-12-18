import { assertVisibleControlsAccessible, exerciseVisibleDisclosureControls } from "./assert-visible-controls.mjs";

export async function exercisePerformanceRangeAndInsightControls(page, period, businessStartDate, today) {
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
  await assertVisibleControlsAccessible(page, "Performance dashboard and range controls");

  const buttons = page.locator(".performance-number-action");
  const count = await buttons.count();
  if (count < 10) throw new Error("performance_insight_control_inventory_incomplete");
  for (let index = 0; index < count; index += 1) {
    await buttons.nth(index).click();
    const insight = page.locator(".performance-insight");
    await insight.locator("h4").waitFor();
    if (!(await insight.locator("h4").innerText()).trim() ||
        !(await insight.locator(".performance-formula").innerText()).trim()) {
      throw new Error("performance_insight_control_has_no_explanation:" + index);
    }
  }
  await assertVisibleControlsAccessible(page, "Performance KPI insight open");
  await exerciseVisibleDisclosureControls(page, "Performance KPI insight open");
}

export async function exercisePerformanceDailyTableControls(page) {
  const buttons = page.locator(".performance-table-number");
  for (let index = 0; index < await buttons.count(); index += 1) {
    await buttons.nth(index).click();
    await page.locator(".performance-insight .performance-formula").waitFor();
  }
  await assertVisibleControlsAccessible(page, "Performance daily table drilldown");
  await exerciseVisibleDisclosureControls(page, "Performance daily table drilldown");
}

export async function exercisePerformanceRecoveryTableControls(page) {
  const buttons = page.locator(".performance-table-number");
  for (let index = 0; index < await buttons.count(); index += 1) {
    await buttons.nth(index).click();
    await page.locator(".performance-insight .performance-formula").waitFor();
  }
  await assertVisibleControlsAccessible(page, "Performance recovery table drilldown");
  await exerciseVisibleDisclosureControls(page, "Performance recovery table drilldown");
}

export async function exercisePerformanceMonthlyTableControls(page) {
  const buttons = page.locator(".performance-table-number");
  for (let index = 0; index < await buttons.count(); index += 1) {
    await buttons.nth(index).click();
    await page.locator(".performance-insight .performance-formula").waitFor();
  }
  await assertVisibleControlsAccessible(page, "Performance monthly table drilldown");
  await exerciseVisibleDisclosureControls(page, "Performance monthly table drilldown");
}
