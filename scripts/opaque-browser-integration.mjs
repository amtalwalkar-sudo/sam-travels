import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const port = 8791;
const baseUrl = `http://127.0.0.1:${port}`;
const stateDir = process.env.OPAQUE_WRANGLER_STATE ?? "/tmp/opaque-do-state";
const cwd = fileURLToPath(new URL("../services/account/opaque-poc/", import.meta.url));
await mkdir(stateDir, { recursive: true });
let server;
function startServer() {
  server = spawn("npx", [
    "--yes", "wrangler@4", "dev", "--local", "--ip", "127.0.0.1",
    "--port", String(port), "--persist-to", stateDir, "--config", "wrangler.toml",
  ], { cwd, stdio: ["ignore", "pipe", "pipe"], env: process.env, detached: true });
  server.stderr.on("data", chunk => process.stderr.write(chunk));
  server.stdout.on("data", chunk => process.stdout.write(chunk));
}
async function waitStopped(timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl + "/health", { signal: AbortSignal.timeout(500) });
      if (response.ok) { await delay(200); continue; }
    } catch {}
    return;
  }
  throw new Error("Wrangler listener did not release port " + port);
}
async function stopServer() {
  if (!server) return;
  const child = server;
  if (child.exitCode === null) {
    try { process.kill(-child.pid, "SIGTERM"); } catch {}
    await Promise.race([
      new Promise(resolve => child.once("exit", resolve)),
      delay(10_000),
    ]);
    try { process.kill(-child.pid, "SIGKILL"); } catch {}
    if (child.exitCode === null) {
      await Promise.race([
        new Promise(resolve => child.once("exit", resolve)),
        delay(5_000),
      ]);
    }
  }
  await waitStopped();
  server = undefined;
}
async function waitReady() {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Wrangler exited before ready");
    try { if ((await fetch(baseUrl + "/health")).ok) return; } catch {}
    await delay(1_000);
  }
  throw new Error("Wrangler readiness timeout");
}
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
let page;
try {
  startServer();
  await waitReady();
  page = await context.newPage();
  await (await context.newCDPSession(page)).send("Network.setCacheDisabled", { cacheDisabled: true });
  page.on("pageerror", error => console.error("[browser pageerror]", error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") console.error("[browser console]", message.text()); });
  page.on("requestfailed", request => console.error("[browser requestfailed]", request.url(), request.failure()?.errorText));
  await page.goto(baseUrl + "/harness.html?account=restart-proof");
  await page.waitForFunction(() => Boolean(window.opaqueHarness), null, { timeout: 15_000 });
  const registered = await page.evaluate(() => window.opaqueHarness.register());
  if (!registered.registered) throw new Error("browser registration failed");

  // Restart the Worker process while retaining the Durable Object SQLite state.
  await stopServer();
  startServer();
  await waitReady();
  // Use a fresh tab/connection after restart while retaining browser-local client state.
  await page.close();
  page = await context.newPage();
  await (await context.newCDPSession(page)).send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.goto(baseUrl + "/harness.html?account=restart-proof");
  await page.waitForFunction(() => Boolean(window.opaqueHarness), null, { timeout: 15_000 });
  const login = await page.evaluate(() => window.opaqueHarness.login());
  if (!login.authenticated || !login.exportKeyMatches) throw new Error("restart persistence/export-key proof failed");
  const replay = await page.evaluate(() => window.opaqueHarness.replay());
  if (replay.status !== 409) throw new Error("replayed login completion was not rejected");

  await page.goto(baseUrl + "/harness.html?account=wrong-pin-proof");
  await page.evaluate(() => window.opaqueHarness.register());
  const wrongPin = await page.evaluate(() => window.opaqueHarness.login("123457"));
  if (wrongPin.error !== "wrong_pin") throw new Error("wrong PIN was not rejected");
  const correctPin = await page.evaluate(() => window.opaqueHarness.login("123456"));
  if (!correctPin.authenticated || !correctPin.exportKeyMatches) throw new Error("correct PIN failed after wrong PIN");

  await page.goto(baseUrl + "/harness.html?account=tamper-proof");
  await page.evaluate(() => window.opaqueHarness.register());
  const tampered = await page.evaluate(() => window.opaqueHarness.tamperedCompletion());
  if (tampered.status !== 400) throw new Error("altered login completion was not rejected");

  await page.goto(baseUrl + "/harness.html?account=concurrency-proof");
  await page.evaluate(() => window.opaqueHarness.register());
  const concurrent = await page.evaluate(() => window.opaqueHarness.concurrentCompletion());
  if (concurrent[0] !== 200 || concurrent[1] !== 409) throw new Error("concurrent completion was not single-use");

  await page.goto(baseUrl + "/harness.html?account=expiry-proof");
  await page.evaluate(() => window.opaqueHarness.register());
  const expired = await page.evaluate(() => window.opaqueHarness.expiredCompletion());
  if (expired.status !== 409) throw new Error("expired challenge was accepted");

  await page.goto(baseUrl + "/harness.html?account=rate-limit-proof");
  await page.evaluate(() => window.opaqueHarness.register());
  const rateLimited = await page.evaluate(() => window.opaqueHarness.rateLimit());
  if (rateLimited < 1) throw new Error("login rate limit did not activate");

  await page.goto(baseUrl + "/harness.html?account=account-isolation-proof");
  const isolated = await page.evaluate(() => window.opaqueHarness.login());
  if (isolated.status !== 404) throw new Error("account registration isolation failed");

  console.log(JSON.stringify({
    browserRegistration: "passed",
    durableObjectPersistenceAcrossWorkerRestart: "passed",
    browserLoginAndExportKeyAgreement: "passed",
    wrongPin: "passed",
    replayRejection: "passed",
    alteredMessageRejection: "passed",
    concurrentCompletion: "passed",
    challengeExpiry: "passed",
    rateLimit: "passed",
    accountIsolation: "passed",
  }));
} finally {
  await stopServer();
  await context.close();
  await browser.close();
}
