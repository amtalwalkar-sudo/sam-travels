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

  const chooseDate = page.getByLabel("Choose date");
  const addDays = (value, days) => {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  };
  const todayInIndia = () => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const part = type => parts.find(item => item.type === type)?.value ?? "";
    return part("year") + "-" + part("month") + "-" + part("day");
  };
  const initialSelectedDate = await chooseDate.inputValue();
  await page.getByRole("button", { name: "Previous day", exact: true }).click();
  assert.equal(await chooseDate.inputValue(), addDays(initialSelectedDate, -1),
    "Previous day must move the selected date back by exactly one calendar day");
  await page.getByRole("button", { name: "Next day", exact: true }).click();
  assert.equal(await chooseDate.inputValue(), initialSelectedDate,
    "Next day must restore the exact selected calendar date");
  await chooseDate.fill("2020-01-15");
  assert.equal(await chooseDate.inputValue(), "2020-01-15",
    "direct date selection must update the controlled selected date");
  await page.getByRole("button", { name: "Today", exact: true }).click();
  assert.equal(await chooseDate.inputValue(), todayInIndia(),
    "Today must select the current India calendar date");

  await page.getByRole("button", { name: "Week", exact: true }).click();
  await page.getByRole("heading", { name: "Week at a glance", exact: true }).waitFor();
  const selectedWeekDate = await chooseDate.inputValue();
  await page.getByRole("button", { name: "Next week", exact: true }).click();
  assert.equal(await chooseDate.inputValue(), addDays(selectedWeekDate, 7),
    "Next week must move the selected date forward by exactly seven calendar days");
  await page.getByRole("button", { name: "Previous week", exact: true }).click();
  assert.equal(await chooseDate.inputValue(), selectedWeekDate,
    "Previous week must restore the exact selected calendar date");
  assert.equal(await page.getByRole("button", { name: "Day", exact: true }).getAttribute("aria-pressed"), "false",
    "period navigation must retain Week selection after moving the range");
  console.log("Timeline rendered refresh pending/disabled, visible failure, retry/recovery, exact Day/Week date navigation and Today selection passed.");
} finally {
  if (browser) await browser.close();
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
}
