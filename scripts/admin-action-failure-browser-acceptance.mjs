import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const baseUrl = "http://127.0.0.1:4178";
const server = spawn("npm", ["run", "dev", "--", "--host", "127.0.0.1", "--port", "4178"], {
  stdio: "ignore", detached: true,
});
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { const response = await fetch(baseUrl); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error("admin_action_harness_server_not_ready");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto(baseUrl + "/scripts/admin-action-failure-test-harness.html", { waitUntil: "domcontentloaded" });
  const form = page.locator("form.admin-capability-form");
  await form.getByLabel("Fee date").waitFor({ state: "visible" });
  const save = form.getByRole("button", { name: "Save expense", exact: true });
  assert.equal(await save.isEnabled(), true, "valid Admin action must be enabled");
  await save.click();
  await page.getByRole("button", { name: "Saving…", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Saving…", exact: true }).isDisabled(), true,
    "the action must disable while its persistence attempt is pending");
  await page.waitForTimeout(50);
  await form.evaluate(element => element.requestSubmit());
  await page.waitForTimeout(50);
  assert.equal(await page.evaluate(() => window.__adminSaveAttempts), 1,
    "a second programmatic/keyboard form submit while pending must not dispatch a duplicate command");
  await page.getByRole("status").filter({ hasText: "Controlled Admin persistence failure" }).waitFor();
  assert.equal(await save.isEnabled(), true, "failed persistence must re-enable the same action for retry");
  assert.equal(await page.evaluate(() => window.__adminDurableCommits), 0,
    "failed persistence must not report a durable commit");
  await save.click();
  await page.getByRole("status").filter({ hasText: "Saved." }).waitFor();
  assert.equal(await page.evaluate(() => window.__adminSaveAttempts), 2,
    "retry must make exactly one new submission attempt");
  assert.equal(await page.evaluate(() => window.__adminDurableCommits), 1,
    "successful retry must produce exactly one durable commit");
  console.log("Admin rendered persistence failure, pending duplicate-submit prevention and successful retry passed.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
