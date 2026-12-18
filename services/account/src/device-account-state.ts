import type { DurableObjectState } from "./index";

type AccountDevice = {
  schemaVersion: 1;
  deviceId: string;
  accountId: string;
  label: string;
  publicKey: string;
  status: "active" | "revoked";
  createdAt: number;
  lastSeenAt: number;
  revokedAt?: number;
};

const DEVICES_KEY = "account:devices";

function validPublicKey(serialized: string): boolean {
  try {
    const value = JSON.parse(serialized) as Record<string, unknown>;
    return value.kty === "EC" && value.crv === "P-256" &&
      typeof value.x === "string" && /^[A-Za-z0-9_-]{43}$/.test(value.x) &&
      typeof value.y === "string" && /^[A-Za-z0-9_-]{43}$/.test(value.y);
  } catch { return false; }
}

/** Account-scoped device registry. Revocation is checked by the Worker on every authenticated request. */
export async function handleAccountDeviceRequest(
  state: DurableObjectState,
  request: Request,
  path: string,
): Promise<Response> {
  const accountId = new URL(request.url).searchParams.get("account") ?? "";
  if (!/^dbid:[A-Za-z0-9_-]{8,}$/.test(accountId)) {
    return Response.json({ error: "account_identity_invalid" }, { status: 401 });
  }
  const json = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
  let body: Record<string, unknown> = {};
  if (request.method === "POST") {
    try {
      const raw = await request.text();
      if (raw.length > 8_192) return json({ error: "request_too_large" }, 413);
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ error: "invalid_request" }, 400);
      body = parsed as Record<string, unknown>;
    } catch { return json({ error: "invalid_request" }, 400); }
  }

  if (path === "/devices/register") {
    const publicKey = typeof body.publicKey === "string" ? body.publicKey : "";
    const label = typeof body.label === "string" ? body.label.trim().slice(0, 80) : "";
    if (!validPublicKey(publicKey) || !label) return json({ error: "device_registration_invalid" }, 400);
    const result = await state.storage.transaction(async txn => {
      const devices = await txn.get<AccountDevice[]>(DEVICES_KEY) ?? [];
      const existing = devices.find(device => device.publicKey === publicKey);
      if (existing?.status === "revoked") return { error: "device_revoked" as const };
      if (existing) {
        const updated = { ...existing, label, lastSeenAt: Date.now() };
        await txn.put(DEVICES_KEY, devices.map(device => device.deviceId === existing.deviceId ? updated : device));
        return { deviceId: existing.deviceId };
      }
      const now = Date.now();
      const device: AccountDevice = {
        schemaVersion: 1, deviceId: crypto.randomUUID(), accountId, label, publicKey,
        status: "active", createdAt: now, lastSeenAt: now,
      };
      await txn.put(DEVICES_KEY, [...devices, device]);
      return { deviceId: device.deviceId };
    });
    return "error" in result ? json({ error: result.error }, 409) : json(result);
  }

  if (path === "/devices/list") {
    const devices = await state.storage.get<AccountDevice[]>(DEVICES_KEY) ?? [];
    return json({ devices: devices.map(({ deviceId, label, status, createdAt, lastSeenAt, revokedAt }) =>
      ({ deviceId, label, status, createdAt, lastSeenAt, ...(revokedAt ? { revokedAt } : {}) })) });
  }

  if (path === "/devices/revoke") {
    const deviceId = typeof body.deviceId === "string" ? body.deviceId : "";
    if (!/^[0-9a-f-]{36}$/i.test(deviceId)) return json({ error: "device_id_invalid" }, 400);
    const result = await state.storage.transaction(async txn => {
      const devices = await txn.get<AccountDevice[]>(DEVICES_KEY) ?? [];
      const device = devices.find(item => item.deviceId === deviceId);
      if (!device) return "not_found" as const;
      if (device.status === "revoked") return "already_revoked" as const;
      await txn.put(DEVICES_KEY, devices.map(item => item.deviceId === deviceId
        ? { ...item, status: "revoked" as const, revokedAt: Date.now() }
        : item));
      return "revoked" as const;
    });
    if (result === "not_found") return json({ error: "device_not_found" }, 404);
    return json({ revoked: true, alreadyRevoked: result === "already_revoked" });
  }

  if (path === "/devices/authorize") {
    const deviceId = new URL(request.url).searchParams.get("deviceId") ?? "";
    const active = await state.storage.transaction(async txn => {
      const devices = await txn.get<AccountDevice[]>(DEVICES_KEY) ?? [];
      const device = devices.find(item => item.deviceId === deviceId && item.status === "active");
      if (!device) return false;
      await txn.put(DEVICES_KEY, devices.map(item => item.deviceId === deviceId
        ? { ...item, lastSeenAt: Date.now() }
        : item));
      return true;
    });
    return active ? json({ active: true }) : json({ error: "device_revoked_or_unknown" }, 403);
  }

  return json({ error: "not_found" }, 404);
}
