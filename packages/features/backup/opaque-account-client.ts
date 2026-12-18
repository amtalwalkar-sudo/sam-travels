import type { CredentialVault } from "../../core/src/credentials";

type OpaqueClient = {
  startClientRegistration(input: { password: string }): {
    clientRegistrationState: string;
    registrationRequest: string;
  };
  finishClientRegistration(input: {
    clientRegistrationState: string;
    registrationResponse: string;
    password: string;
  }): { registrationRecord: string; exportKey: string };
  startClientLogin(input: { password: string }): {
    clientLoginState: string;
    startLoginRequest: string;
  };
  finishClientLogin(input: {
    clientLoginState: string;
    loginResponse: string;
    password: string;
  }): { finishLoginRequest: string; exportKey: string } | null;
};

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const EXPORT_KEY_PREFIX = "sam-travels.opaque.export-key.v1:";
const ACCOUNT_ARK_PREFIX = "sam-travels.account.recovery-key.v1:";

async function readResponse<T>(response: Response): Promise<T> {
  let body: unknown;
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const reason = body && typeof body === "object" && "error" in body &&
      typeof (body as { error?: unknown }).error === "string"
      ? (body as { error: string }).error : "account_worker_request_failed";
    throw new Error(reason);
  }
  return body as T;
}

/**
 * OPAQUE client for the existing Dropbox account Worker.
 * Account identity is carried only by the short-lived server-issued session;
 * no account ID is accepted in a route or chosen by the client.
 */
export class DropboxOpaqueAccountClient {
  private pinChangeGrant?: string;
  constructor(
    private readonly opaque: OpaqueClient,
    private readonly vault: CredentialVault,
    private readonly accountId: string,
    private readonly sessionToken: string,
    private readonly accountServiceUrl: string,
    private readonly fetcher: Fetcher = (input, init) => globalThis.fetch(input, init),
  ) {
    if (!/^dbid:[A-Za-z0-9_-]{8,}$/.test(accountId) ||
        !/^[A-Za-z0-9_-]{43}$/.test(sessionToken)) {
      throw new Error("dropbox_account_session_invalid");
    }
    const endpoint = new URL("/", accountServiceUrl);
    const isLocalDevelopmentHost =
      endpoint.hostname === "localhost" ||
      endpoint.hostname === "127.0.0.1" ||
      // Android Emulator routes 10.0.2.2 to the host machine's loopback interface.
      endpoint.hostname === "10.0.2.2";
    if (endpoint.protocol !== "https:" && !isLocalDevelopmentHost) {
      throw new Error("dropbox_account_service_url_invalid");
    }
  }

  private async post<T>(path: string, body: Record<string, string>): Promise<T> {
    const endpoint = new URL(path, this.accountServiceUrl.endsWith("/") ? this.accountServiceUrl : this.accountServiceUrl + "/");
    return readResponse<T>(await this.fetcher(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + this.sessionToken,
      },
      cache: "no-store",
      credentials: "omit",
      body: JSON.stringify(body),
    }));
  }

  async registerPin(pin: string): Promise<void> {
    if (!/^\d{6}$/.test(pin)) throw new Error("account_pin_invalid");
    const started = this.opaque.startClientRegistration({ password: pin });
    const challenge = await this.post<{ registrationResponse: string }>(
      "opaque/registration/start",
      { registrationRequest: started.registrationRequest },
    );
    const finished = this.opaque.finishClientRegistration({
      clientRegistrationState: started.clientRegistrationState,
      registrationResponse: challenge.registrationResponse,
      password: pin,
    });
    await this.post<{ registered: boolean }>(
      "opaque/registration/finish",
      { registrationRecord: finished.registrationRecord },
    );
    await this.vault.set(EXPORT_KEY_PREFIX + this.accountId, finished.exportKey);
    await this.loginPin(pin);
  }

  async loginPin(pin: string): Promise<string> {
    if (!/^\d{6}$/.test(pin)) throw new Error("account_pin_invalid");
    const started = this.opaque.startClientLogin({ password: pin });
    const challenge = await this.post<{ challengeId: string; loginResponse: string }>(
      "opaque/login/start",
      { startLoginRequest: started.startLoginRequest },
    );
    const finished = this.opaque.finishClientLogin({
      clientLoginState: started.clientLoginState,
      loginResponse: challenge.loginResponse,
      password: pin,
    });
    if (!finished) throw new Error("account_pin_incorrect");
    const authenticated = await this.post<{ authenticated: boolean; authorizationGrant?: string; pinChangeGrant?: string }>(
      "opaque/login/finish",
      { challengeId: challenge.challengeId, finishLoginRequest: finished.finishLoginRequest },
    );
    this.pinChangeGrant = typeof authenticated.pinChangeGrant === "string" ? authenticated.pinChangeGrant : undefined;
    if (typeof authenticated.authorizationGrant !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(authenticated.authorizationGrant)) {
      throw new Error("account_key_authorization_grant_missing");
    }
    const keyResult = await this.post<{ accountRecoveryKey?: string }>(
      "account-key/access",
      { grant: authenticated.authorizationGrant },
    );
    if (typeof keyResult.accountRecoveryKey !== "string" ||
        !/^[A-Za-z0-9_-]{43}$/.test(keyResult.accountRecoveryKey)) {
      throw new Error("account_recovery_key_invalid_response");
    }
    await this.vault.set(EXPORT_KEY_PREFIX + this.accountId, finished.exportKey);
    await this.vault.set(ACCOUNT_ARK_PREFIX + this.accountId, keyResult.accountRecoveryKey);
    return finished.exportKey;
  }


  /** Changes the OPAQUE PIN after authenticating the current PIN; the account ARK is not rewritten. */
  async changePin(currentPin: string, newPin: string): Promise<void> {
    if (!/^\d{6}$/.test(newPin)) throw new Error("account_pin_invalid");
    await this.loginPin(currentPin);
    const grant = this.pinChangeGrant;
    if (!grant) throw new Error("pin_change_authorization_missing");
    const started = this.opaque.startClientRegistration({ password: newPin });
    const challenge = await this.post<{ challengeId: string; registrationResponse: string }>(
      "opaque/pin-change/start",
      { pinChangeGrant: grant, registrationRequest: started.registrationRequest },
    );
    const finished = this.opaque.finishClientRegistration({
      clientRegistrationState: started.clientRegistrationState,
      registrationResponse: challenge.registrationResponse,
      password: newPin,
    });
    await this.post<{ changed: boolean }>("opaque/pin-change/finish", {
      pinChangeGrant: grant, challengeId: challenge.challengeId, registrationRecord: finished.registrationRecord,
    });
    this.pinChangeGrant = undefined;
    await this.loginPin(newPin);
  }

  /** Starts Dropbox-identity-verified recovery. The server enforces the 24-hour cancellation window. */
  async beginPinRecovery(newPin: string): Promise<{ recoveryId: string; cooldownEndsAt: number; warning: string }> {
    if (!/^\d{6}$/.test(newPin)) throw new Error("account_pin_invalid");
    const started = this.opaque.startClientRegistration({ password: newPin });
    const recovery = await this.post<{ recoveryId: string; registrationResponse: string; cooldownEndsAt: number }>(
      "pin/recovery/start", { registrationRequest: started.registrationRequest },
    );
    // Persist the cancellation handle immediately so an interrupted local finish remains cancellable.
    await this.vault.set("sam-travels.pin-recovery.id.v1:" + this.accountId, recovery.recoveryId);
    const finished = this.opaque.finishClientRegistration({
      clientRegistrationState: started.clientRegistrationState,
      registrationResponse: recovery.registrationResponse,
      password: newPin,
    });
    await this.vault.set("sam-travels.pin-recovery.id.v1:" + this.accountId, recovery.recoveryId);
    await this.vault.set("sam-travels.pin-recovery.record.v1:" + this.accountId, finished.registrationRecord);
    return { recoveryId: recovery.recoveryId, cooldownEndsAt: recovery.cooldownEndsAt, warning: "PIN recovery is pending. Your current PIN remains active until the cooldown ends; cancel recovery if you did not request it." };
  }

  async getPinRecoveryStatus(): Promise<{ status: string; recoveryId?: string; cooldownEndsAt?: number; cancellable?: boolean }> {
    return this.post("pin/recovery/status", {});
  }

  async cancelPinRecovery(): Promise<void> {
    const recoveryId = await this.vault.get("sam-travels.pin-recovery.id.v1:" + this.accountId);
    if (!recoveryId) throw new Error("pin_recovery_not_found");
    await this.post<{ cancelled: boolean }>("pin/recovery/cancel", { recoveryId });
    await this.vault.remove("sam-travels.pin-recovery.id.v1:" + this.accountId);
    await this.vault.remove("sam-travels.pin-recovery.record.v1:" + this.accountId);
  }

  /** Call after the server-reported cooldown. Login with newPin then retrieves the unchanged ARK. */
  async completePinRecovery(newPin: string): Promise<void> {
    if (!/^\d{6}$/.test(newPin)) throw new Error("account_pin_invalid");
    const recoveryId = await this.vault.get("sam-travels.pin-recovery.id.v1:" + this.accountId);
    const registrationRecord = await this.vault.get("sam-travels.pin-recovery.record.v1:" + this.accountId);
    if (!recoveryId || !registrationRecord) throw new Error("pin_recovery_not_found");
    await this.post<{ recovered: boolean }>("pin/recovery/complete", { recoveryId, registrationRecord });
    await this.vault.remove("sam-travels.pin-recovery.id.v1:" + this.accountId);
    await this.vault.remove("sam-travels.pin-recovery.record.v1:" + this.accountId);
    await this.loginPin(newPin);
  }

  async getPinStatus(): Promise<{ registered: boolean }> {
    return this.post("opaque/status", {});
  }

  async listDevices(): Promise<{ devices: Array<{
    deviceId: string; label: string; status: "active" | "revoked";
    createdAt: number; lastSeenAt: number; revokedAt?: number;
  }> }> {
    return this.post("devices/list", {});
  }

  async revokeDevice(deviceId: string): Promise<void> {
    if (!/^[0-9a-f-]{36}$/i.test(deviceId)) throw new Error("device_id_invalid");
    await this.post<{ revoked: boolean }>("devices/revoke", { deviceId });
  }

  async getStoredExportKey(): Promise<string | undefined> {
    return this.vault.get(EXPORT_KEY_PREFIX + this.accountId);
  }
  async getStoredAccountRecoveryKey(): Promise<string | undefined> {
    return this.vault.get(ACCOUNT_ARK_PREFIX + this.accountId);
  }

  async clearStoredExportKey(): Promise<void> {
    await this.vault.remove(EXPORT_KEY_PREFIX + this.accountId);
  }
}
