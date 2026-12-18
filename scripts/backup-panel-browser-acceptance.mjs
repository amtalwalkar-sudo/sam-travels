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
  const connectionMessage = await page.locator(".backup-message").innerText();
  assert.equal(
    await page.locator(".backup-heading .pill.good").getByText("CONNECTED").count(),
    1,
    "retry after OAuth failure must connect successfully; panel message: " + connectionMessage,
  );
  await page.getByRole("button", { name: "Refresh history", exact: true }).click();
  await page.getByText("Dropbox is connected; no backup files exist yet.", { exact: true }).waitFor();
  const backupButton = page.getByRole("button", { name: "Back up now", exact: true });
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

  await page.getByRole("button", { name: "Show recovery key for another device", exact: true }).click();
  const recoveryKey = await page.locator(".backup-recovery-key textarea").inputValue();
  assert.ok(recoveryKey.length >= 24, "recovery key must be available for cross-device restore");
  await page.getByRole("button", { name: "Copy recovery key", exact: true }).click();
  await page.getByText("Recovery key copied.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), recoveryKey);
  await page.getByRole("textbox", { name: "Recovery key (only needed when restoring on another device)" }).fill(recoveryKey);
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

  console.log("BackupPanel acceptance passed: Connect pending/failure/retry, Disconnect pending with remote-revocation failure and successful local sign-out fallback, encrypted backup upload/download, retention, recovery-key copy, restore verification and rollback.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  if (previousEnvFile === null) await unlink(envPath).catch(() => {});
  else await writeFile(envPath, previousEnvFile);
}
