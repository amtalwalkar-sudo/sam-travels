import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const baseUrl = "http://127.0.0.1:4179";
const server = spawn("npm", ["run", "dev", "--", "--host", "127.0.0.1", "--port", "4179"], {
  stdio: "ignore", detached: true,
});
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { const response = await fetch(baseUrl); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error("timeline_control_harness_server_not_ready");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.goto(baseUrl + "/scripts/timeline-control-test-harness.html", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Timeline", exact: true }).waitFor();
  await page.getByText("No activity recorded for this day.", { exact: true }).waitFor();
  await page.evaluate(() => { window.__timelineMode = "defer"; });
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await refresh.click();
  await page.getByText("Refreshing activity · showing the last loaded records", { exact: true }).waitFor();
  assert.equal(await refresh.isDisabled(), true, "Timeline refresh must disable while its read is pending");
  await page.evaluate(() => window.__timelineReject?.(new Error("Controlled Timeline read failure")));
  await page.getByRole("alert").filter({ hasText: "Controlled Timeline read failure" }).waitFor();
  assert.equal(await refresh.isEnabled(), true, "Timeline refresh must recover after read failure");
  await page.evaluate(() => { window.__timelineMode = "defer"; });
  await refresh.click();
  await page.getByText("Refreshing activity · showing the last loaded records", { exact: true }).waitFor();
  await page.evaluate(() => window.__timelineResolve?.());
  await page.getByText("No activity recorded for this day.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("alert").count(), 0, "successful retry must clear Timeline read error");
  assert.equal(await refresh.isEnabled(), true, "Timeline refresh must re-enable after recovery");
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await page.getByRole("heading", { name: "Week at a glance", exact: true }).waitFor();
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await page.getByLabel("Choose date").waitFor();
  assert.equal(await page.getByRole("button", { name: "Day", exact: true }).getAttribute("aria-pressed"), "false",
    "period navigation must retain Week selection after moving the range");
  console.log("Timeline rendered refresh pending/disabled, visible failure, retry/recovery and period-control interaction passed.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
