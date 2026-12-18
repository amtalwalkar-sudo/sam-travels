import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { chromium } from "playwright";
import { assertVisibleControlsAccessible } from "./assert-visible-controls.mjs";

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
let uploadedBytes;
let uploadedPath;
let accountPinRegistered = false;
let activePin = "";
let accountDevices = [{ deviceId: "22222222-2222-4222-8222-222222222222", label: "Previous browser", status: "active", createdAt: Date.now() - 86_400_000, lastSeenAt: Date.now() - 3_600_000 }];
const currentDeviceId = "11111111-1111-4111-8111-111111111111";
const secondDeviceId = "66666666-6666-4666-8666-666666666666";
const deviceIdsByPublicKey = new Map();
const accountArk = "K".repeat(43);
let failedUploadAttemptsRemaining = 3;
let tokenAttempts = 0;
let releaseFirstToken;
let signalFirstTokenStarted;
const firstTokenStarted = new Promise(resolve => { signalFirstTokenStarted = resolve; });
let revokeAttempts = 0;
let revokeFailuresRemaining = 3;
let releaseFirstRevoke;
let signalFirstRevokeStarted;
const firstRevokeStarted = new Promise(resolve => { signalFirstRevokeStarted = resolve; });
let releaseFirstUpload;
let signalFirstUploadStarted;
const firstUploadStarted = new Promise(resolve => { signalFirstUploadStarted = resolve; });
const corsHeaders = {
  "access-control-allow-origin": baseUrl,
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, dropbox-api-arg, dropbox-api-result",
};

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
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  page.on("pageerror", error => console.log("[backup-acceptance] page error:", error.message));
  page.on("console", message => { if (message.type() === "error") console.log("[backup-acceptance] browser console error:", message.text()); });

  await page.route("**/opaque/opaque.js", async route => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: `
        window.__mockActivePin = window.__mockActivePin || "";
        window.__mockPendingPin = "";
        export default async function initialize() { return true; }
        export function startClientRegistration({ password }) {
          return { clientRegistrationState: password, registrationRequest: "register:" + password };
        }
        export function finishClientRegistration({ clientRegistrationState }) {
          window.__mockPendingPin = clientRegistrationState;
          return { registrationRecord: "record:" + clientRegistrationState, exportKey: "export:" + clientRegistrationState };
        }
        export function startClientLogin({ password }) {
          return { clientLoginState: password, startLoginRequest: "login:" + password };
        }
        export function finishClientLogin({ clientLoginState }) {
          if (clientLoginState !== window.__mockActivePin) return null;
          return { finishLoginRequest: "finish:" + clientLoginState, exportKey: "export:" + clientLoginState };
        }
      `,
    });
  });

  await page.route("https://account.example/**", async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    const url = new URL(route.request().url());
    if (url.pathname === "/identity/challenge") {
      await route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": baseUrl, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" },
        contentType: "application/json",
        body: JSON.stringify({
          transactionId: "123e4567-e89b-42d3-a456-426614174000",
          nonce: "browser-acceptance-server-nonce-12345678901234567890",
        }),
      });
      return;
    }
    if (url.pathname === "/identity/verify") {
      const proof = JSON.parse(route.request().postData() || "{}");
      assert.equal(proof.transactionId, "123e4567-e89b-42d3-a456-426614174000");
      assert.equal(proof.idToken, "mock-dropbox-id-token");
      await route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": baseUrl, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" },
        contentType: "application/json",
        body: JSON.stringify({
          accountId: "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc",
          sessionToken: "A".repeat(43),
          expiresAt: Date.now() + 15 * 60 * 1000,
          verifiedAt: new Date().toISOString(),
        }),
      });
      return;
    }
    if (url.pathname === "/devices/register") {
      const registration = JSON.parse(route.request().postData() || "{}");
      const publicKey = JSON.parse(registration.publicKey || "{}");
      assert.equal(publicKey.kty, "EC");
      assert.equal(publicKey.crv, "P-256");
      let deviceId = deviceIdsByPublicKey.get(registration.publicKey);
      if (!deviceId) {
        deviceId = deviceIdsByPublicKey.size === 0 ? currentDeviceId : secondDeviceId;
        deviceIdsByPublicKey.set(registration.publicKey, deviceId);
        accountDevices.push({ deviceId, label: registration.label, status: "active", createdAt: Date.now(), lastSeenAt: Date.now() });
      }
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ deviceId }) });
      return;
    }
    if (url.pathname === "/devices/list") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ devices: accountDevices }) });
      return;
    }
    if (url.pathname === "/devices/revoke") {
      const input = JSON.parse(route.request().postData() || "{}");
      accountDevices = accountDevices.map(device => device.deviceId === input.deviceId ? { ...device, status: "revoked", revokedAt: Date.now() } : device);
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ revoked: true, alreadyRevoked: false }) });
      return;
    }
    if (url.pathname === "/opaque/status") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ registered: accountPinRegistered }) });
      return;
    }
    if (url.pathname === "/opaque/registration/start" || url.pathname === "/opaque/pin-change/start" || url.pathname === "/pin/recovery/start") {
      await route.fulfill({
        status: 200, headers: corsHeaders, contentType: "application/json",
        body: JSON.stringify({
          challengeId: "33333333-3333-4333-8333-333333333333",
          recoveryId: "44444444-4444-4444-8444-444444444444",
          registrationResponse: "mock-registration-response",
          cooldownEndsAt: Date.now() + 24 * 60 * 60 * 1000,
        }),
      });
      return;
    }
    if (url.pathname === "/opaque/registration/finish") {
      const input = JSON.parse(route.request().postData() || "{}");
      activePin = String(input.registrationRecord || "").replace(/^record:/, "");
      accountPinRegistered = true;
      await page.evaluate(pin => { window.__mockActivePin = pin; }, activePin);
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ registered: true }) });
      return;
    }
    if (url.pathname === "/opaque/pin-change/finish") {
      const input = JSON.parse(route.request().postData() || "{}");
      activePin = String(input.registrationRecord || "").replace(/^record:/, "");
      await page.evaluate(pin => { window.__mockActivePin = pin; }, activePin);
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ changed: true }) });
      return;
    }
    if (url.pathname === "/opaque/login/start") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ challengeId: "55555555-5555-4555-8555-555555555555", loginResponse: "mock-login-response" }) });
      return;
    }
    if (url.pathname === "/opaque/login/finish") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ authenticated: true, authorizationGrant: "G".repeat(43), pinChangeGrant: "P".repeat(43) }) });
      return;
    }
    if (url.pathname === "/account-key/access") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ accountRecoveryKey: accountArk }) });
      return;
    }
    if (url.pathname === "/pin/recovery/status") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ status: "none" }) });
      return;
    }
    if (url.pathname === "/pin/recovery/cancel") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ cancelled: true }) });
      return;
    }
    if (url.pathname === "/pin/recovery/complete") {
      const input = JSON.parse(route.request().postData() || "{}");
      activePin = String(input.registrationRecord || "").replace(/^record:/, "");
      await page.evaluate(pin => { window.__mockActivePin = pin; }, activePin);
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ recovered: true }) });
      return;
    }
    await route.fulfill({ status: 404, body: "unmocked_account_service" });
  });

  await page.route("https://www.dropbox.com/oauth2/authorize**", async (route) => {
    const authorization = new URL(route.request().url());
    const redirect = new URL(authorization.searchParams.get("redirect_uri"));
    redirect.searchParams.set("code", "sam-travels-test-code");
    redirect.searchParams.set("state", authorization.searchParams.get("state"));
    await route.fulfill({ status: 302, headers: { location: redirect.toString() } });
  });

  await page.route("https://api.dropboxapi.com/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (url.pathname === "/oauth2/token") {
      tokenAttempts += 1;
      if (tokenAttempts === 1) {
        signalFirstTokenStarted();
        await new Promise(resolve => { releaseFirstToken = resolve; });
        await route.fulfill({
          status: 503, headers: corsHeaders, contentType: "application/json",
          body: JSON.stringify({ error: "temporarily_unavailable" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: "application/json",
        body: JSON.stringify({
          access_token: "mock-access-token",
          refresh_token: "mock-refresh-token",
          expires_in: 3600,
          token_type: "bearer",
          id_token: "mock-dropbox-id-token",
        }),
      });
      return;
    }
    if (url.pathname === "/2/files/create_folder_v2") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: "{}" });
      return;
    }
    if (url.pathname === "/2/files/list_folder" || url.pathname === "/2/files/list_folder/continue") {
      const entries = uploadedBytes && uploadedPath ? [{
        ".tag": "file",
        name: uploadedPath.split("/").at(-1),
        path_display: uploadedPath,
        server_modified: "2026-11-18T00:00:00Z",
        size: uploadedBytes.length,
      }] : [];
      await route.fulfill({
        status: 200,
        headers: corsHeaders,
        contentType: "application/json",
        body: JSON.stringify({ entries, has_more: false, cursor: "mock-cursor" }),
      });
      return;
    }
    if (url.pathname === "/2/files/delete_v2") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: "{}" });
      return;
    }
    if (url.pathname === "/2/auth/token/revoke") {
      revokeAttempts += 1;
      if (revokeFailuresRemaining > 0) {
        revokeFailuresRemaining -= 1;
        if (revokeAttempts === 1) {
          signalFirstRevokeStarted();
          await new Promise(resolve => { releaseFirstRevoke = resolve; });
        }
        await route.fulfill({
          status: 503, headers: corsHeaders, contentType: "application/json",
          body: JSON.stringify({ error: "mock_revocation_temporarily_unavailable" }),
        });
        return;
      }
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: "{}" });
      return;
    }
    await route.fulfill({ status: 404, headers: corsHeaders, body: "unmocked_dropbox_api" });
  });

  await page.route("https://content.dropboxapi.com/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (url.pathname === "/2/files/upload") {
      if (failedUploadAttemptsRemaining > 0) {
        failedUploadAttemptsRemaining -= 1;
        if (!releaseFirstUpload) {
          signalFirstUploadStarted();
          await new Promise(resolve => { releaseFirstUpload = resolve; });
        }
        await route.fulfill({ status: 503, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ error_summary: "mock_upload_temporarily_unavailable" }) });
        return;
      }
      const args = JSON.parse(request.headers()["dropbox-api-arg"]);
      uploadedPath = args.path;
      uploadedBytes = request.postDataBuffer();
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: "{}" });
      return;
    }
    if (url.pathname === "/2/files/download" && uploadedBytes) {
      await route.fulfill({
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/octet-stream" },
        body: uploadedBytes,
      });
      return;
    }
    await route.fulfill({ status: 404, headers: corsHeaders, body: "mock_backup_not_found" });
  });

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
  await firstTokenStarted;
  await page.getByText("Completing Dropbox connection…", { exact: true }).waitFor();
  assert.equal(await page.locator(".backup-heading .pill.good").count(), 0,
    "Dropbox must not appear connected while token exchange is pending");
  releaseFirstToken();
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
  await firstUploadStarted;
  assert.equal(await backupButton.isDisabled(), true, "backup action must enter a disabled pending state while the upload request is unresolved");
  assert.equal(await page.getByRole("button", { name: "Refresh history", exact: true }).isDisabled(), true,
    "other backup mutations must remain disabled while an upload is pending");
  releaseFirstUpload();
  await page.waitForFunction((previous) => {
    const message = document.querySelector(".backup-message")?.textContent?.trim() ?? "";
    return message.length > 0 && message !== previous;
  }, priorBackupMessage);
  assert.equal(uploadedBytes, undefined, "failed upload must not be reported as a completed backup");
  assert.equal(await backupButton.isEnabled(), true, "backup action must recover from a failed upload");
  const failedUploadMessage = await page.locator(".backup-message").innerText();
  assert.ok(failedUploadMessage.length > 0, "failed upload must surface feedback");
  await backupButton.click();
  await page.locator(".backup-select option").first().waitFor({ state: "attached" });
  assert.ok(uploadedBytes && uploadedBytes.length > 0, "retry must upload encrypted backup bytes");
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
  await page.addInitScript(pin => { window.__mockActivePin = pin; }, activePin);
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
  await firstRevokeStarted;
  assert.equal(await disconnect.isDisabled(), true,
    "Disconnect must disable while remote token revocation is pending");
  assert.equal(await page.locator(".backup-heading .pill.good").getByText("CONNECTED").count(), 1,
    "Dropbox must remain visibly connected until disconnect completes");
  releaseFirstRevoke();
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
