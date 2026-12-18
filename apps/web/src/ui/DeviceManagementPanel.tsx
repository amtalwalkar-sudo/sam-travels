import { useEffect, useState } from "react";
import { createDropboxOpaqueAccountClient, type DropboxBackupSession } from "../backup-service";

type Device = {
  deviceId: string;
  label: string;
  status: "active" | "revoked";
  createdAt: number;
  lastSeenAt: number;
  revokedAt?: number;
};

export function DeviceManagementPanel({ session, onMessage }: {
  session: DropboxBackupSession;
  onMessage(message: string): void;
}) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    try {
      const accountId = await session.vault.get("sam-travels.account.dropbox-id.v1");
      const deviceId = accountId
        ? await session.vault.get("sam-travels.account.device-id.v1:" + accountId)
        : undefined;
      setCurrentDeviceId(deviceId ?? "");
      const client = await createDropboxOpaqueAccountClient(session);
      const result = await client.listDevices();
      setDevices(result.devices);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not load account devices");
    } finally { setBusy(false); }
  }

  useEffect(() => { void refresh(); }, [session]);

  async function revoke(device: Device) {
    if (device.deviceId === currentDeviceId || device.status !== "active") return;
    setBusy(true);
    try {
      const client = await createDropboxOpaqueAccountClient(session);
      await client.revokeDevice(device.deviceId);
      onMessage(device.label + " was revoked. Its account Worker session is blocked; Dropbox authorization, keys, and backup files already stored on that device cannot be remotely erased.");
      const result = await client.listDevices();
      setDevices(result.devices);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not revoke device");
    } finally { setBusy(false); }
  }

  return (
    <section className="account-device-panel" aria-labelledby="account-devices-heading">
      <div className="backup-divider" />
      <div className="backup-subheading">
        <h3 id="account-devices-heading">Devices</h3>
        <button className="backup-secondary" disabled={busy} onClick={() => void refresh()}>Refresh devices</button>
      </div>
      <p className="backup-empty">Devices are registered separately. Revoking one blocks its bound account Worker session without changing your PIN, account recovery key, or backups. It cannot remotely revoke that device’s Dropbox OAuth tokens or erase an ARK or backup files already stored on that device.</p>
      {devices.length === 0 ? <p className="backup-empty">No enrolled devices were found.</p> : devices.map(device => (
        <div className="backup-checkpoint" key={device.deviceId}>
          <div>
            <strong>{device.label}{device.deviceId === currentDeviceId ? " · This device" : ""}</strong>
            <small>{device.status === "active" ? "Active" : "Revoked"} · Last seen {new Date(device.lastSeenAt).toLocaleString()}</small>
          </div>
          {device.status === "active" && device.deviceId !== currentDeviceId && (
            <button className="backup-danger" disabled={busy} onClick={() => void revoke(device)}>Revoke device</button>
          )}
        </div>
      ))}
    </section>
  );
}
