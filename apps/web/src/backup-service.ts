import { Capacitor } from "@capacitor/core";
import { DropboxBackupClient, DropboxOpaqueAccountClient, type DropboxIdentityProof } from "../../../packages/features/backup";
import { BrowserCredentialVault } from "./browser-secure-vault";
import { createCredentialVault } from "./secure-vault";
import type { CredentialVault } from "../../../packages/core/src/credentials";
import { NetworkGateway } from "../../../packages/core/src/network";

const accountGateway = new NetworkGateway();

export interface DropboxBackupSession {
  client: DropboxBackupClient;
  native: boolean;
  vault: CredentialVault;
  accountServiceUrl: string;
  lock(): void;
}

/** Public Dropbox OAuth client configuration; never a Dropbox password or secret. */
export const DROPBOX_CLIENT_ID = import.meta.env.VITE_DROPBOX_CLIENT_ID || "562zf2pfzsqx60x";
export const ACCOUNT_SERVICE_URL = import.meta.env.VITE_ACCOUNT_SERVICE_URL || "";

/** Create Dropbox integration with Android Keystore or a managed encrypted browser vault. */
export async function createDropboxBackupSession(configuration: {
  clientId?: string;
  redirectUri?: string;
  accountServiceUrl?: string;
} = {}): Promise<DropboxBackupSession> {
  const clientId = configuration.clientId?.trim() || DROPBOX_CLIENT_ID;
  const redirectUri = configuration.redirectUri?.trim() || defaultDropboxRedirectUri();
  const accountServiceUrl = configuration.accountServiceUrl?.trim() || ACCOUNT_SERVICE_URL.trim();
  if (!clientId || !redirectUri) throw new Error("dropbox_oauth_configuration_required");

  const vault = createCredentialVault();
  if (vault instanceof BrowserCredentialVault) {
    await vault.unlockAutomatically();
  }
  return {
    client: new DropboxBackupClient(vault, clientId, redirectUri, undefined, () => typeof navigator !== "undefined" && navigator.onLine),
    native: Capacitor.isNativePlatform(),
    vault,
    accountServiceUrl,
    lock: () => {
      if (vault instanceof BrowserCredentialVault) vault.lock();
    },
  };
}

/** Use the registered custom-scheme callback in Android and current PWA origin/path in browsers. */
export function defaultDropboxRedirectUri(): string {
  if (Capacitor.isNativePlatform()) return "samtravels://oauth";
  return typeof window === "undefined" ? "" : window.location.origin + window.location.pathname;
}


function accountServiceEndpoint(baseUrl: string, path: string): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("account_identity_service_url_invalid");
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new Error("account_identity_service_requires_https");
  }
  url.pathname = path;
  url.search = "";
  url.hash = "";
  return url.toString();
}

export async function requestDropboxIdentityChallenge(baseUrl: string): Promise<{ transactionId: string; nonce: string }> {
  if (!baseUrl.trim()) throw new Error("account_identity_service_not_configured");
  const response = await accountGateway.request(accountServiceEndpoint(baseUrl, "/identity/challenge"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    credentials: "omit",
  });
  if (!response.ok) throw new Error("account_identity_challenge_http_" + response.status);
  const result = await response.json() as { transactionId?: unknown; nonce?: unknown };
  if (typeof result.transactionId !== "string" || typeof result.nonce !== "string") {
    throw new Error("account_identity_challenge_invalid_response");
  }
  return { transactionId: result.transactionId, nonce: result.nonce };
}

export async function verifyDropboxIdentity(
  baseUrl: string,
  proof: DropboxIdentityProof,
): Promise<{ accountId: string; sessionToken: string; expiresAt: number; verifiedAt: string }> {
  if (!baseUrl.trim()) throw new Error("account_identity_service_not_configured");
  const response = await accountGateway.request(accountServiceEndpoint(baseUrl, "/identity/verify"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    credentials: "omit",
    body: JSON.stringify({ transactionId: proof.transactionId, idToken: proof.idToken }),
  });
  if (!response.ok) throw new Error("account_identity_verification_http_" + response.status);
  const result = await response.json() as { accountId?: unknown; sessionToken?: unknown; expiresAt?: unknown; verifiedAt?: unknown };
  if (typeof result.accountId !== "string" || !/^dbid:[A-Za-z0-9_-]{8,}$/.test(result.accountId) ||
      typeof result.sessionToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(result.sessionToken) ||
      typeof result.expiresAt !== "number" || result.expiresAt <= Date.now() ||
      typeof result.verifiedAt !== "string") {
    throw new Error("account_identity_verification_invalid_response");
  }
  return { accountId: result.accountId, sessionToken: result.sessionToken, expiresAt: result.expiresAt, verifiedAt: result.verifiedAt };
}


/** Enroll this installation using a per-device keypair held by the existing secure vault. */
export async function ensureAccountDevice(session: DropboxBackupSession): Promise<string> {
  const accountId = await session.vault.get("sam-travels.account.dropbox-id.v1");
  const storedSession = await session.vault.get("sam-travels.account.session.v1");
  if (!accountId || !storedSession) throw new Error("dropbox_account_session_missing");
  const identity = JSON.parse(storedSession) as { sessionToken?: unknown; expiresAt?: unknown };
  if (typeof identity.sessionToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(identity.sessionToken) ||
      typeof identity.expiresAt !== "number" || identity.expiresAt <= Date.now()) {
    throw new Error("dropbox_account_session_expired");
  }

  async function createDeviceKey(): Promise<string> {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const serializedPublicKey = JSON.stringify(publicJwk);
    await session.vault.set("sam-travels.account.device-public-key.v1:" + accountId, serializedPublicKey);
    await session.vault.set("sam-travels.account.device-private-key.v1:" + accountId, JSON.stringify(privateJwk));
    return serializedPublicKey;
  }

  let publicKey = await session.vault.get("sam-travels.account.device-public-key.v1:" + accountId);
  const privateKey = await session.vault.get("sam-travels.account.device-private-key.v1:" + accountId);
  if (!publicKey || !privateKey) publicKey = await createDeviceKey();

  async function registerDevice(key: string): Promise<{ response: Response; result: { deviceId?: unknown; error?: unknown } }> {
    const response = await accountGateway.request(accountServiceEndpoint(session.accountServiceUrl, "/devices/register"), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + identity.sessionToken },
      cache: "no-store",
      credentials: "omit",
      body: JSON.stringify({ publicKey: key, label: session.native ? "Android device" : "Browser device" }),
    });
    let result: { deviceId?: unknown; error?: unknown } = {};
    try { result = await response.json() as typeof result; } catch { /* handled below */ }
    return { response, result };
  }

  let registration = await registerDevice(publicKey);
  if (!registration.response.ok && registration.result.error === "device_revoked") {
    await session.vault.remove("sam-travels.account.device-public-key.v1:" + accountId);
    await session.vault.remove("sam-travels.account.device-private-key.v1:" + accountId);
    await session.vault.remove("sam-travels.account.device-id.v1:" + accountId);
    publicKey = await createDeviceKey();
    registration = await registerDevice(publicKey);
  }
  if (!registration.response.ok) {
    throw new Error(typeof registration.result.error === "string"
      ? registration.result.error : "account_device_registration_failed");
  }
  const result = registration.result;
  if (typeof result.deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(result.deviceId)) {
    throw new Error("account_device_registration_invalid_response");
  }
  await session.vault.set("sam-travels.account.device-id.v1:" + accountId, result.deviceId);
  return result.deviceId;
}

/** Build the pinned OPAQUE client inside the current Browser/Android WebView. */
export async function createDropboxOpaqueAccountClient(session: DropboxBackupSession): Promise<DropboxOpaqueAccountClient> {
  if (!session.accountServiceUrl) throw new Error("account_identity_service_not_configured");
  const accountId = await session.vault.get("sam-travels.account.dropbox-id.v1");
  const storedSession = await session.vault.get("sam-travels.account.session.v1");
  if (!accountId || !storedSession) throw new Error("dropbox_account_session_missing");
  const identity = JSON.parse(storedSession) as { sessionToken?: unknown; expiresAt?: unknown };
  if (typeof identity.sessionToken !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(identity.sessionToken) ||
      typeof identity.expiresAt !== "number" || identity.expiresAt <= Date.now()) {
    throw new Error("dropbox_account_session_expired");
  }
  const modulePath: string = "/opaque/opaque.js";
  const opaque = await import(/* @vite-ignore */ modulePath) as ConstructorParameters<typeof DropboxOpaqueAccountClient>[0] & {
    default: () => Promise<unknown>;
  };
  await opaque.default();
  return new DropboxOpaqueAccountClient(
    opaque, session.vault, accountId, identity.sessionToken, session.accountServiceUrl,
  );
}
