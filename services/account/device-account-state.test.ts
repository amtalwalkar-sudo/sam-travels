import { describe, expect, it } from "vitest";
import { handleAccountDeviceRequest } from "./src/device-account-state";
import type { DurableObjectState, DurableObjectStorage, DurableObjectTransaction } from "./src/index";

class MemoryStorage implements DurableObjectStorage {
  values = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> { return this.values.get(key) as T | undefined; }
  async put<T>(key: string, value: T): Promise<void> { this.values.set(key, value); }
  async delete(key: string): Promise<boolean> { return this.values.delete(key); }
  async transaction<T>(callback: (txn: DurableObjectTransaction) => Promise<T>): Promise<T> { return callback(this); }
}

const accountId = "dbid:VerifiedDropboxSubject";
const publicKey = JSON.stringify({ kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) });
function request(path: string, body: unknown = {}) {
  return new Request("https://account-state.internal" + path + "?account=" + encodeURIComponent(accountId), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

describe("account-scoped device registry", () => {
  it("enrolls one device, lists metadata, and idempotently revokes it", async () => {
    const state: DurableObjectState = { storage: new MemoryStorage() };
    const registered = await handleAccountDeviceRequest(state, request("/devices/register", {
      publicKey, label: "Android app",
    }), "/devices/register");
    expect(registered.status).toBe(200);
    const { deviceId } = await registered.json() as { deviceId: string };
    expect(deviceId).toMatch(/^[0-9a-f-]{36}$/i);

    const repeated = await handleAccountDeviceRequest(state, request("/devices/register", {
      publicKey, label: "Android app",
    }), "/devices/register");
    await expect(repeated.json()).resolves.toEqual({ deviceId });

    const listed = await handleAccountDeviceRequest(state, request("/devices/list"), "/devices/list");
    const listedBody = await listed.json() as { devices: Array<{ deviceId: string; label: string; status: string; lastSeenAt: number }> };
    expect(listedBody.devices).toMatchObject([{ deviceId, label: "Android app", status: "active" }]);
    const initialLastSeenAt = listedBody.devices.find(device => device.deviceId === deviceId)!.lastSeenAt;
    const activeAuthorization = await handleAccountDeviceRequest(
      state,
      new Request("https://account-state.internal/devices/authorize?account=" + encodeURIComponent(accountId) + "&deviceId=" + deviceId, { method: "POST", body: "{}" }),
      "/devices/authorize",
    );
    expect(activeAuthorization.status).toBe(200);
    const refreshedList = await handleAccountDeviceRequest(state, request("/devices/list"), "/devices/list");
    const refreshedDevices = (await refreshedList.json() as { devices: Array<{ deviceId: string; lastSeenAt: number }> }).devices;
    expect(refreshedDevices.find(device => device.deviceId === deviceId)?.lastSeenAt).toBeGreaterThanOrEqual(initialLastSeenAt);

    const revoked = await handleAccountDeviceRequest(state, request("/devices/revoke", { deviceId }), "/devices/revoke");
    await expect(revoked.json()).resolves.toEqual({ revoked: true, alreadyRevoked: false });
    const repeatedRevoke = await handleAccountDeviceRequest(state, request("/devices/revoke", { deviceId }), "/devices/revoke");
    await expect(repeatedRevoke.json()).resolves.toEqual({ revoked: true, alreadyRevoked: true });

    const authorization = await handleAccountDeviceRequest(
      state,
      new Request("https://account-state.internal/devices/authorize?account=" + encodeURIComponent(accountId) + "&deviceId=" + deviceId, { method: "POST", body: "{}" }),
      "/devices/authorize",
    );
    expect(authorization.status).toBe(403);
  });

  it("rejects malformed public keys and does not permit re-enrolling a revoked key", async () => {
    const state: DurableObjectState = { storage: new MemoryStorage() };
    const invalid = await handleAccountDeviceRequest(state, request("/devices/register", {
      publicKey: "not-a-public-key", label: "Browser",
    }), "/devices/register");
    expect(invalid.status).toBe(400);

    const registered = await handleAccountDeviceRequest(state, request("/devices/register", {
      publicKey, label: "Browser",
    }), "/devices/register");
    const { deviceId } = await registered.json() as { deviceId: string };
    await handleAccountDeviceRequest(state, request("/devices/revoke", { deviceId }), "/devices/revoke");
    const reEnroll = await handleAccountDeviceRequest(state, request("/devices/register", {
      publicKey, label: "Browser",
    }), "/devices/register");
    expect(reEnroll.status).toBe(409);
    await expect(reEnroll.json()).resolves.toEqual({ error: "device_revoked" });
  });
});
