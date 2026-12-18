import assert from "node:assert/strict";

/** Install deterministic Dropbox, OPAQUE and account-service fakes for rendered BackupPanel acceptance. */
export async function installBackupPanelAcceptanceMocks(page, baseUrl) {
  const state = {
    uploadedBytes: undefined,
    uploadedPath: undefined,
    accountPinRegistered: false,
    activePin: "",
    accountDevices: [{ deviceId: "22222222-2222-4222-8222-222222222222", label: "Previous browser", status: "active", createdAt: Date.now() - 86_400_000, lastSeenAt: Date.now() - 3_600_000 }],
    currentDeviceId: "11111111-1111-4111-8111-111111111111",
    secondDeviceId: "66666666-6666-4666-8666-666666666666",
    deviceIdsByPublicKey: new Map(),
    accountArk: "K".repeat(43),
    failedUploadAttemptsRemaining: 3,
    tokenAttempts: 0,
    revokeAttempts: 0,
    revokeFailuresRemaining: 3,
  };
  let releaseFirstToken;
  let signalFirstTokenStarted;
  const firstTokenStarted = new Promise(resolve => { signalFirstTokenStarted = resolve; });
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

  await page.route("**/opaque/opaque.js*", async route => {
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
      let deviceId = state.deviceIdsByPublicKey.get(registration.publicKey);
      if (!deviceId) {
        deviceId = state.deviceIdsByPublicKey.size === 0 ? state.currentDeviceId : state.secondDeviceId;
        state.deviceIdsByPublicKey.set(registration.publicKey, deviceId);
        state.accountDevices.push({ deviceId, label: registration.label, status: "active", createdAt: Date.now(), lastSeenAt: Date.now() });
      }
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ deviceId }) });
      return;
    }
    if (url.pathname === "/devices/list") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ devices: state.accountDevices }) });
      return;
    }
    if (url.pathname === "/devices/revoke") {
      const input = JSON.parse(route.request().postData() || "{}");
      state.accountDevices = state.accountDevices.map(device => device.deviceId === input.deviceId ? { ...device, status: "revoked", revokedAt: Date.now() } : device);
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ revoked: true, alreadyRevoked: false }) });
      return;
    }
    if (url.pathname === "/opaque/status") {
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ registered: state.accountPinRegistered }) });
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
      state.activePin = String(input.registrationRecord || "").replace(/^record:/, "");
      state.accountPinRegistered = true;
      await page.evaluate(pin => { window.__mockActivePin = pin; }, state.activePin);
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ registered: true }) });
      return;
    }
    if (url.pathname === "/opaque/pin-change/finish") {
      const input = JSON.parse(route.request().postData() || "{}");
      state.activePin = String(input.registrationRecord || "").replace(/^record:/, "");
      await page.evaluate(pin => { window.__mockActivePin = pin; }, state.activePin);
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
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ accountRecoveryKey: state.accountArk }) });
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
      state.activePin = String(input.registrationRecord || "").replace(/^record:/, "");
      await page.evaluate(pin => { window.__mockActivePin = pin; }, state.activePin);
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
      state.tokenAttempts += 1;
      if (state.tokenAttempts === 1) {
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
      const entries = state.uploadedBytes && state.uploadedPath ? [{
        ".tag": "file",
        name: state.uploadedPath.split("/").at(-1),
        path_display: state.uploadedPath,
        server_modified: "2026-11-18T00:00:00Z",
        size: state.uploadedBytes.length,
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
      state.revokeAttempts += 1;
      if (state.revokeFailuresRemaining > 0) {
        state.revokeFailuresRemaining -= 1;
        if (state.revokeAttempts === 1) {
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
      if (state.failedUploadAttemptsRemaining > 0) {
        state.failedUploadAttemptsRemaining -= 1;
        if (!releaseFirstUpload) {
          signalFirstUploadStarted();
          await new Promise(resolve => { releaseFirstUpload = resolve; });
        }
        await route.fulfill({ status: 503, headers: corsHeaders, contentType: "application/json", body: JSON.stringify({ error_summary: "mock_upload_temporarily_unavailable" }) });
        return;
      }
      const args = JSON.parse(request.headers()["dropbox-api-arg"]);
      state.uploadedPath = args.path;
      state.uploadedBytes = request.postDataBuffer();
      await route.fulfill({ status: 200, headers: corsHeaders, contentType: "application/json", body: "{}" });
      return;
    }
    if (url.pathname === "/2/files/download" && state.uploadedBytes) {
      await route.fulfill({
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/octet-stream" },
        body: state.uploadedBytes,
      });
      return;
    }
    await route.fulfill({ status: 404, headers: corsHeaders, body: "mock_backup_not_found" });
  });


  return {
    state,
    firstTokenStarted,
    firstRevokeStarted,
    firstUploadStarted,
    releaseFirstToken: () => releaseFirstToken?.(),
    releaseFirstRevoke: () => releaseFirstRevoke?.(),
    releaseFirstUpload: () => releaseFirstUpload?.(),
  };
}
