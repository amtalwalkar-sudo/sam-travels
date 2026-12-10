import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const baseUrl = "http://127.0.0.1:4173/?d04-shell-test=1";
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], { detached: true, stdio: "ignore" });
let browser;
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { if ((await fetch(baseUrl)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.equal(ready, true, "Vite did not become ready");
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  const consoleErrors = [];
  page.on("pageerror", error => errors.push(error.stack ?? error.message));
  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("requestfailed", request => consoleErrors.push(`Request failed: ${request.url()} — ${request.failure()?.errorText ?? "unknown"}`));

  async function openHash(hash, expected) {
    await page.goto(baseUrl + hash, { waitUntil: "domcontentloaded" });
    const shell = page.locator('[data-d04-ready="true"]');
    try {
      await page.waitForFunction(() =>
        !!document.querySelector('[data-d04-ready="true"]') ||
        !!document.querySelector(".application-startup-failure[role='alert']") ||
        !!document.querySelector("main[role='alert']"),
        { timeout: 30000 },
      );
    } catch (error) {
      const body = (await page.locator("body").innerText().catch(() => "")).trim();
      assert.fail(`Timed out mounting D-04 shell for ${hash} (expected ${expected}). URL: ${page.url()}. Visible page: ${body}\nUncaught errors: ${errors.join("\n")}\nConsole/network errors: ${consoleErrors.join("\n")}\nCause: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!(await shell.count())) {
      const body = (await page.locator("body").innerText()).trim();
      assert.fail("Real App did not mount the D-04 replacement shell. Visible page: " + body +
        "\nUncaught errors: " + errors.join("\n") +
        "\nConsole/network errors: " + consoleErrors.join("\n"));
    }
    await shell.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForFunction(() => {
      const content = document.querySelector("[data-d04-primary-content]");
      return !!content && content.textContent.trim().length > 0;
    }, { timeout: 30000 });
    assert.equal(await shell.getAttribute("data-d04-active-screen"), expected);
    assert.equal(await page.locator("[data-d04-nav]").count(), 4);
    for (const screen of ["Drive", "Timeline", "Performance", "Admin"]) {
      assert.equal(await page.locator(`[data-d04-nav="${screen}"]`).count(), 1);
    }
    assert.equal(await page.locator(`[data-d04-nav="${expected}"]`).getAttribute("aria-current"), "page");
    return (await page.locator("[data-d04-primary-content]").innerText()).trim();
  }

  const drive = await openHash("#drive", "Drive");
  await page.locator('[data-d04-nav="Timeline"]').click();
  await page.waitForFunction(() => document.querySelector('[data-d04-ready="true"]')?.getAttribute("data-d04-active-screen") === "Timeline");
  const navigatedTimeline = (await page.locator("[data-d04-primary-content]").innerText()).trim();
  assert.notEqual(drive, navigatedTimeline, "navigation interaction did not replace real primary screen content");

  const timeline = await openHash("#timeline", "Timeline");
  const performance = await openHash("#performance", "Performance");
  const admin = await openHash("#admin", "Admin");
  assert.notEqual(drive, timeline, "Drive and Timeline content were identical");
  assert.notEqual(timeline, performance, "Timeline and Performance content were identical");
  assert.notEqual(performance, admin, "Performance and Admin content were identical");

  await page.locator("[data-d04-settings-trigger]").click();
  const settings = page.locator("[data-d04-settings]");
  await settings.waitFor({ state: "visible" });
  assert.ok((await settings.innerText()).trim().length > 0, "BackupPanel settings content was not passed");
  await openHash("#not-a-screen", "Drive");
  assert.deepEqual(errors, [], "browser reported uncaught application errors");
  console.log("D-04 real App shell integration passed.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
