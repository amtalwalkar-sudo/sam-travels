import { DropboxOpaqueAccountClient } from "../../../packages/features/backup/opaque-account-client";
import { createCredentialVault } from "./secure-vault";

type OpaqueClient = {
  default: () => Promise<unknown>;
  startClientRegistration(input: { password: string }): { clientRegistrationState: string; registrationRequest: string };
  finishClientRegistration(input: { clientRegistrationState: string; registrationResponse: string; password: string }): { registrationRecord: string; exportKey: string };
  startClientLogin(input: { password: string }): { clientLoginState: string; startLoginRequest: string };
  finishClientLogin(input: { clientLoginState: string; loginResponse: string; password: string }): { finishLoginRequest: string; exportKey: string } | null;
};
const ACCOUNT_ID = "dbid:AndroidWorkerAcceptance01";
const EXPORT_FINGERPRINT = "sam-travels.android-worker-proof.export-fingerprint.v1";
const ARK_FINGERPRINT = "sam-travels.android-worker-proof.ark-fingerprint.v1";
let opaquePromise: Promise<OpaqueClient> | undefined;
async function loadPinnedOpaqueClient(): Promise<OpaqueClient> {
  opaquePromise ??= (async () => {
    const modulePath: string = "/opaque/opaque.js";
    const client = await import(/* @vite-ignore */ modulePath) as OpaqueClient;
    await client.default();
    return client;
  })();
  return opaquePromise;
}
function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function jsonPart(value: unknown): string { return b64url(new TextEncoder().encode(JSON.stringify(value))); }
async function fingerprint(value: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? "account_worker_request_failed");
  return body as T;
}
async function verifiedSession(workerUrl: string, jwksFixtureUrl: string): Promise<{ accountId: string; sessionToken: string }> {
  const base = workerUrl.replace(/\/$/, "");
  const challenge = await readJson<{ transactionId: string; nonce: string }>(await fetch(base + "/identity/challenge", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  }));
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"],
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const published = await fetch(jwksFixtureUrl, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(publicJwk),
  });
  if (!published.ok) throw new Error("android_worker_jwks_fixture_unavailable");
  const now = Math.floor(Date.now() / 1000);
  const header = jsonPart({ alg: "RS256", typ: "JWT", kid: "android-worker-test-key" });
  const payload = jsonPart({ iss: "https://www.dropbox.com", aud: "android-worker-e2e-client",
    sub: ACCOUNT_ID, exp: now + 300, iat: now, nonce: challenge.nonce });
  const input = header + "." + payload;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(input));
  const idToken = input + "." + b64url(new Uint8Array(signature));
  return readJson(await fetch(base + "/identity/verify", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ transactionId: challenge.transactionId, idToken }),
  }));
}
export function createOpaqueAndroidWebViewProof() {
  return {
    async register(pin: string, workerUrl: string, jwksFixtureUrl: string) {
      if (!/^\d{6}$/.test(pin) || !workerUrl.startsWith("http://10.0.2.2:") || !jwksFixtureUrl.startsWith("http://10.0.2.2:"))
        throw new Error("invalid_android_worker_proof_input");
      const [opaque, identity] = await Promise.all([loadPinnedOpaqueClient(), verifiedSession(workerUrl, jwksFixtureUrl)]);
      if (identity.accountId !== ACCOUNT_ID) throw new Error("account_identity_not_server_verified");
      const vault = createCredentialVault();
      const client = new DropboxOpaqueAccountClient(opaque, vault, identity.accountId, identity.sessionToken, workerUrl);
      await client.registerPin(pin);
      const exportKey = await client.getStoredExportKey();
      const ark = await client.getStoredAccountRecoveryKey();
      if (!exportKey || !ark) throw new Error("secure_vault_account_material_missing");
      await vault.set(EXPORT_FINGERPRINT, await fingerprint(exportKey));
      await vault.set(ARK_FINGERPRINT, await fingerprint(ark));
      let wrongPinRejected = false;
      try { await client.loginPin("000000"); }
      catch (error) { wrongPinRejected = error instanceof Error && error.message === "account_pin_incorrect"; }
      if (!wrongPinRejected) throw new Error("account_worker_wrong_pin_was_not_rejected");
      return { registered: true, secureVaultWrite: true, wrongPinRejected };
    },
    async login(pin: string, workerUrl: string, jwksFixtureUrl: string) {
      if (!/^\d{6}$/.test(pin) || !workerUrl.startsWith("http://10.0.2.2:") || !jwksFixtureUrl.startsWith("http://10.0.2.2:"))
        throw new Error("invalid_android_worker_proof_input");
      const [opaque, identity] = await Promise.all([loadPinnedOpaqueClient(), verifiedSession(workerUrl, jwksFixtureUrl)]);
      const vault = createCredentialVault();
      const client = new DropboxOpaqueAccountClient(opaque, vault, identity.accountId, identity.sessionToken, workerUrl);
      const exportKey = await client.loginPin(pin);
      const ark = await client.getStoredAccountRecoveryKey();
      const expectedExport = await vault.get(EXPORT_FINGERPRINT);
      const expectedArk = await vault.get(ARK_FINGERPRINT);
      return {
        authenticated: true,
        storedExportKeyMatches: !!expectedExport && expectedExport === await fingerprint(exportKey),
        storedArkMatches: !!ark && !!expectedArk && expectedArk === await fingerprint(ark),
      };
    },
    async clear() {
      const vault = createCredentialVault();
      await vault.remove(EXPORT_FINGERPRINT);
      await vault.remove(ARK_FINGERPRINT);
      await vault.remove("sam-travels.opaque.export-key.v1:" + ACCOUNT_ID);
      await vault.remove("sam-travels.account.recovery-key.v1:" + ACCOUNT_ID);
    },
  };
}
declare global {
  interface Window {
    __opaqueAndroidProofBuild?: boolean;
    __opaqueAndroidWebViewProof?: ReturnType<typeof createOpaqueAndroidWebViewProof>;
  }
}
