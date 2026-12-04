import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AdminIdentityPresentationAdapter, AdminIdentitySnapshot } from "../admin-identity-presentation-adapter";
import "./AdminFormControls.css";

/**
 * The current single-operator setup needs one Admin name at first use.
 * Driver role membership and the Driver-profile link are added automatically
 * when the single active Driver and Vehicle are both present.
 */
export function PersonIdentityPanel({ adapter }: { adapter: AdminIdentityPresentationAdapter }) {
  const [snapshot, setSnapshot] = useState<AdminIdentitySnapshot>({ people: [], drivers: [], links: {} });
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSnapshot(await adapter.load());
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Admin identity could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [adapter]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await adapter.enroll({ displayName: name.trim(), roles: ["admin"] });
      setName("");
      await refresh();
      setMessage("Admin identity saved. Driver identity and Work assignment will be completed automatically.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Admin identity could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const activeAdmins = snapshot.people.filter(person =>
    person.status === "active" && person.roles.includes("admin"));

  return <section className="admin-capability-panel" aria-label="Admin identity setup">
    <h3>Admin identity</h3>
    {loading ? <p className="admin-hint">Loading Admin identity…</p> : activeAdmins.length === 1 ? (
      <>
        <p className="admin-hint">Admin: <strong>{activeAdmins[0].displayName}</strong>. This identity will also be linked to the single Driver automatically.</p>
      </>
    ) : activeAdmins.length > 1 ? (
      <p className="admin-message" role="alert">Multiple active Admin identities exist. The app will not guess which person should operate the single-driver setup.</p>
    ) : (
      <form className="admin-capability-form" onSubmit={save}>
        <label>Admin name<input required maxLength={120} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
        <div className="loan-form-actions"><button className="admin-primary" disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save Admin name"}</button></div>
        <small className="admin-hint">Enter the name of the person who is both Driver and Admin. No role or vehicle selection is needed.</small>
      </form>
    )}
    {message && <p className="admin-message" role="status">{message}</p>}
  </section>;
}
