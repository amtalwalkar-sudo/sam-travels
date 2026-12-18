import type { DurableObjectState } from "./index";

export interface OpaqueServerRuntime {
  createServerRegistrationResponse(input: {
    serverSetup: string; userIdentifier: string; registrationRequest: string;
  }): { registrationResponse: string };
  startServerLogin(input: {
    serverSetup: string; userIdentifier: string; registrationRecord: string; startLoginRequest: string;
  }): { serverLoginState: string; loginResponse: string };
  finishServerLogin(input: { serverLoginState: string; finishLoginRequest: string }): unknown;
}

type OpaqueLoginChallenge = { serverLoginState: string; expiresAt: number };
type OpaqueRateWindow = { startedAt: number; count: number };

export async function handleOpaqueAccountRequest(
  state: DurableObjectState,
  serverSetup: string | undefined,
  request: Request,
  path: string,
  opaque: OpaqueServerRuntime,
): Promise<Response> {
    if (!serverSetup) return Response.json({ error: "opaque_service_not_configured" }, { status: 503 });
    const accountId = new URL(request.url).searchParams.get("account") ?? "";
    if (!/^dbid:[A-Za-z0-9_-]{8,}$/.test(accountId)) {
      return Response.json({ error: "account_identity_invalid" }, { status: 401 });
    }
    const raw = await request.text();
    if (raw.length > 16_384) return Response.json({ error: "request_too_large" }, { status: 413 });
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
      body = parsed as Record<string, unknown>;
    } catch { return Response.json({ error: "invalid_request" }, { status: 400 }); }
    const field = (name: string): string | null => {
      const value = body[name];
      return typeof value === "string" && value.length > 0 && value.length <= 16_384 ? value : null;
    };
    const json = (value: unknown, status = 200) =>
      Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
    try {
      if (path === "/opaque/registration/start") {
        const registrationRequest = field("registrationRequest");
        if (!registrationRequest) return json({ error: "invalid_registration_request" }, 400);
        if (await state.storage.get<string>("opaque:registrationRecord")) {
          return json({ error: "already_registered" }, 409);
        }
        const started = opaque.createServerRegistrationResponse({
          serverSetup, userIdentifier: accountId, registrationRequest,
        });
        return json({ registrationResponse: started.registrationResponse });
      }
      if (path === "/opaque/registration/finish") {
        const registrationRecord = field("registrationRecord");
        if (!registrationRecord) return json({ error: "invalid_registration_record" }, 400);
        const saved = await state.storage.transaction(async txn => {
          if (await txn.get<string>("opaque:registrationRecord")) return false;
          await txn.put("opaque:registrationRecord", registrationRecord);
          return true;
        });
        return saved ? json({ registered: true }) : json({ error: "already_registered" }, 409);
      }
      if (path === "/opaque/login/start") {
        const startLoginRequest = field("startLoginRequest");
        if (!startLoginRequest) return json({ error: "invalid_login_request" }, 400);
        const now = Date.now();
        const allowed = await state.storage.transaction(async txn => {
          const current = await txn.get<OpaqueRateWindow>("opaque:rateWindow");
          const window = !current || now - current.startedAt >= 15 * 60_000
            ? { startedAt: now, count: 0 } : current;
          if (window.count >= 20) {
            await txn.put("opaque:rateWindow", window);
            return false;
          }
          window.count += 1;
          await txn.put("opaque:rateWindow", window);
          return true;
        });
        if (!allowed) return json({ error: "rate_limited" }, 429);
        const registrationRecord = await state.storage.get<string>("opaque:registrationRecord");
        if (!registrationRecord) return json({ error: "not_registered" }, 404);
        const started = opaque.startServerLogin({
          serverSetup, userIdentifier: accountId, registrationRecord, startLoginRequest,
        });
        const challengeId = crypto.randomUUID();
        await state.storage.put("opaque:challenge:" + challengeId, {
          serverLoginState: started.serverLoginState,
          expiresAt: now + 60_000,
        } satisfies OpaqueLoginChallenge);
        return json({ challengeId, loginResponse: started.loginResponse, expiresInMs: 60_000 });
      }
      if (path === "/opaque/login/finish") {
        const challengeId = field("challengeId");
        const finishLoginRequest = field("finishLoginRequest");
        if (!challengeId || !finishLoginRequest || !/^[0-9a-f-]{36}$/i.test(challengeId)) {
          return json({ error: "invalid_login_completion" }, 400);
        }
        const challenge = await state.storage.transaction(async txn => {
          const key = "opaque:challenge:" + challengeId;
          const found = await txn.get<OpaqueLoginChallenge>(key);
          if (!found) return null;
          await txn.delete(key);
          return found.expiresAt > Date.now() ? found : null;
        });
        if (!challenge) return json({ error: "challenge_expired_or_consumed" }, 409);
        opaque.finishServerLogin({ serverLoginState: challenge.serverLoginState, finishLoginRequest });
        const { issueOpaqueAccountKeyGrant } = await import("./account-key-access");
        const authorizationGrant = await issueOpaqueAccountKeyGrant(state);
        return json({ authenticated: true, authorizationGrant, grantExpiresInMs: 60_000 });
      }
      return json({ error: "not_found" }, 404);
    } catch {
      return json({ error: "opaque_protocol_failed" }, 400);
    }
  }
