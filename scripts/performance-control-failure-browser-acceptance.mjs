import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const baseUrl = "http://127.0.0.1:4177";
const server = spawn("npm", ["run", "dev", "--", "--host", "127.0.0.1", "--port", "4177"], { stdio: "ignore", detached: true });
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { const response = await fetch(baseUrl); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error("performance_control_harness_server_not_ready");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto(baseUrl + "/scripts/performance-control-test-harness.html", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Performance overview", exact: true }).waitFor();
  const refresh = page.getByRole("button", { name: "Refresh performance", exact: true });
  await refresh.click();
  await page.getByText("Calculating from verified records…", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Calculating…", exact: true }).isDisabled(), true,
    "refresh must be disabled while the calculation is pending");
  assert.equal(await page.getByRole("button", { name: "Fail pending calculation" }).isEnabled(), true,
    "test failure control must be available while calculation is pending");
  await page.getByRole("button", { name: "Fail pending calculation" }).click();
  await page.getByRole("alert").filter({ hasText: "Controlled Performance calculation failure" }).waitFor();
  assert.equal(await refresh.isEnabled(), true, "refresh must recover after a calculation failure");
  assert.equal(await page.getByText("Ready to calculate", { exact: true }).count(), 0,
    "failure must be surfaced as an error rather than silently returning to the empty state");

  await refresh.click();
  await page.getByText("Calculating from verified records…", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Calculating…", exact: true }).isDisabled(), true,
    "retry must re-enter the pending/disabled state");
  await page.getByRole("button", { name: "Resolve pending calculation" }).click();
  await page.getByText("Lifetime breakeven & target position", { exact: true }).waitFor();
  assert.equal(await page.getByRole("alert").count(), 0, "successful retry must clear the prior calculation error");
  assert.equal(await refresh.isEnabled(), true, "refresh must be re-enabled after successful retry");
  assert.equal(await page.getByRole("tab", { name: "Daily details", exact: true }).getAttribute("aria-selected"), "true",
    "successful retry must render the normal Performance detail controls");
  assert.equal(await page.getByRole("button", { name: "Explain Period revenue", exact: true }).count(), 1,
    "successful retry must render actionable KPI drilldowns");
  console.log("Performance rendered pending, disabled, failure, retry and successful-recovery acceptance passed.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
