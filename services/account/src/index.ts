export interface DurableObjectTransaction {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
}
export interface DurableObjectStorage extends DurableObjectTransaction {
  transaction<T>(callback: (txn: DurableObjectTransaction) => Promise<T>): Promise<T>;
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
export type AccountIdentityEnv = AccountKeyVaultConfig & {
  DROPBOX_CLIENT_ID: string;
  ALLOWED_ORIGINS: string;
  ACCOUNT_STATE: DurableObjectNamespace;
  OPAQUE_SERVER_SETUP?: string;
  ACCOUNT_TEST_MODE?: string;
  ACCOUNT_TEST_JWKS_URL?: string;
};

type ChallengeRecord = { nonce: string; expiresAt: number; consumed: boolean };
type SessionRecord = { accountId: string; expiresAt: number; createdAt?: number; deviceId?: string };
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
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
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

function accountObject(env: AccountIdentityEnv, accountId: string): DurableObjectStub {
  return env.ACCOUNT_STATE.get(env.ACCOUNT_STATE.idFromName("account:" + accountId));
}

function accountSessionObject(env: AccountIdentityEnv, tokenHash: string): DurableObjectStub {
  return env.ACCOUNT_STATE.get(env.ACCOUNT_STATE.idFromName("account-session:" + tokenHash));
}

async function sessionDigest(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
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

export async function verifyDropboxIdToken(
  token: string,
  expectedNonce: string,
  clientId: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  jwksFetcher: typeof fetch = fetch,
  jwksUrl = DROPBOX_JWKS,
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

  const jwksResponse = await jwksFetcher(jwksUrl, { headers: { Accept: "application/json" } });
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
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Pick<AccountIdentityEnv, "OPAQUE_SERVER_SETUP" | "ACCOUNT_KEY_WRAPPING_SECRET" | "ACCOUNT_KEY_WRAPPING_KEY_ID"> = {},
    private readonly opaqueHandler?: (request: Request, path: string) => Promise<Response>,
  ) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/devices/") && request.method === "POST") {
      const { handleAccountDeviceRequest } = await import("./device-account-state");
      return handleAccountDeviceRequest(this.state, request, path);
    }
    if ((path.startsWith("/opaque/") || path.startsWith("/pin/recovery/")) && request.method === "POST") {
      if (this.opaqueHandler) return this.opaqueHandler(request, path);
      return Promise.all([
        import("./opaque-account-state"),
        import("./opaque-worker-runtime"),
      ]).then(async ([handler, runtime]) =>
        handler.handleOpaqueAccountRequest(
          this.state, this.env.OPAQUE_SERVER_SETUP, request, path,
          await runtime.getOpaqueServerRuntime(),
        ));
    }
    if (path === "/account-key/access" && request.method === "POST") {
      const { handleAccountKeyAccess } = await import("./account-key-access");
      return handleAccountKeyAccess(this.state, this.env, request);
    }
    if (path === "/session/create" && request.method === "POST") {
      const input = await request.json() as { accountId?: unknown; expiresAt?: unknown } | null;
      if (!input || typeof input.accountId !== "string" || !/^dbid:[A-Za-z0-9_-]{8,}$/.test(input.accountId) ||
          typeof input.expiresAt !== "number" || input.expiresAt <= Date.now() ||
          input.expiresAt > Date.now() + ACCOUNT_SESSION_TTL_MS + 5_000) {
        return new Response("invalid_session", { status: 400 });
      }
      await this.state.storage.put("session", { accountId: input.accountId, expiresAt: input.expiresAt, createdAt: Date.now() } satisfies SessionRecord);
      return new Response(null, { status: 204 });
    }
    if (path === "/session/bind-device" && request.method === "POST") {
      const input = await request.json() as { deviceId?: unknown } | null;
      if (!input || typeof input.deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.deviceId)) return new Response("invalid_device", { status: 400 });
      const session = await this.state.storage.get<SessionRecord>("session");
      if (!session || session.expiresAt <= Date.now()) return new Response("session_unavailable", { status: 401 });
      if (session.deviceId && session.deviceId !== input.deviceId) return new Response("device_already_bound", { status: 409 });
      await this.state.storage.put("session", { ...session, deviceId: input.deviceId });
      return new Response(null, { status: 204 });
    }
    if (path === "/session/resolve" && request.method === "POST") {
      const session = await this.state.storage.get<SessionRecord>("session");
      if (!session || session.expiresAt <= Date.now()) {
        if (session) await this.state.storage.delete("session");
        return new Response("session_unavailable", { status: 401 });
      }
      return Response.json({ accountId: session.accountId, ...(session.deviceId ? { deviceId: session.deviceId } : {}), ...(typeof session.createdAt === "number" ? { createdAt: session.createdAt } : {}) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (path === "/create" && request.method === "POST") {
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
      const consumed = await this.state.storage.transaction(async txn => {
        const record = await txn.get<ChallengeRecord>("challenge");
        if (!input || typeof input !== "object" || !record || record.consumed ||
            record.expiresAt <= Date.now() || input.nonce !== record.nonce) return false;
        await txn.delete("challenge");
        return true;
      });
      return consumed
        ? new Response(null, { status: 204 })
        : new Response("challenge_unavailable", { status: 409 });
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
    const opaqueRoute = /^\/opaque\/(registration\/start|registration\/finish|login\/start|login\/finish|status|pin-change\/start|pin-change\/finish)$/.test(path);
    const recoveryRoute = /^\/pin\/recovery\/(start|status|cancel|complete)$/.test(path);
    const accountKeyRoute = path === "/account-key/access";
    const deviceRoute = /^\/devices\/(register|list|revoke)$/.test(path);
    if (!opaqueRoute && !recoveryRoute && !accountKeyRoute && !deviceRoute && path !== "/identity/challenge" && path !== "/identity/verify") {
      return json({ error: "not_found" }, 404, origin, true);
    }
    if (!env.DROPBOX_CLIENT_ID || !env.ACCOUNT_STATE) {
      return json({ error: "service_not_configured" }, 503, origin, true);
    }
    if (opaqueRoute || recoveryRoute || accountKeyRoute || deviceRoute) {
      if ((opaqueRoute || path === "/pin/recovery/start" || path === "/pin/recovery/complete") && !env.OPAQUE_SERVER_SETUP) return json({ error: "opaque_service_not_configured" }, 503, origin, true);
      const authorization = request.headers.get("Authorization") ?? "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return json({ error: "account_session_required" }, 401, origin, true);
      const tokenHash = await sessionDigest(token);
      const sessionResponse = await accountSessionObject(env, tokenHash).fetch(new Request("https://account-state/session/resolve", { method: "POST" }));
      if (!sessionResponse.ok) return json({ error: "account_session_expired" }, 401, origin, true);
      const session = await sessionResponse.json() as { accountId?: unknown; deviceId?: unknown; createdAt?: unknown };
      if (typeof session.accountId !== "string" || !/^dbid:[A-Za-z0-9_-]{8,}$/.test(session.accountId)) {
        return json({ error: "account_session_invalid" }, 401, origin, true);
      }
      if ((path === "/pin/recovery/start" || path === "/pin/recovery/complete") &&
          (typeof session.createdAt !== "number" || session.createdAt > Date.now() || Date.now() - session.createdAt > 5 * 60_000)) {
        return json({ error: "dropbox_identity_reverification_required" }, 403, origin, true);
      }
      const stub = accountObject(env, session.accountId);
      const sessionStub = accountSessionObject(env, tokenHash);
      if (typeof session.deviceId === "string") {
        const authorization = await stub.fetch(new Request(
          "https://account-state/devices/authorize?account=" + encodeURIComponent(session.accountId) + "&deviceId=" + encodeURIComponent(session.deviceId),
          { method: "POST" },
        ));
        if (!authorization.ok) return json({ error: "account_device_revoked" }, 403, origin, true);
      }
      const target = new URL(path + "?account=" + encodeURIComponent(session.accountId), "https://account-state.internal");
      const response = await stub.fetch(new Request(target, request));
      if (path === "/devices/register" && response.ok) {
        const result = await response.clone().json() as { deviceId?: unknown };
        if (typeof result.deviceId !== "string" || !/^[0-9a-f-]{36}$/i.test(result.deviceId)) {
          return json({ error: "device_registration_invalid_response" }, 502, origin, true);
        }
        const bound = await sessionStub.fetch(new Request("https://account-state/session/bind-device", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: result.deviceId }),
        }));
        if (!bound.ok) return json({ error: "account_device_session_binding_failed" }, 409, origin, true);
      }
      const headers = new Headers(response.headers);
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      headers.set("Vary", "Origin");
      return new Response(response.body, { status: response.status, headers });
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
      let jwksUrl = DROPBOX_JWKS;
      if (env.ACCOUNT_TEST_MODE === "1" && env.ACCOUNT_TEST_JWKS_URL) {
        const testUrl = new URL(env.ACCOUNT_TEST_JWKS_URL);
        if (testUrl.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(testUrl.hostname)) {
          throw new Error("account_test_jwks_url_must_be_loopback");
        }
        jwksUrl = testUrl.toString();
      }
      accountId = await verifyDropboxIdToken(input.idToken, challenge.nonce, env.DROPBOX_CLIENT_ID, Math.floor(Date.now() / 1000), fetch, jwksUrl);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "oidc_verification_failed";
      return json({ error: reason }, 401, origin, true);
    }
    if (!await consumeChallenge(env, input.transactionId, challenge.nonce)) {
      return json({ error: "identity_challenge_expired_or_used" }, 401, origin, true);
    }
    const sessionToken = randomBase64Url(32);
    const expiresAt = Date.now() + ACCOUNT_SESSION_TTL_MS;
    const tokenHash = await sessionDigest(sessionToken);
    const sessionStored = await accountSessionObject(env, tokenHash).fetch(new Request("https://account-state/session/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId, expiresAt }),
    }));
    if (!sessionStored.ok) return json({ error: "account_session_unavailable" }, 503, origin, true);
    return json({ accountId, sessionToken, expiresAt, verifiedAt: new Date().toISOString() }, 200, origin, true);
  },
};
