import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";

const baseUrl = "http://127.0.0.1:4173";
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

  // The selected primary destination must remain visibly and semantically
  // identifiable while navigating between every registered destination.
  const assertPrimaryDestinationSelected = async (label) => {
    const selected = page.locator(".bottom-navigation-item.active");
    if (await selected.count() !== 1) throw new Error("primary_navigation_must_have_exactly_one_selected_destination");
    const button = page.getByRole("button", { name: label, exact: true });
    const state = await button.evaluate(element => ({
      current: element.getAttribute("aria-current"),
      active: element.classList.contains("active"),
      background: getComputedStyle(element).backgroundColor,
      color: getComputedStyle(element).color,
    }));
    if (state.current !== "page" || !state.active || state.background === "rgba(0, 0, 0, 0)" || state.color === "rgb(137, 150, 158)") {
      throw new Error(label + "_primary_destination_not_visibly_selected: " + JSON.stringify(state));
    }
    console.log("Primary destination visibly selected:", label);
  };

  await assertPrimaryDestinationSelected("Drive");
  for (const destination of ["Timeline", "Performance", "Business"]) {
    await page.getByRole("button", { name: destination, exact: true }).click();
    await assertPrimaryDestinationSelected(destination);
  }

  const settingsTrigger = page.getByRole("button", { name: "Settings", exact: true });
  await settingsTrigger.click();
  const settingsState = await settingsTrigger.evaluate(element => ({
    expanded: element.getAttribute("aria-expanded"),
    active: element.classList.contains("active"),
    background: getComputedStyle(element).backgroundColor,
    color: getComputedStyle(element).color,
  }));
  if (settingsState.expanded !== "true" || !settingsState.active ||
      settingsState.background === "rgb(255, 255, 255)" || settingsState.color === "rgb(53, 86, 106)") {
    throw new Error("Settings_open_state_not_visibly_selected: " + JSON.stringify(settingsState));
  }
  await page.getByRole("complementary", { name: "Application settings" }).waitFor({ state: "visible" });
  console.log("Settings visibly selected while its panel is open.");
  await settingsTrigger.click();
  if (await settingsTrigger.getAttribute("aria-expanded") !== "false" ||
      await settingsTrigger.evaluate(element => element.classList.contains("active"))) {
    throw new Error("Settings_selection_not_cleared_when_panel_closes");
  }
  await assertPrimaryDestinationSelected("Business");

  await page.getByRole("button", { name: "Business", exact: true }).click();
  await page.getByRole("heading", { name: "Business", exact: true }).waitFor();

  const sections = [
    { id: "vehicle", label: "Vehicle", markers: [
      "Business-wide settings are owned by Business Settings",
      "Registration, ownership and vehicle-specific records belong to this Vehicle",
      "Record actual service visits and itemised costs",
    ] },
    { id: "driver", label: "Driver", markers: [
      "The single active Driver is used automatically for Work",
      "Correct submitted fare, toll and parking values",
    ] },
    { id: "compliance", label: "Compliance", markers: ["Expiry warning is 15 calendar days"] },
    { id: "costs", label: "Costs & EMI", markers: ["Platform Fees", "Add each cost incurred before the actual business start date separately"] },
  ];
  for (const section of sections) {
    const trigger = page.getByRole("button", { name: section.label, exact: true });
    await trigger.click();
    if (await trigger.getAttribute("aria-expanded") !== "true") throw new Error(section.label + "_section_did_not_expand");
    const panel = page.locator("#admin-section-panel-" + section.id);
    await panel.waitFor({ state: "visible" });
    await assertVisibleControlsAccessible(page, "Admin " + section.label);
    for (const marker of section.markers) {
      await panel.getByText(marker, { exact: false }).waitFor({ state: "visible", timeout: 10000 });
    }
    const expandedCount = await page.locator('[aria-expanded="true"]').count();
    if (expandedCount !== 1) throw new Error("admin_shell_single_expanded_section_contract_failed");
    console.log("Admin section rendered:", section.label);
  }

  if (await page.getByRole("region", { name: "Admin identity setup" }).count() !== 0 ||
      await page.getByLabel("Admin name").count() !== 0) {
    throw new Error("obsolete_admin_identity_setup_is_still_visible");
  }
  console.log("Business workspace renders without an Admin identity or person enrollment.");

  // Revisit every Admin section at a narrow Android-sized viewport and verify
  // page-level fit, label association and keyboard focusability of visible fields.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const section of sections) {
    await page.getByRole("button", { name: section.label, exact: true }).click();
    const panel = page.locator("#admin-section-panel-" + section.id);
    await panel.waitFor({ state: "visible" });
    const audit = await page.evaluate(() => {
      const controls = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")]
        .filter(element => element.getClientRects().length > 0 && !element.disabled);
      const unlabelled = controls.filter(element =>
        !(element.labels?.length) && !element.getAttribute("aria-label") && !element.getAttribute("aria-labelledby")
      ).map(element => element.outerHTML.slice(0, 160));
      const first = controls[0];
      first?.focus();
      return {
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        unlabelled,
        firstControlFocusable: !first || document.activeElement === first,
      };
    });
    if (audit.documentWidth > audit.viewportWidth + 1) {
      throw new Error(section.label + "_mobile_horizontal_overflow: " + JSON.stringify(audit));
    }
    if (audit.unlabelled.length) {
      throw new Error(section.label + "_unlabelled_form_controls: " + JSON.stringify(audit.unlabelled));
    }
    if (!audit.firstControlFocusable) throw new Error(section.label + "_keyboard_focus_failed");
  }
  console.log("Admin form conformance passed at 390px: no page overflow, all visible controls labelled and keyboard-focusable.");

  // A clean browser profile proves blank Vehicle and Driver rows enter their
  // owning shared forms directly, without an intermediate setup button.
  const firstTimeContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const firstTimePage = await firstTimeContext.newPage();
    await firstTimePage.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await firstTimePage.getByText("Local workspace ready", { exact: true }).waitFor({ timeout: 30000 });
    await firstTimePage.getByRole("button", { name: "Business", exact: true }).click();
    await firstTimePage.getByRole("button", { name: "Vehicle", exact: true }).click();
    await firstTimePage.getByLabel("Registration number").waitFor({ state: "visible", timeout: 15000 });
    await firstTimePage.getByRole("button", { name: "Cancel", exact: true }).waitFor({ state: "visible" });
    await firstTimePage.getByRole("button", { name: "Cancel", exact: true }).click();
    await firstTimePage.getByRole("button", { name: "Driver", exact: true }).click();
    await firstTimePage.getByLabel("Driver name").waitFor({ state: "visible", timeout: 15000 });
    await firstTimePage.getByRole("button", { name: "Cancel", exact: true }).waitFor({ state: "visible" });
    console.log("Blank Vehicle and Driver rows open directly into their first-time forms.");
  } finally {
    await firstTimeContext.close();
  }
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
