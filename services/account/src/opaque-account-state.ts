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
type PendingPinChange = { id: string; expectedVersion: number; expiresAt: number };
type PinRecovery = { id: string; status: "pending" | "cancelled" | "completed" | "superseded"; cooldownEndsAt: number; expectedVersion: number; registrationResponse: string };
type PinLifecycleRateWindow = { startedAt: number; count: number };
const PIN_CHANGE_GRANT_PREFIX = "opaque:pin-change-grant:";
const PIN_RECOVERY_COOLDOWN_MS = 24 * 60 * 60_000;
const PIN_RECOVERY_RATE_LIMIT = 3;
const PIN_RECOVERY_RATE_WINDOW_MS = 24 * 60 * 60_000;

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "");
}
async function issuePinChangeGrant(state: DurableObjectState): Promise<string> {
  const token = randomToken();
  const digest = await sha256(token);
  await state.storage.put(PIN_CHANGE_GRANT_PREFIX + digest, { digest, expiresAt: Date.now() + 60_000 });
  return token;
}

export async function handleOpaqueAccountRequest(
  state: DurableObjectState,
  serverSetup: string | undefined,
  request: Request,
  path: string,
  opaque: OpaqueServerRuntime,
): Promise<Response> {
    if (!serverSetup && path !== "/pin/recovery/status" && path !== "/pin/recovery/cancel") {
      return Response.json({ error: "opaque_service_not_configured" }, { status: 503 });
    }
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
      if (path === "/opaque/status") {
        return json({ registered: !!await state.storage.get<string>("opaque:registrationRecord") });
      }
      if (path === "/opaque/registration/start") {
        const registrationRequest = field("registrationRequest");
        if (!registrationRequest) return json({ error: "invalid_registration_request" }, 400);
        if (await state.storage.get<string>("opaque:registrationRecord")) {
          return json({ error: "already_registered" }, 409);
        }
        const started = opaque.createServerRegistrationResponse({
          serverSetup: serverSetup!, userIdentifier: accountId, registrationRequest,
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
          serverSetup: serverSetup!, userIdentifier: accountId, registrationRecord, startLoginRequest,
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
        const pinChangeGrant = await issuePinChangeGrant(state);
        return json({ authenticated: true, authorizationGrant, grantExpiresInMs: 60_000, pinChangeGrant });
      }
      if (path === "/opaque/pin-change/start") {
        const grant = field("pinChangeGrant");
        const registrationRequest = field("registrationRequest");
        if (!grant || !registrationRequest) return json({ error: "pin_change_authorization_required" }, 401);
        const grantDigest = await sha256(grant);
        const valid = await state.storage.get<{ digest: string; expiresAt: number }>(PIN_CHANGE_GRANT_PREFIX + grantDigest);
        if (!valid || valid.expiresAt <= Date.now() || valid.digest !== grantDigest) {
          return json({ error: "pin_change_authorization_expired" }, 401);
        }
        const registrationResponse = opaque.createServerRegistrationResponse({
          serverSetup: serverSetup!, userIdentifier: accountId, registrationRequest,
        }).registrationResponse;
        const version = await state.storage.get<number>("opaque:registrationVersion") ?? 1;
        const challengeId = crypto.randomUUID();
        await state.storage.put("opaque:pin-change:" + challengeId, {
          id: challengeId, expectedVersion: version, expiresAt: Date.now() + 60_000,
        } satisfies PendingPinChange);
        return json({ challengeId, registrationResponse });
      }
      if (path === "/opaque/pin-change/finish") {
        const grant = field("pinChangeGrant");
        const challengeId = field("challengeId");
        const registrationRecord = field("registrationRecord");
        if (!grant || !challengeId || !registrationRecord) return json({ error: "pin_change_completion_invalid" }, 400);
        const grantDigest = await sha256(grant);
        const committed = await state.storage.transaction(async txn => {
          const grantKey = PIN_CHANGE_GRANT_PREFIX + grantDigest;
          const storedGrant = await txn.get<{ digest: string; expiresAt: number }>(grantKey);
          const pending = await txn.get<PendingPinChange>("opaque:pin-change:" + challengeId);
          const version = await txn.get<number>("opaque:registrationVersion") ?? 1;
          if (!storedGrant || storedGrant.digest !== grantDigest || storedGrant.expiresAt <= Date.now() ||
              !pending || pending.expiresAt <= Date.now() || pending.expectedVersion !== version ||
              !await txn.get<string>("opaque:registrationRecord")) return false;
          await txn.delete(grantKey);
          await txn.delete("opaque:pin-change:" + challengeId);
          await txn.put("opaque:registrationRecord", registrationRecord);
          await txn.put("opaque:registrationVersion", version + 1);
          return true;
        });
        return committed ? json({ changed: true }) : json({ error: "pin_change_expired_replayed_or_superseded" }, 409);
      }
      if (path === "/pin/recovery/start") {
        const registrationRequest = field("registrationRequest");
        if (!registrationRequest) return json({ error: "invalid_registration_request" }, 400);
        if (!await state.storage.get<string>("opaque:registrationRecord")) {
          return json({ error: "account_pin_not_registered" }, 409);
        }
        const now = Date.now();
        const recoveryId = crypto.randomUUID();
        const reserved = await state.storage.transaction(async txn => {
          const current = await txn.get<PinLifecycleRateWindow>("pin:recovery-rate");
          const window = !current || now - current.startedAt >= PIN_RECOVERY_RATE_WINDOW_MS
            ? { startedAt: now, count: 0 } : current;
          if (window.count >= PIN_RECOVERY_RATE_LIMIT) {
            await txn.put("pin:recovery-rate", window);
            return false;
          }
          const active = await txn.get<PinRecovery>("pin:recovery");
          if (active?.status === "pending" && active.cooldownEndsAt > now) return false;
          window.count += 1;
          await txn.put("pin:recovery-rate", window);
          const expectedVersion = await txn.get<number>("opaque:registrationVersion") ?? 1;
          await txn.put("pin:recovery", {
            id: recoveryId, status: "pending", cooldownEndsAt: now + PIN_RECOVERY_COOLDOWN_MS,
            expectedVersion, registrationResponse: "",
          } satisfies PinRecovery);
          return true;
        });
        if (!reserved) return json({ error: "recovery_rate_limited_or_already_pending" }, 429);
        let registrationResponse: string;
        try {
          registrationResponse = opaque.createServerRegistrationResponse({
            serverSetup: serverSetup!, userIdentifier: accountId, registrationRequest,
          }).registrationResponse;
        } catch (error) {
          await state.storage.transaction(async txn => {
            const current = await txn.get<PinRecovery>("pin:recovery");
            if (current?.id === recoveryId && current.status === "pending") {
              await txn.put("pin:recovery", { ...current, status: "cancelled" });
            }
          });
          throw error;
        }
        const recovery = await state.storage.transaction(async txn => {
          const current = await txn.get<PinRecovery>("pin:recovery");
          if (!current || current.id !== recoveryId || current.status !== "pending") return null;
          const updated = { ...current, registrationResponse };
          await txn.put("pin:recovery", updated);
          return updated;
        });
        if (!recovery) return json({ error: "recovery_superseded" }, 409);
        return json({
          recoveryId: recovery.id, registrationResponse: recovery.registrationResponse,
          cooldownEndsAt: recovery.cooldownEndsAt, notification: "in_app_warning_only",
        });
      }
      if (path === "/pin/recovery/status") {
        const recovery = await state.storage.get<PinRecovery>("pin:recovery");
        if (!recovery || recovery.status !== "pending") return json({ status: recovery?.status ?? "none" });
        return json({ status: "pending", recoveryId: recovery.id, cooldownEndsAt: recovery.cooldownEndsAt,
          cancellable: Date.now() < recovery.cooldownEndsAt });
      }
      if (path === "/pin/recovery/cancel") {
        const recoveryId = field("recoveryId");
        const cancelled = await state.storage.transaction(async txn => {
          const recovery = await txn.get<PinRecovery>("pin:recovery");
          if (!recovery || recovery.status !== "pending" || recovery.id !== recoveryId ||
              Date.now() >= recovery.cooldownEndsAt) return false;
          await txn.put("pin:recovery", { ...recovery, status: "cancelled" });
          return true;
        });
        return cancelled ? json({ cancelled: true }) : json({ error: "recovery_not_cancellable" }, 409);
      }
      if (path === "/pin/recovery/complete") {
        const recoveryId = field("recoveryId");
        const registrationRecord = field("registrationRecord");
        if (!recoveryId || !registrationRecord) return json({ error: "recovery_completion_invalid" }, 400);
        const completed = await state.storage.transaction(async txn => {
          const recovery = await txn.get<PinRecovery>("pin:recovery");
          if (!recovery || recovery.status !== "pending" || recovery.id !== recoveryId ||
              Date.now() < recovery.cooldownEndsAt) return false;
          const version = await txn.get<number>("opaque:registrationVersion") ?? 1;
          if (version !== recovery.expectedVersion) {
            await txn.put("pin:recovery", { ...recovery, status: "superseded" });
            return false;
          }
          await txn.put("opaque:registrationRecord", registrationRecord);
          await txn.put("opaque:registrationVersion", version + 1);
          await txn.put("pin:recovery", { ...recovery, status: "completed" });
          return true;
        });
        return completed ? json({ recovered: true }) : json({ error: "recovery_not_ready_replayed_or_cancelled" }, 409);
      }
      return json({ error: "not_found" }, 404);
    } catch {
      return json({ error: "opaque_protocol_failed" }, 400);
    }
  }
