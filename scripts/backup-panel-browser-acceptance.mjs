import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { chromium } from "playwright";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";
import { installBackupPanelAcceptanceMocks } from "./backup-panel-browser-mocks.mjs";

const serverPort = await new Promise((resolve, reject) => {
  const probe = createNetServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    probe.close((error) => error ? reject(error) : resolve(address.port));
  });
});
const baseUrl = `http://127.0.0.1:${serverPort}`;
const envPath = ".env.local";
let previousEnvFile = null;
try { previousEnvFile = await readFile(envPath); } catch (error) {
  if (error?.code !== "ENOENT") throw error;
}
await writeFile(envPath, Buffer.concat([
  previousEnvFile ?? Buffer.alloc(0),
  Buffer.from("\nVITE_ACCOUNT_SERVICE_URL=https://account.example\n"),
]));
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", String(serverPort), "--strictPort"], {
  stdio: "ignore",
});
let browser;
async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error(`backup_panel_browser_server_exited:${server.exitCode ?? server.signalCode}`);
    }
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("backup_panel_browser_server_did_not_start");
}

try {
  await waitForServer();
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"], serviceWorkers: "block" });
  const page = await context.newPage();
  page.on("pageerror", error => console.log("[backup-acceptance] page error:", error.message));
  page.on("console", message => { if (message.type() === "error") console.log("[backup-acceptance] browser console error:", message.text()); });
  page.on("response", response => { if (response.status() >= 400) console.log("[backup-acceptance] HTTP response:", response.status(), response.url()); });
  page.on("requestfailed", request => console.log("[backup-acceptance] request failed:", request.url(), request.failure()?.errorText));

  const mocks = await installBackupPanelAcceptanceMocks(page, baseUrl);

  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator(".settings-panel").waitFor({ state: "visible" });
  await assertVisibleControlsAccessible(page, "Settings and Backup panel");
  assert.equal(await page.locator("button.network").count(), 0, "Backup settings must not expose an app-level Internet Access toggle");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await page.getByText("Recovery checkpoints refreshed.", { exact: true }).waitFor();
  const connect = page.getByRole("button", { name: "Connect Dropbox", exact: true });
  await connect.waitFor({ state: "visible" });

  await page.getByRole("button", { name: "Connect Dropbox", exact: true }).click();
  try {
    await page.waitForURL((url) => url.searchParams.has("code") && url.searchParams.has("state"), { waitUntil: "commit", timeout: 8000 });
  } catch {
    throw new Error("Dropbox authorization redirect did not start; BackupPanel message: " + await page.locator(".backup-message").innerText());
  }
  // OAuth returns through a full-page navigation, which resets the shell's
  // transient Settings-open state. Reopen Settings so BackupPanel mounts and
  // consumes the callback query before asserting the connection attempt.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator(".settings-panel").waitFor({ state: "visible" });
  await mocks.firstTokenStarted;
  await page.getByText("Completing Dropbox connection…", { exact: true }).waitFor();
  assert.equal(await page.locator(".backup-heading .pill.good").count(), 0,
    "Dropbox must not appear connected while token exchange is pending");
  mocks.releaseFirstToken();
  await page.getByRole("button", { name: "Connect Dropbox", exact: true }).waitFor({ state: "visible" });
  const failedConnectMessage = await page.locator(".backup-message").innerText();
  assert.ok(failedConnectMessage.length > 0,
    "failed Dropbox authorization must surface visible feedback");
  assert.equal(await page.locator(".backup-heading .pill.good").count(), 0,
    "failed OAuth exchange must leave Dropbox disconnected");

  await page.getByRole("button", { name: "Connect Dropbox", exact: true }).click();
  await page.waitForURL((url) => url.searchParams.has("code") && url.searchParams.has("state"), { waitUntil: "commit" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator(".settings-panel").waitFor({ state: "visible" });
  await page.waitForFunction(() => !window.location.search.includes("code="));
  await page.waitForFunction(() => document.querySelector(".backup-heading .pill.good")?.textContent?.includes("CONNECTED"));
  await page.getByText("Dropbox is connected; no backup files exist yet.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Set up account PIN", exact: true }).waitFor({ state: "visible" });
  await assertVisibleControlsAccessible(page, "Connected Dropbox backup controls");
  const backupButton = page.getByRole("button", { name: "Back up now", exact: true });
  assert.equal(await backupButton.isDisabled(), true, "backup must remain gated until the account PIN is set up");
  await page.getByLabel("New six-digit PIN", { exact: true }).fill("135790");
  await page.getByRole("button", { name: "Set up account PIN", exact: true }).click();
  await page.getByText("Account PIN created and account unlocked on this device.", { exact: true }).waitFor();
  await page.getByText("Previous browser", { exact: true }).waitFor();
  const previousDevice = page.locator(".backup-checkpoint").filter({ hasText: "Previous browser" });
  await previousDevice.getByRole("button", { name: "Revoke device", exact: true }).click();
  await page.getByText("Previous browser was revoked. Its account Worker session is blocked; Dropbox authorization, keys, and backup files already stored on that device cannot be remotely erased.", { exact: true }).waitFor();
  await page.getByLabel("Current PIN", { exact: true }).fill("135790");
  await page.getByLabel("New six-digit PIN", { exact: true }).fill("246810");
  await page.getByRole("button", { name: "Change PIN", exact: true }).click();
  await page.getByText("PIN changed. The account recovery key and encrypted backups are unchanged.", { exact: true }).waitFor();
  await page.getByLabel("Recovery new six-digit PIN", { exact: true }).fill("975310");
  await page.getByRole("button", { name: "Start PIN recovery", exact: true }).click();
  await page.getByText(/PIN recovery is pending\./).waitFor();
  await page.getByRole("button", { name: "Cancel recovery", exact: true }).click();
  await page.getByText("PIN recovery cancelled. Your existing PIN remains active.", { exact: true }).waitFor();
  assert.equal(await backupButton.isEnabled(), true, "backup must be enabled after account PIN setup");

  const connectionMessage = await page.locator(".backup-message").innerText();
  assert.equal(
    await page.locator(".backup-heading .pill.good").getByText("CONNECTED").count(),
    1,
    "retry after OAuth failure must connect successfully; panel message: " + connectionMessage,
  );
  await page.getByRole("button", { name: "Refresh history", exact: true }).click();
  await page.getByText("Dropbox is connected; no backup files exist yet.", { exact: true }).waitFor();
  const priorBackupMessage = await page.locator(".backup-message").innerText();
  await backupButton.click();
  await mocks.firstUploadStarted;
  assert.equal(await backupButton.isDisabled(), true, "backup action must enter a disabled pending state while the upload request is unresolved");
  assert.equal(await page.getByRole("button", { name: "Refresh history", exact: true }).isDisabled(), true,
    "other backup mutations must remain disabled while an upload is pending");
  mocks.releaseFirstUpload();
  await page.waitForFunction((previous) => {
    const message = document.querySelector(".backup-message")?.textContent?.trim() ?? "";
    return message.length > 0 && message !== previous;
  }, priorBackupMessage);
  assert.equal(mocks.state.uploadedBytes, undefined, "failed upload must not be reported as a completed backup");
  assert.equal(await backupButton.isEnabled(), true, "backup action must recover from a failed upload");
  const failedUploadMessage = await page.locator(".backup-message").innerText();
  assert.ok(failedUploadMessage.length > 0, "failed upload must surface feedback");
  await backupButton.click();
  await page.locator(".backup-select option").first().waitFor({ state: "attached" });
  assert.ok(mocks.state.uploadedBytes && mocks.state.uploadedBytes.length > 0, "retry must upload encrypted backup bytes");
  await page.getByLabel("Keep newest backups").fill("0");
  await page.getByRole("button", { name: "Apply retention", exact: true }).click();
  await page.getByText("Keep at least one backup.", { exact: true }).waitFor();
  await page.getByLabel("Keep newest backups").fill("1");
  await page.getByRole("button", { name: "Apply retention", exact: true }).click();
  await page.getByText(/Retention applied\./).waitFor();

  const restoreButton = page.getByRole("button", { name: "Restore selected backup", exact: true });
  assert.equal(await restoreButton.isEnabled(), false, "restore must remain disabled until explicit confirmation");
  await page.locator(".backup-confirm input").check();
  assert.equal(await restoreButton.isEnabled(), true);
  await restoreButton.click();
  await page.getByText("restored unverified", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Verify and discard checkpoint", exact: true }).click();
  await page.getByText("No pending recovery checkpoints.", { exact: true }).waitFor({ state: "visible" });
  await page.getByText("Restore checkpoint marked verified and discarded.", { exact: true }).waitFor({ state: "visible" });

  await page.locator(".backup-confirm input").check();
  await restoreButton.click();
  await page.getByText("restored unverified", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Roll back", exact: true }).click();
  await page.getByText("Previous local data restored from the recovery checkpoint.", { exact: true }).waitFor();
  await page.locator(".backup-checkpoint").filter({ hasText: "rollback complete" }).waitFor();

  // Simulate a replacement phone: erase this browser's local vault and sign in to
  // the same Dropbox account. The server-side OPAQUE registration and ARK persist.
  await page.addInitScript(pin => { window.__mockActivePin = pin; }, mocks.state.activePin);
  await page.evaluate(async () => {
    const databases = await indexedDB.databases();
    for (const database of databases) {
      if (!database.name) continue;
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(database.name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const stores = Array.from(db.objectStoreNames);
      if (stores.length) {
        await new Promise((resolve, reject) => {
          const transaction = db.transaction(stores, "readwrite");
          for (const store of stores) transaction.objectStore(store).clear();
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        });
      }
      db.close();
    }
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator(".settings-panel").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Connect Dropbox", exact: true }).click();
  await page.waitForURL(url => url.searchParams.has("code") && url.searchParams.has("state"), { waitUntil: "commit" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator(".settings-panel").waitFor({ state: "visible" });
  await page.waitForFunction(() => !window.location.search.includes("code="));
  await page.waitForFunction(() => document.querySelector(".backup-heading .pill.good")?.textContent?.includes("CONNECTED"));
  await page.getByLabel("Account PIN", { exact: true }).fill("246810");
  await page.getByRole("button", { name: "Unlock account", exact: true }).click();
  await page.getByText("Account unlocked on this device. The account key is protected in secure local storage.", { exact: true }).waitFor();
  assert.equal(await backupButton.isEnabled(), true, "a replacement device must unlock the same account key with the PIN");
  await page.getByRole("button", { name: "Refresh history", exact: true }).click();
  await page.locator(".backup-select option").first().waitFor({ state: "attached" });
  await page.locator(".backup-confirm input").check();
  await page.getByRole("button", { name: "Restore selected backup", exact: true }).click();
  await page.getByText("restored unverified", { exact: true }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "Verify and discard checkpoint", exact: true }).click();
  await page.getByText("Restore checkpoint marked verified and discarded.", { exact: true }).waitFor();
  const otherDevice = page.locator(".backup-checkpoint").filter({ has: page.getByRole("button", { name: "Revoke device", exact: true }) }).first();
  await otherDevice.getByRole("button", { name: "Revoke device", exact: true }).click();
  await page.getByText(/was revoked\. Its account Worker session is blocked/).waitFor();

  const disconnect = page.getByRole("button", { name: "Disconnect", exact: true });
  await disconnect.click();
  await mocks.firstRevokeStarted;
  assert.equal(await disconnect.isDisabled(), true,
    "Disconnect must disable while remote token revocation is pending");
  assert.equal(await page.locator(".backup-heading .pill.good").getByText("CONNECTED").count(), 1,
    "Dropbox must remain visibly connected until disconnect completes");
  mocks.releaseFirstRevoke();
  await page.getByText("Local Dropbox credentials cleared. Remote revocation was unavailable while offline.", { exact: true }).waitFor();
  assert.equal(await page.locator(".backup-heading .pill.good").count(), 0,
    "local Disconnect must complete even when remote token revocation is unavailable");
  await page.getByRole("button", { name: "Connect Dropbox", exact: true }).waitFor({ state: "visible" });

  console.log("BackupPanel acceptance passed: Dropbox connect retry, PIN setup/change/recovery cancellation, device enrollment/revocation, fresh-device PIN login and same-ARK restore, account-key-gated backup, and recovery checkpoint verification/rollback.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  if (previousEnvFile === null) await unlink(envPath).catch(() => {});
  else await writeFile(envPath, previousEnvFile);
}
