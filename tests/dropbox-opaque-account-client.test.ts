import { describe, expect, it, vi } from "vitest";
import { DropboxOpaqueAccountClient } from "../packages/features/backup";
import type { CredentialVault } from "../packages/core/src/credentials";

class MemoryVault implements CredentialVault {
  values = new Map<string, string>();
  async get(name: string) { return this.values.get(name); }
  async set(name: string, value: string) { this.values.set(name, value); }
  async remove(name: string) { this.values.delete(name); }
}

const accountId = "dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc";
const sessionToken = "S".repeat(43);
const json = (value: unknown) => new Response(JSON.stringify(value), {
  status: 200, headers: { "content-type": "application/json" },
});

describe("Dropbox OPAQUE account client", () => {
  it("sends only OPAQUE messages with the server-issued session and stores the export key in the credential vault", async () => {
    const vault = new MemoryVault();
    const opaque = {
      startClientRegistration: vi.fn(() => ({ clientRegistrationState: "client-state", registrationRequest: "opaque-registration-request" })),
      finishClientRegistration: vi.fn(() => ({ registrationRecord: "opaque-registration-record", exportKey: "client-only-export-key" })),
      startClientLogin: vi.fn(() => ({ clientLoginState: "unused", startLoginRequest: "unused" })),
      finishClientLogin: vi.fn(() => ({ finishLoginRequest: "opaque-login-finish", exportKey: "client-only-export-key" })),
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ registrationResponse: "opaque-registration-response" }))
      .mockResolvedValueOnce(json({ registered: true }))
      .mockResolvedValueOnce(json({ challengeId: "123e4567-e89b-12d3-a456-426614174000", loginResponse: "opaque-login-response" }))
      .mockResolvedValueOnce(json({ authenticated: true, authorizationGrant: "G".repeat(43) }))
      .mockResolvedValueOnce(json({ accountRecoveryKey: "K".repeat(43) }));
    const client = new DropboxOpaqueAccountClient(
      opaque, vault, accountId, sessionToken, "https://account.example", fetcher,
    );
    await client.registerPin("123456");
    expect(fetcher).toHaveBeenCalledTimes(5);
    const [startUrl, startInit] = fetcher.mock.calls[0];
    const [finishUrl, finishInit] = fetcher.mock.calls[1];
    const [keyUrl, keyInit] = fetcher.mock.calls[4];
    expect(String(startUrl)).toBe("https://account.example/opaque/registration/start");
    expect(String(finishUrl)).toBe("https://account.example/opaque/registration/finish");
    expect(String(keyUrl)).toBe("https://account.example/account-key/access");
    expect(new Headers(keyInit?.headers).get("authorization")).toBe("Bearer " + sessionToken);
    expect(vault.values.get("sam-travels.account.recovery-key.v1:" + accountId)).toBe("K".repeat(43));
    expect(new Headers(startInit?.headers).get("authorization")).toBe("Bearer " + sessionToken);
    expect(new Headers(finishInit?.headers).get("authorization")).toBe("Bearer " + sessionToken);
    expect(String(startInit?.body)).not.toContain("123456");
    expect(String(finishInit?.body)).not.toContain("123456");
    expect(String(startUrl)).not.toContain(accountId);
    await expect(client.getStoredExportKey()).resolves.toBe("client-only-export-key");
  });

  it("does not send a login completion or replace the stored key when the PIN is wrong", async () => {
    const vault = new MemoryVault();
    const opaque = {
      startClientRegistration: vi.fn(),
      finishClientRegistration: vi.fn(),
      startClientLogin: vi.fn(() => ({ clientLoginState: "login-state", startLoginRequest: "opaque-login-request" })),
      finishClientLogin: vi.fn(() => null),
    };
    vault.values.set("sam-travels.opaque.export-key.v1:" + accountId, "previous-export-key");
    const fetcher = vi.fn().mockResolvedValueOnce(json({
      challengeId: "123e4567-e89b-12d3-a456-426614174000",
      loginResponse: "opaque-login-response",
    }));
    const client = new DropboxOpaqueAccountClient(
      opaque, vault, accountId, sessionToken, "https://account.example", fetcher,
    );
    await expect(client.loginPin("654321")).rejects.toThrow("account_pin_incorrect");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toBe("https://account.example/opaque/login/start");
    await expect(client.getStoredExportKey()).resolves.toBe("previous-export-key");
  });

  it("allows the Android Emulator host bridge but rejects arbitrary cleartext Worker hosts", () => {
    const opaque = {} as never;
    const vault = new MemoryVault();
    expect(() => new DropboxOpaqueAccountClient(
      opaque, vault, accountId, sessionToken, "http://10.0.2.2:8787", vi.fn(),
    )).not.toThrow();
    expect(() => new DropboxOpaqueAccountClient(
      opaque, vault, accountId, sessionToken, "http://192.168.1.20:8787", vi.fn(),
    )).toThrow("dropbox_account_service_url_invalid");
  });

  it("rejects malformed PINs before making a Worker request", async () => {
    const fetcher = vi.fn();
    const client = new DropboxOpaqueAccountClient(
      {} as never, new MemoryVault(), accountId, sessionToken, "https://account.example", fetcher,
    );
    await expect(client.registerPin("12345")).rejects.toThrow("account_pin_invalid");
    await expect(client.loginPin("1234567")).rejects.toThrow("account_pin_invalid");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("changes PIN and reauthenticates with the same account recovery key", async () => {
    const vault = new MemoryVault();
    let activePin = "123456";
    const opaque = {
      startClientRegistration: vi.fn(() => ({ clientRegistrationState: "new-pin-state", registrationRequest: "new-pin-request" })),
      finishClientRegistration: vi.fn(({ password }: { password: string }) => {
        activePin = password;
        return { registrationRecord: "new-pin-record", exportKey: "new-export-key" };
      }),
      startClientLogin: vi.fn(({ password }: { password: string }) => ({
        clientLoginState: password, startLoginRequest: "login-request",
      })),
      finishClientLogin: vi.fn(({ clientLoginState }: { clientLoginState: string }) =>
        clientLoginState === activePin
          ? { finishLoginRequest: "valid-finish", exportKey: "same-export-key" }
          : null),
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ challengeId: "123e4567-e89b-12d3-a456-426614174000", loginResponse: "login-response" }))
      .mockResolvedValueOnce(json({ authenticated: true, authorizationGrant: "A".repeat(43), pinChangeGrant: "P".repeat(43) }))
      .mockResolvedValueOnce(json({ accountRecoveryKey: "K".repeat(43) }))
      .mockResolvedValueOnce(json({ challengeId: "123e4567-e89b-12d3-a456-426614174001", registrationResponse: "registration-response" }))
      .mockResolvedValueOnce(json({ changed: true }))
      .mockResolvedValueOnce(json({ challengeId: "123e4567-e89b-12d3-a456-426614174002", loginResponse: "new-login-response" }))
      .mockResolvedValueOnce(json({ authenticated: true, authorizationGrant: "B".repeat(43), pinChangeGrant: "Q".repeat(43) }))
      .mockResolvedValueOnce(json({ accountRecoveryKey: "K".repeat(43) }))
      .mockResolvedValueOnce(json({ challengeId: "123e4567-e89b-12d3-a456-426614174004", loginResponse: "old-pin-login" }))
      .mockResolvedValueOnce(json({ challengeId: "123e4567-e89b-12d3-a456-426614174005", loginResponse: "new-pin-login" }))
      .mockResolvedValueOnce(json({ authenticated: true, authorizationGrant: "D".repeat(43), pinChangeGrant: "R".repeat(43) }))
      .mockResolvedValueOnce(json({ accountRecoveryKey: "K".repeat(43) }));
    const client = new DropboxOpaqueAccountClient(opaque, vault, accountId, sessionToken, "https://account.example", fetcher);
    await client.changePin("123456", "654321");
    await expect(client.loginPin("123456")).rejects.toThrow("account_pin_incorrect");
    await expect(client.loginPin("654321")).resolves.toBe("same-export-key");
    expect(fetcher).toHaveBeenCalledTimes(12);
    expect(String(fetcher.mock.calls[3][0])).toBe("https://account.example/opaque/pin-change/start");
    expect(String(fetcher.mock.calls[4][0])).toBe("https://account.example/opaque/pin-change/finish");
    expect(vault.values.get("sam-travels.account.recovery-key.v1:" + accountId)).toBe("K".repeat(43));
    expect(vault.values.get("sam-travels.opaque.export-key.v1:" + accountId)).toBe("same-export-key");
  });

  it("stores pending recovery in the existing vault, supports cancellation, and completes only after server cooldown", async () => {
    const vault = new MemoryVault();
    const opaque = {
      startClientRegistration: vi.fn(() => ({ clientRegistrationState: "recovery-state", registrationRequest: "recovery-request" })),
      finishClientRegistration: vi.fn(() => ({ registrationRecord: "pending-registration-record", exportKey: "new-export-key" })),
      startClientLogin: vi.fn(() => ({ clientLoginState: "login-state", startLoginRequest: "login-request" })),
      finishClientLogin: vi.fn(() => ({ finishLoginRequest: "valid-finish", exportKey: "new-export-key" })),
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ recoveryId: "recovery-1", registrationResponse: "registration-response", cooldownEndsAt: 1_800_000_000_000 }))
      .mockResolvedValueOnce(json({ cancelled: true }));
    const client = new DropboxOpaqueAccountClient(opaque, vault, accountId, sessionToken, "https://account.example", fetcher);
    const started = await client.beginPinRecovery("654321");
    expect(started).toMatchObject({ recoveryId: "recovery-1", cooldownEndsAt: 1_800_000_000_000 });
    expect(started.warning).toContain("current PIN remains active");
    expect(vault.values.get("sam-travels.pin-recovery.record.v1:" + accountId)).toBe("pending-registration-record");
    await client.cancelPinRecovery();
    expect(vault.values.has("sam-travels.pin-recovery.id.v1:" + accountId)).toBe(false);
    expect(vault.values.has("sam-travels.pin-recovery.record.v1:" + accountId)).toBe(false);
    expect(String(fetcher.mock.calls[0][0])).toBe("https://account.example/pin/recovery/start");
    expect(String(fetcher.mock.calls[1][0])).toBe("https://account.example/pin/recovery/cancel");
  });

  it("completes recovery with a fresh Dropbox session and logs in to retrieve the same ARK", async () => {
    const vault = new MemoryVault();
    vault.values.set("sam-travels.pin-recovery.id.v1:" + accountId, "recovery-2");
    vault.values.set("sam-travels.pin-recovery.record.v1:" + accountId, "recovered-registration-record");
    const opaque = {
      startClientRegistration: vi.fn(),
      finishClientRegistration: vi.fn(),
      startClientLogin: vi.fn(() => ({ clientLoginState: "login-state", startLoginRequest: "login-request" })),
      finishClientLogin: vi.fn(() => ({ finishLoginRequest: "valid-finish", exportKey: "recovered-export-key" })),
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ recovered: true }))
      .mockResolvedValueOnce(json({ challengeId: "123e4567-e89b-12d3-a456-426614174003", loginResponse: "login-response" }))
      .mockResolvedValueOnce(json({ authenticated: true, authorizationGrant: "R".repeat(43), pinChangeGrant: "C".repeat(43) }))
      .mockResolvedValueOnce(json({ accountRecoveryKey: "K".repeat(43) }));
    const client = new DropboxOpaqueAccountClient(opaque, vault, accountId, "N".repeat(43), "https://account.example", fetcher);
    await client.completePinRecovery("654321");
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(String(fetcher.mock.calls[0][0])).toBe("https://account.example/pin/recovery/complete");
    expect(String(fetcher.mock.calls[1][0])).toBe("https://account.example/opaque/login/start");
    expect(vault.values.get("sam-travels.account.recovery-key.v1:" + accountId)).toBe("K".repeat(43));
    expect(vault.values.has("sam-travels.pin-recovery.id.v1:" + accountId)).toBe(false);
  });
});
