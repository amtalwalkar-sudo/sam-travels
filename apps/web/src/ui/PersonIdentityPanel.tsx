import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { AdminIdentityPresentationAdapter, AdminIdentitySnapshot } from "../admin-identity-presentation-adapter";
import type { BusinessRoleV1 } from "../../../../packages/domain/src/person-identity";
import "./AdminFormControls.css";

export function PersonIdentityPanel({ adapter }: { adapter: AdminIdentityPresentationAdapter }) {
  const [snapshot, setSnapshot] = useState<AdminIdentitySnapshot>({
    people: [], drivers: [], links: {},
  });
  const [name, setName] = useState("");
  const [roles, setRoles] = useState<BusinessRoleV1[]>(["driver"]);
  const [selectedPerson, setSelectedPerson] = useState("");
  const [selectedRole, setSelectedRole] = useState<BusinessRoleV1>("driver");
  const [active, setActive] = useState("");
  const [message, setMessage] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [activating, setActivating] = useState(false);
  const [linkingDriverId, setLinkingDriverId] = useState("");
  const refreshRevision = useRef(0);

  const refresh = useCallback(async () => {
    const revision = ++refreshRevision.current;
    const next = await adapter.load();
    // A slower initial read must never overwrite a newer post-save snapshot.
    if (revision === refreshRevision.current) setSnapshot(next);
  }, [adapter]);

  useEffect(() => {
    const reload = () => { void refresh().catch(error => setMessage(error instanceof Error ? error.message : "Identity records unavailable.")); };
    window.addEventListener("admin-driver-records-updated", reload);
    reload();
    return () => window.removeEventListener("admin-driver-records-updated", reload);
  }, [refresh]);

  async function enroll(event: FormEvent) {
    event.preventDefault(); setEnrolling(true); setMessage("");
    try {
      await adapter.enroll({
        displayName: name.trim(), roles,
      });
      setName(""); setRoles(["driver"]);
      await refresh();
      setMessage("Person enrolled.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Person enrollment failed.");
    } finally { setEnrolling(false); }
  }

  async function link(driverId: string, personId: string) {
    setLinkingDriverId(driverId); setMessage("");
    try {
      await adapter.linkDriver({ driverId, personId });
      setSnapshot(current => ({ ...current, links: { ...current.links, [driverId]: personId } }));
      setMessage(personId ? "Driver profile link saved." : "Driver profile unlinked.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Driver link failed.");
    } finally { setLinkingDriverId(""); }
  }

  async function activate(event: FormEvent) {
    event.preventDefault(); setActivating(true); setMessage("");
    try {
      const values = new FormData(event.currentTarget as HTMLFormElement);
      const personId = String(values.get("personId") ?? selectedPerson);
      const role = String(values.get("role") ?? selectedRole) as BusinessRoleV1;
      if (!personId) throw new Error("Select a person before activating a role.");
      const actor = await adapter.activate({ personId, role });
      setActive(actor.actorId + " · " + actor.role);
      setActivating(false);
      setMessage("Role activated.");
    } catch (error) {
      setActive(""); setMessage(error instanceof Error ? error.message : "Role activation failed.");
    } finally { setActivating(false); }
  }

  return <section className="admin-capability-panel" aria-label="People and roles">
    <h3>People & roles</h3>
    <p className="admin-hint">One person can hold Driver and Admin roles under the same person ID.</p>
    <form className="admin-capability-form" onSubmit={enroll}>
      <label>Person name<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
      <div className="loan-form-grid">
        <label><input type="checkbox" checked={roles.includes("driver")} onChange={event =>
          setRoles(current => event.target.checked ? [...current.filter(role => role !== "driver"), "driver"] : current.filter(role => role !== "driver"))} /> Driver role</label>
        <label><input type="checkbox" checked={roles.includes("admin")} onChange={event =>
          setRoles(current => event.target.checked ? [...current.filter(role => role !== "admin"), "admin"] : current.filter(role => role !== "admin"))} /> Admin role</label>
      </div>
      <button className="admin-primary" disabled={enrolling || !name.trim() || !roles.length}>Enroll person</button>
    </form>
    {snapshot.drivers.map(driver => <label key={driver.driverId}>Link {driver.name} to person
      <select disabled={linkingDriverId === driver.driverId} value={snapshot.links[driver.driverId] ?? ""} onChange={event => void link(driver.driverId, event.target.value)}>
        <option value="">Not linked</option>
        {snapshot.people.filter(person => person.roles.includes("driver") && person.status === "active")
          .map(person => <option key={person.personId} value={person.personId}>{person.displayName}</option>)}
      </select>
    </label>)}
    <form className="admin-capability-form" onSubmit={activate}>
      <label>Select person<select name="personId" required disabled={activating} value={selectedPerson} onInput={event => setSelectedPerson(event.currentTarget.value)} onChange={event => setSelectedPerson(event.currentTarget.value)}>
        <option value="">Select person</option>
        {snapshot.people.filter(person => person.status === "active")
          .map(person => <option key={person.personId} value={person.personId}>{person.displayName}</option>)}
      </select></label>
      <label>Active role<select name="role" disabled={activating} value={selectedRole} onInput={event => setSelectedRole(event.currentTarget.value as BusinessRoleV1)} onChange={event => setSelectedRole(event.currentTarget.value as BusinessRoleV1)}>
        <option value="driver">Driver</option><option value="admin">Admin</option>
      </select></label>
      <button className="admin-primary" type="submit" disabled={activating}>Activate role</button>
      <button className="admin-secondary" type="button" disabled={activating} onClick={() => {
        adapter.clear(); setActive(""); setMessage("Role deactivated.");
      }}>Deactivate</button>
    </form>
    {active && <p className="admin-hint">Active: {active}</p>}
    {message && <p role="status" className="admin-hint">{message}</p>}
  </section>;
}
