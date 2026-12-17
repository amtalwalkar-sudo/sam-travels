import { Capacitor } from "@capacitor/core";
import { DropboxBackupClient, type DropboxIdentityProof } from "../../../packages/features/backup";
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
declare const __ACCOUNT_SERVICE_URL__: string;
export const ACCOUNT_SERVICE_URL = typeof __ACCOUNT_SERVICE_URL__ !== "undefined"
  ? __ACCOUNT_SERVICE_URL__
  : import.meta.env.VITE_ACCOUNT_SERVICE_URL || "";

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
): Promise<{ accountId: string; verifiedAt: string }> {
  if (!baseUrl.trim()) throw new Error("account_identity_service_not_configured");
  const response = await accountGateway.request(accountServiceEndpoint(baseUrl, "/identity/verify"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    credentials: "omit",
    body: JSON.stringify({ transactionId: proof.transactionId, idToken: proof.idToken }),
  });
  if (!response.ok) throw new Error("account_identity_verification_http_" + response.status);
  const result = await response.json() as { accountId?: unknown; verifiedAt?: unknown };
  if (typeof result.accountId !== "string" || !result.accountId.startsWith("dbid:") ||
      typeof result.verifiedAt !== "string") {
    throw new Error("account_identity_verification_invalid_response");
  }
  return { accountId: result.accountId, verifiedAt: result.verifiedAt };
}
