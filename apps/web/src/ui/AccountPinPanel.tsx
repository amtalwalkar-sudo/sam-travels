import { useState } from "react";
import { createDropboxOpaqueAccountClient, requestDropboxIdentityChallenge, type DropboxBackupSession } from "../backup-service";
import type { DropboxOpaqueAccountClient } from "../../../../packages/features/backup";

type RecoveryStatus = { status: string; cooldownEndsAt?: number; cancellable?: boolean };

export function AccountPinPanel({ session, onMessage }: {
  session: DropboxBackupSession;
  onMessage(message: string): void;
}) {
  const [busy, setBusy] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [pinRecovery, setPinRecovery] = useState<RecoveryStatus | null>(null);

  async function verifyDropboxAccountAgain() {
    setBusy(true);
    try {
      const challenge = await requestDropboxIdentityChallenge(session.accountServiceUrl);
      window.location.assign(await session.client.beginAuthorization(challenge));
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not re-verify Dropbox ownership");
      setBusy(false);
    }
  }

  async function withOpaqueClient<T>(action: (client: DropboxOpaqueAccountClient) => Promise<T>): Promise<T> {
    return action(await createDropboxOpaqueAccountClient(session));
  }

  async function savePin() {
    setBusy(true);
    try {
      await withOpaqueClient(client => currentPin ? client.changePin(currentPin, newPin) : client.registerPin(newPin));
      setCurrentPin("");
      setNewPin("");
      onMessage(currentPin ? "PIN changed. The account recovery key is unchanged." : "Account PIN created.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not update account PIN");
    } finally { setBusy(false); }
  }

  async function startPinRecovery() {
    setBusy(true);
    try {
      const result = await withOpaqueClient(client => client.beginPinRecovery(newPin));
      setPinRecovery({ status: "pending", cooldownEndsAt: result.cooldownEndsAt, cancellable: true });
      setNewPin("");
      onMessage(result.warning + " Cooldown ends " + new Date(result.cooldownEndsAt).toLocaleString() + ".");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not start PIN recovery");
    } finally { setBusy(false); }
  }

  async function checkPinRecovery() {
    setBusy(true);
    try {
      const status = await withOpaqueClient(client => client.getPinRecoveryStatus());
      setPinRecovery(status);
      onMessage(status.status === "pending"
        ? "Recovery is pending; your current PIN remains active."
        : "No pending PIN recovery.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not check PIN recovery");
    } finally { setBusy(false); }
  }

  async function cancelPinRecovery() {
    setBusy(true);
    try {
      await withOpaqueClient(client => client.cancelPinRecovery());
      setPinRecovery({ status: "cancelled" });
      onMessage("PIN recovery cancelled. Your existing PIN remains active.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not cancel PIN recovery");
    } finally { setBusy(false); }
  }

  async function completePinRecovery() {
    setBusy(true);
    try {
      await withOpaqueClient(client => client.completePinRecovery(newPin));
      setPinRecovery({ status: "completed" });
      setNewPin("");
      onMessage("PIN recovered. Your existing account recovery key has been restored.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not complete PIN recovery");
    } finally { setBusy(false); }
  }

  return (
    <div className="account-pin-panel">
      <div className="backup-divider" />
      <h3>Account PIN</h3>
      <p className="backup-empty">Use one six-digit PIN for this Dropbox account. PIN changes and recovery preserve the same account recovery key. Re-verify Dropbox ownership if the account session has expired.</p>
      <button className="backup-secondary" disabled={busy} onClick={verifyDropboxAccountAgain}>Re-verify Dropbox ownership</button>
      <div className="backup-config">
        <label>Current PIN (blank only for first-time setup)<input type="password" inputMode="numeric" maxLength={6} value={currentPin} onChange={event => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="current-password" /></label>
        <label>New six-digit PIN<input type="password" inputMode="numeric" maxLength={6} value={newPin} onChange={event => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="new-password" /></label>
      </div>
      <div className="backup-actions">
        <button className="backup-primary" disabled={busy || newPin.length !== 6 || (!!currentPin && currentPin.length !== 6)} onClick={savePin}>{currentPin ? "Change PIN" : "Set up PIN"}</button>
        <button className="backup-secondary" disabled={busy || newPin.length !== 6} onClick={startPinRecovery}>Forgot PIN? Start recovery</button>
      </div>
      <div className="backup-actions">
        <button className="backup-secondary" disabled={busy} onClick={checkPinRecovery}>Check recovery status</button>
        {pinRecovery?.status === "pending" && pinRecovery.cancellable !== false && <button className="backup-secondary" disabled={busy} onClick={cancelPinRecovery}>Cancel recovery</button>}
      </div>
      {pinRecovery?.status === "pending" && <p className="backup-empty" role="status">Recovery is pending. Your current PIN remains active until {pinRecovery.cooldownEndsAt ? new Date(pinRecovery.cooldownEndsAt).toLocaleString() : "the cooldown ends"}. Cancel if you did not request this. Re-enter the same new PIN after the cooldown.</p>}
      {pinRecovery?.status === "pending" && pinRecovery.cancellable === false && <button className="backup-primary" disabled={busy || newPin.length !== 6} onClick={completePinRecovery}>Complete PIN recovery</button>}
    </div>
  );
}
