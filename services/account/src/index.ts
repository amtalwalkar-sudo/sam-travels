export interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  transaction<T>(callback: (txn: DurableObjectStorage) => Promise<T>): Promise<T>;
}
export interface DurableObjectState {
  storage: DurableObjectStorage;
}
export interface DurableObjectId {}
export interface DurableObjectStub {
  fetch(request: Request): Promise<Response>;
}
export interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

import type { AccountKeyVaultConfig } from "./account-key-vault";
import wasmModule from "./opaque_bg.wasm";
// @ts-expect-error Generated from the pinned Serenity Kit revision by the OPAQUE build step.
import initializeOpaque, * as opaque from "./opaque.js";

const opaqueInitialized = initializeOpaque(wasmModule);

export type AccountIdentityEnv = AccountKeyVaultConfig & {
  DROPBOX_CLIENT_ID: string;
  ALLOWED_ORIGINS: string;
  ACCOUNT_STATE: DurableObjectNamespace;
  OPAQUE_SERVER_SETUP?: string;
};

type ChallengeRecord = { nonce: string; expiresAt: number; consumed: boolean };
type SessionRecord = { accountId: string; expiresAt: number };
type OpaqueLoginChallenge = { serverLoginState: string; expiresAt: number };
type OpaqueRateWindow = { startedAt: number; count: number };
type OidcHeader = { alg?: unknown; kid?: unknown; typ?: unknown };
type OidcClaims = {
  iss?: unknown;
  sub?: unknown;
  aud?: unknown;
  exp?: unknown;
  iat?: unknown;
  nbf?: unknown;
  nonce?: unknown;
};
type DropboxJwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
type Jwks = { keys?: DropboxJwk[] };

const DROPBOX_ISSUER = "https://www.dropbox.com";
const DROPBOX_JWKS = "https://www.dropbox.com/.well-known/jwks";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_TOKEN_LENGTH = 16_384;
const ACCOUNT_SESSION_TTL_MS = 15 * 60 * 1000;

function json(body: unknown, status: number, origin: string, allowed: boolean): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Pragma": "no-cache",
    "Vary": "Origin",
  });
  if (allowed && origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function base64UrlBytes(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("oidc_invalid_encoding");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function decodeJsonPart<T>(value: string): T {
  const bytes = base64UrlBytes(value);
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as T;
}

function randomBase64Url(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function challengeObject(env: AccountIdentityEnv, transactionId: string): Promise<DurableObjectStub> {
  return env.ACCOUNT_STATE.get(env.ACCOUNT_STATE.idFromName("identity-challenge:" + transactionId));
}

async function readChallenge(env: AccountIdentityEnv, transactionId: string): Promise<ChallengeRecord | undefined> {
  const stub = await challengeObject(env, transactionId);
  const response = await stub.fetch(new Request("https://account-state/read"));
  if (!response.ok) return undefined;
  return response.json() as Promise<ChallengeRecord>;
}

async function consumeChallenge(env: AccountIdentityEnv, transactionId: string, nonce: string): Promise<boolean> {
  const stub = await challengeObject(env, transactionId);
  const response = await stub.fetch(new Request("https://account-state/consume", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nonce }),
  }));
  return response.ok;
}

async function verifyDropboxIdToken(
  token: string,
  expectedNonce: string,
  clientId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<string> {
  if (token.length > MAX_TOKEN_LENGTH) throw new Error("oidc_token_too_large");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("oidc_invalid_token");
  const header = decodeJsonPart<OidcHeader>(parts[0]);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new Error("oidc_unsupported_signing_algorithm");
  }
  const claims = decodeJsonPart<OidcClaims>(parts[1]);
  if (claims.iss !== DROPBOX_ISSUER) throw new Error("oidc_invalid_issuer");
  if (claims.aud !== clientId) throw new Error("oidc_invalid_audience");
  if (typeof claims.exp !== "number" || claims.exp <= nowSeconds) throw new Error("oidc_token_expired");
  if (typeof claims.iat !== "number" || claims.iat > nowSeconds + 60 || nowSeconds - claims.iat > 600) {
    throw new Error("oidc_invalid_issued_at");
  }
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > nowSeconds)) {
    throw new Error("oidc_token_not_yet_valid");
  }
  if (claims.nonce !== expectedNonce) throw new Error("oidc_nonce_mismatch");
  if (typeof claims.sub !== "string" || !/^dbid:[A-Za-z0-9_-]{8,}$/.test(claims.sub)) {
    throw new Error("oidc_invalid_subject");
  }

  const jwksResponse = await fetch(DROPBOX_JWKS, { headers: { Accept: "application/json" } });
  if (!jwksResponse.ok) throw new Error("oidc_key_service_unavailable");
  const jwks = await jwksResponse.json() as Jwks;
  const jwk = jwks.keys?.find(key => key.kid === header.kid && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
  if (!jwk) throw new Error("oidc_signing_key_not_found");

  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    Uint8Array.from(base64UrlBytes(parts[2])),
    new TextEncoder().encode(parts[0] + "." + parts[1]),
  );
  if (!valid) throw new Error("oidc_invalid_signature");
  return claims.sub;
}

export class AccountState {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/session/create" && request.method === "POST") {\n      const input = await request.json() as { tokenHash?: unknown; expiresAt?: unknown } | null;\n      if (!input || typeof input.tokenHash !== "string" || !/^[a-f0-9]{64}$/.test(input.tokenHash) ||\n          typeof input.expiresAt !== "number" || input.expiresAt <= Date.now() || input.expiresAt > Date.now() + ACCOUNT_SESSION_TTL_MS + 5_000) {\n        return new Response("invalid_session", { status: 400 });\n      }\n      await this.state.storage.put("session:" + input.tokenHash, { expiresAt: input.expiresAt } satisfies SessionRecord);\n      return new Response(null, { status: 204 });\n    }\n    if (path === "/session/validate" && request.method === "POST") {\n      const input = await request.json() as { tokenHash?: unknown } | null;\n      if (!input || typeof input.tokenHash !== "string" || !/^[a-f0-9]{64}$/.test(input.tokenHash)) {\n        return new Response("invalid_session", { status: 400 });\n      }\n      const key = "session:" + input.tokenHash;\n      const session = await this.state.storage.get<SessionRecord>(key);\n      if (!session || session.expiresAt <= Date.now()) {\n        if (session) await this.state.storage.delete(key);\n        return new Response("session_unavailable", { status: 401 });\n      }\n      return new Response(null, { status: 204 });\n    }\n    if (path === "/create" && request.method === "POST") {
      const input = await request.json() as ChallengeRecord;
      if (!input || typeof input.nonce !== "string" || typeof input.expiresAt !== "number") {
        return new Response("invalid_challenge", { status: 400 });
      }
      await this.state.storage.put("challenge", { ...input, consumed: false } satisfies ChallengeRecord);
      return new Response(null, { status: 204 });
    }
    if (path === "/read" && request.method === "GET") {
      const record = await this.state.storage.get<ChallengeRecord>("challenge");
      if (!record || record.consumed || record.expiresAt <= Date.now()) {
        return new Response("challenge_unavailable", { status: 404 });
      }
      return Response.json(record, { headers: { "Cache-Control": "no-store" } });
    }
    if (path === "/consume" && request.method === "POST") {
      const input = await request.json() as { nonce?: unknown } | null;
      const record = await this.state.storage.get<ChallengeRecord>("challenge");
      if (!input || typeof input !== "object" || !record || record.consumed || record.expiresAt <= Date.now() || input.nonce !== record.nonce) {
        return new Response("challenge_unavailable", { status: 409 });
      }
      await this.state.storage.delete("challenge");
      return new Response(null, { status: 204 });
    }
    return new Response("not_found", { status: 404 });
  }
}

export default {
  async fetch(request: Request, env: AccountIdentityEnv): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";
    const allowedOrigins = (env.ALLOWED_ORIGINS ?? "").split(",").map(value => value.trim()).filter(Boolean);
    const originAllowed = !!origin && allowedOrigins.includes(origin);
    if (request.method === "OPTIONS") {
      return originAllowed
        ? new Response(null, { status: 204, headers: {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
            "Access-Control-Max-Age": "600",
            "Vary": "Origin",
          } })
        : json({ error: "origin_not_allowed" }, 403, "", false);
    }
    if (!originAllowed) return json({ error: "origin_not_allowed" }, 403, "", false);
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin, true);

    const path = new URL(request.url).pathname;
    if (path !== "/identity/challenge" && path !== "/identity/verify") {
      return json({ error: "not_found" }, 404, origin, true);
    }
    if (!env.DROPBOX_CLIENT_ID || !env.ACCOUNT_STATE) {
      return json({ error: "service_not_configured" }, 503, origin, true);
    }

    if (path === "/identity/challenge") {
      const transactionId = crypto.randomUUID();
      const nonce = randomBase64Url(32);
      const expiresAt = Date.now() + CHALLENGE_TTL_MS;
      const stub = await challengeObject(env, transactionId);
      const stored = await stub.fetch(new Request("https://account-state/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nonce, expiresAt, consumed: false }),
      }));
      if (!stored.ok) return json({ error: "identity_challenge_unavailable" }, 503, origin, true);
      return json({ transactionId, nonce, expiresAt }, 200, origin, true);
    }

    let input: { transactionId?: unknown; idToken?: unknown };
    try {
      const raw = await request.text();
      if (raw.length > 20_000) return json({ error: "request_too_large" }, 413, origin, true);
      input = JSON.parse(raw) as typeof input;
    } catch {
      return json({ error: "invalid_json" }, 400, origin, true);
    }
    if (!input || typeof input !== "object" || typeof input.transactionId !== "string" ||
        !/^[0-9a-f-]{36}$/i.test(input.transactionId) ||
        typeof input.idToken !== "string" || !input.idToken) {
      return json({ error: "invalid_identity_proof" }, 400, origin, true);
    }

    const challenge = await readChallenge(env, input.transactionId);
    if (!challenge) return json({ error: "identity_challenge_expired_or_used" }, 401, origin, true);
    let accountId: string;
    try {
      accountId = await verifyDropboxIdToken(input.idToken, challenge.nonce, env.DROPBOX_CLIENT_ID);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "oidc_verification_failed";
      return json({ error: reason }, 401, origin, true);
    }
    if (!await consumeChallenge(env, input.transactionId, challenge.nonce)) {
      return json({ error: "identity_challenge_expired_or_used" }, 401, origin, true);
    }
    const sessionToken = randomBase64Url(32);\n    const expiresAt = Date.now() + ACCOUNT_SESSION_TTL_MS;\n    const tokenHash = await sessionDigest(sessionToken);\n    const sessionStored = await accountObject(env, accountId).fetch(new Request("https://account-state/session/create", {\n      method: "POST", headers: { "Content-Type": "application/json" },\n      body: JSON.stringify({ tokenHash, expiresAt }),\n    }));\n    if (!sessionStored.ok) return json({ error: "account_session_unavailable" }, 503, origin, true);\n    return json({ accountId, sessionToken, expiresAt, verifiedAt: new Date().toISOString() }, 200, origin, true);
  },
};
