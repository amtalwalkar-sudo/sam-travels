import { useEffect, useState } from "react";
import { createDropboxOpaqueAccountClient, requestDropboxIdentityChallenge, type DropboxBackupSession } from "../backup-service";
import type { DropboxOpaqueAccountClient } from "../../../../packages/features/backup";

type RecoveryStatus = { status: string; cooldownEndsAt?: number; cancellable?: boolean };

export function AccountPinPanel({ session, onMessage, onAccountReady }: {
  session: DropboxBackupSession;
  onMessage(message: string): void;
  onAccountReady?(ready: boolean): void;
}) {
  const [busy, setBusy] = useState(false);
  const [registered, setRegistered] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [statusError, setStatusError] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [recoveryPin, setRecoveryPin] = useState("");
  const [pinRecovery, setPinRecovery] = useState<RecoveryStatus | null>(null);

  async function withOpaqueClient<T>(action: (client: DropboxOpaqueAccountClient) => Promise<T>): Promise<T> {
    return action(await createDropboxOpaqueAccountClient(session));
  }

  async function refreshStatus() {
    setBusy(true);
    setStatusError("");
    try {
      const client = await createDropboxOpaqueAccountClient(session);
      const [status, key, recovery] = await Promise.all([
        client.getPinStatus(),
        client.getStoredAccountRecoveryKey(),
        client.getPinRecoveryStatus(),
      ]);
      setRegistered(status.registered);
      setUnlocked(!!key);
      onAccountReady?.(!!key);
      setPinRecovery(recovery.status === "pending" ? recovery : null);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Could not load account security status";
      setStatusError(reason);
      onAccountReady?.(false);
    } finally { setBusy(false); }
  }

  useEffect(() => { void refreshStatus(); }, [session]);

  async function assertFreshDropboxVerification() {
    const stored = await session.vault.get("sam-travels.account.session.v1");
    const identity = stored ? JSON.parse(stored) as { verifiedAt?: unknown } : {};
    if (typeof identity.verifiedAt !== "number" || Date.now() - identity.verifiedAt > 5 * 60_000 || identity.verifiedAt > Date.now()) {
      throw new Error("Dropbox ownership must be re-verified immediately before this recovery step. Select Re-verify Dropbox ownership, then retry.");
    }
  }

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

  async function unlockAccount() {
    setBusy(true);
    try {
      await withOpaqueClient(client => client.loginPin(currentPin));
      setCurrentPin("");
      setUnlocked(true);
      onAccountReady?.(true);
      onMessage("Account unlocked on this device. The account key is protected in secure local storage.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not unlock account");
    } finally { setBusy(false); }
  }

  async function savePin() {
    setBusy(true);
    try {
      await withOpaqueClient(client => registered
        ? client.changePin(currentPin, newPin)
        : client.registerPin(newPin));
      setCurrentPin("");
      setRecoveryPin("");
      setRegistered(true);
      setUnlocked(true);
      onAccountReady?.(true);
      onMessage(registered
        ? "PIN changed. The account recovery key and encrypted backups are unchanged."
        : "Account PIN created and account unlocked on this device.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not update account PIN");
    } finally { setBusy(false); }
  }

  async function startPinRecovery() {
    setBusy(true);
    try {
      await assertFreshDropboxVerification();
      const result = await withOpaqueClient(client => client.beginPinRecovery(recoveryPin));
      setPinRecovery({ status: "pending", cooldownEndsAt: result.cooldownEndsAt, cancellable: true });
      setRecoveryPin("");
      onMessage(result.warning + " Cooldown ends " + new Date(result.cooldownEndsAt).toLocaleString() + ".");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not start PIN recovery");
    } finally { setBusy(false); }
  }

  async function checkPinRecovery() {
    setBusy(true);
    try {
      const status = await withOpaqueClient(client => client.getPinRecoveryStatus());
      setPinRecovery(status.status === "pending" ? status : null);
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
      await assertFreshDropboxVerification();
      await withOpaqueClient(client => client.completePinRecovery(recoveryPin));
      setPinRecovery({ status: "completed" });
      setRecoveryPin("");
      setRegistered(true);
      setUnlocked(true);
      onAccountReady?.(true);
      onMessage("PIN recovered. Your existing account recovery key has been restored.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Could not complete PIN recovery");
    } finally { setBusy(false); }
  }

  return (
    <div className="account-pin-panel">
      <div className="backup-divider" />
      <h3>Account PIN</h3>
      <p className="backup-empty">One six-digit PIN protects this Dropbox account on new devices. After unlocking, this device keeps the account key in its existing secure vault, so normal daily use does not ask for the PIN again.</p>
      {statusError ? (
        <div role="alert" className="backup-empty">
          <p>{statusError}</p>
          <button className="backup-secondary" disabled={busy} onClick={() => void refreshStatus()}>Retry account status</button>
          <button className="backup-secondary" disabled={busy} onClick={verifyDropboxAccountAgain}>Re-verify Dropbox ownership</button>
        </div>
      ) : registered === null ? (
        <p className="backup-empty" role="status">Checking account security…</p>
      ) : !registered ? (
        <>
          <div className="backup-config">
            <label>Choose a six-digit PIN<input aria-label="New six-digit PIN" type="password" inputMode="numeric" maxLength={6} value={newPin} onChange={event => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="new-password" /></label>
          </div>
          <button className="backup-primary" disabled={busy || newPin.length !== 6} onClick={savePin}>Set up account PIN</button>
        </>
      ) : !unlocked ? (
        <>
          <p className="backup-empty">This Dropbox account already has a PIN. Enter it to unlock the account on this device.</p>
          <div className="backup-config">
            <label>Six-digit account PIN<input aria-label="Account PIN" type="password" inputMode="numeric" maxLength={6} value={currentPin} onChange={event => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="current-password" /></label>
          </div>
          <button className="backup-primary" disabled={busy || currentPin.length !== 6} onClick={unlockAccount}>Unlock account</button>
        </>
      ) : (
        <>
          <p className="backup-empty" role="status">Account is unlocked on this device. Your PIN is not stored; the account key is held in secure local storage.</p>
          <div className="backup-config">
            <label>Current PIN<input aria-label="Current PIN" type="password" inputMode="numeric" maxLength={6} value={currentPin} onChange={event => setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="current-password" /></label>
            <label>New six-digit PIN<input aria-label="New six-digit PIN" type="password" inputMode="numeric" maxLength={6} value={newPin} onChange={event => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="new-password" /></label>
          </div>
          <button className="backup-primary" disabled={busy || currentPin.length !== 6 || newPin.length !== 6} onClick={savePin}>Change PIN</button>
        </>
      )}
      <div className="backup-divider" />
      <h3>Forgotten PIN recovery</h3>
      <p className="backup-empty">Recovery requires a fresh Dropbox ownership check. A 24-hour in-app warning window lets you cancel an unexpected request; the existing PIN remains active until recovery completes.</p>
      <button className="backup-secondary" disabled={busy} onClick={verifyDropboxAccountAgain}>Re-verify Dropbox ownership</button>
      <div className="backup-config">
        <label>New six-digit PIN for recovery<input aria-label="Recovery new six-digit PIN" type="password" inputMode="numeric" maxLength={6} value={recoveryPin} onChange={event => setRecoveryPin(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="new-password" /></label>
      </div>
      <div className="backup-actions">
        <button className="backup-secondary" disabled={busy || !registered || recoveryPin.length !== 6} onClick={startPinRecovery}>Start PIN recovery</button>
        <button className="backup-secondary" disabled={busy} onClick={checkPinRecovery}>Check recovery status</button>
        {pinRecovery?.status === "pending" && pinRecovery.cancellable !== false && (
          <button className="backup-secondary" disabled={busy} onClick={cancelPinRecovery}>Cancel recovery</button>
        )}
      </div>
      {pinRecovery?.status === "pending" && (
        <p className="backup-empty" role="status">
          Recovery is pending. Your current PIN remains active until {pinRecovery.cooldownEndsAt ? new Date(pinRecovery.cooldownEndsAt).toLocaleString() : "the cooldown ends"}.
          {pinRecovery.cancellable === false ? " The cooldown has ended; enter the same new PIN to complete recovery." : " Cancel if you did not request this."}
        </p>
      )}
      {pinRecovery?.status === "pending" && pinRecovery.cancellable === false && (
        <button className="backup-primary" disabled={busy || recoveryPin.length !== 6} onClick={completePinRecovery}>Complete PIN recovery</button>
      )}
    </div>
  );
}
