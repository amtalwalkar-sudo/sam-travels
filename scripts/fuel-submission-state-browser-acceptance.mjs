import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
const baseUrl = "http://127.0.0.1:4180";
const server = spawn("npm", ["run", "dev", "--", "--host", "127.0.0.1", "--port", "4180"], { stdio: "ignore", detached: true });
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { const response = await fetch(baseUrl); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error("fuel_submission_harness_server_not_ready");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto(baseUrl + "/scripts/fuel-submission-state-test-harness.html", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "＋ Fuel entry", exact: true }).click();
  const panel = page.locator(".fuel-entry-panel");
  await panel.getByRole("heading", { name: "Fuel Entry", exact: true }).waitFor();
  await panel.getByLabel("Odometer (km)").fill("1000");
  await panel.getByLabel("Price per kg (₹)").fill("80");
  await panel.getByLabel("Amount paid (₹)").fill("800");
  const submit = panel.getByRole("button", { name: "Submit fuel purchase", exact: true });
  await submit.click();
  const saving = panel.getByRole("button", { name: "Saving…", exact: true });
  await saving.waitFor();
  assert.equal(await saving.isDisabled(), true, "Fuel submit must be disabled while the purchase commit is pending");
  await panel.locator("form").evaluate(form => form.requestSubmit());
  await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => window.__fuelSubmitAttempts), 1,
    "a second programmatic/keyboard form submit while pending must not dispatch a duplicate Fuel purchase");
  await panel.getByRole("status").filter({ hasText: "Controlled Fuel persistence failure" }).waitFor();
  assert.equal(await submit.isEnabled(), true, "failed Fuel persistence must leave the form retryable");
  assert.equal(await page.evaluate(() => window.__fuelDurableCommits), 0,
    "failed Fuel persistence must not report a durable purchase");
  await submit.click();
  await panel.getByRole("status").filter({ hasText: "Fuel purchase saved." }).waitFor();
  assert.equal(await page.evaluate(() => window.__fuelSubmitAttempts), 2,
    "Fuel retry must make exactly one additional submission attempt");
  assert.equal(await page.evaluate(() => window.__fuelDurableCommits), 1,
    "successful Fuel retry must commit exactly once");
  console.log("Fuel rendered pending/disabled, failure feedback, retry and exactly-once successful submission passed.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
