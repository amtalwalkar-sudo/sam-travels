import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { AdminPresentationServices, DriverRecordV1 } from "../../../../packages/application/src";
import { DRIVER_FORM_V1 } from "../../../../packages/application/src";
import { useAdminDriverServices } from "./admin-services-context";
import { useWorkApplicationRuntime } from "./work-application-runtime-context";
import "./AdminFormControls.css";

type Driver = Awaited<ReturnType<AdminPresentationServices["driverRecords"]["list"]>>[number];
export function DriverSection({ autoStartOnEmpty = false, onSummaryChange }: { autoStartOnEmpty?: boolean; onSummaryChange?: (summary: string) => void }) {
  const services = useAdminDriverServices();
  const workRuntime = useWorkApplicationRuntime();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [editing, setEditing] = useState<Driver | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ name: "", licenceNumber: "", licenceExpiryDate: "", mobileNumber: "", lifecycleState: "active" as DriverRecordV1["lifecycleState"] });
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof services.formRuntime.open>>>();
  const copyRef = useRef<Awaited<ReturnType<typeof services.formRuntime.open>> | undefined>(undefined);
  const updateQueue = useRef<Promise<void>>(Promise.resolve());
  const [selectedWorkDriverId, setSelectedWorkDriverId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [loaded, setLoaded] = useState(false);
  const autoStartAttempted = useRef(false);
  const refresh = useCallback(async () => {
    try {
      const [d, selected] = await Promise.all([services.driverRecords.list(), services.workDriverSelection.getSelectedDriver().catch(() => undefined)]);
      setDrivers(d); setSelectedWorkDriverId(selected?.driverId ?? "");
      const operating = d.find(driver => driver.data.driverId === selected?.driverId && driver.data.lifecycleState === "active")
        ?? d.find(driver => driver.data.lifecycleState === "active");
      onSummaryChange?.(operating?.data.name ?? "");
      setLoaded(true);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not load drivers."); setLoaded(true); }
  }, [services, onSummaryChange]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (autoStartOnEmpty && loaded && drivers.length === 0 && !formOpen && !autoStartAttempted.current) {
      autoStartAttempted.current = true;
      void startEdit();
    }
  }, [autoStartOnEmpty, loaded, drivers.length, formOpen]);
  useEffect(() => {
    const refreshOperatingSetup = () => { void refresh(); };
    window.addEventListener("work-operating-configuration-ready", refreshOperatingSetup);
    window.addEventListener("work-operating-configuration-failed", refreshOperatingSetup);
    return () => {
      window.removeEventListener("work-operating-configuration-ready", refreshOperatingSetup);
      window.removeEventListener("work-operating-configuration-failed", refreshOperatingSetup);
    };
  }, [refresh]);

  async function startEdit(driver?: Driver) {
    updateQueue.current = Promise.resolve();
    const instanceId = driver?.data.driverId ?? "new:" + crypto.randomUUID();
    let workingCopy = await services.formRuntime.open(DRIVER_FORM_V1, instanceId);
    const initial: Record<string, unknown> = driver ? {
      name: driver.data.name, licenceNumber: driver.data.licenceNumber ?? "",
      licenceExpiryDate: driver.data.licenceExpiryDate ?? "", mobileNumber: driver.data.mobileNumber ?? "",
      lifecycleState: driver.data.lifecycleState, _selectedForWork: driver.data.selectedForWork ?? false,
      _recordRevision: driver.revision,
    } : { name: "", licenceNumber: "", licenceExpiryDate: "", mobileNumber: "", lifecycleState: "active", _selectedForWork: false };
    for (const [field, value] of Object.entries(initial)) {
      if (workingCopy.values[field] === undefined) workingCopy = await services.formRuntime.update(DRIVER_FORM_V1, workingCopy, field, value);
    }
    copyRef.current = workingCopy; setCopy(workingCopy); setEditing(driver ?? null);
    setForm({
      name: String(initial.name ?? ""), licenceNumber: String(initial.licenceNumber ?? ""),
      licenceExpiryDate: String(initial.licenceExpiryDate ?? ""), mobileNumber: String(initial.mobileNumber ?? ""),
      lifecycleState: initial.lifecycleState as DriverRecordV1["lifecycleState"],
    });
    setFormOpen(true); setMessage("");
  }

  function updateField(field: keyof typeof form, value: string) {
    setForm(previous => ({ ...previous, [field]: value }));
    updateQueue.current = updateQueue.current.then(async () => {
      const current = copyRef.current;
      if (!current) return;
      const next = await services.formRuntime.update(DRIVER_FORM_V1, current, field, value);
      copyRef.current = next; setCopy(next);
    }).catch(error => setMessage(error instanceof Error ? error.message : "Driver draft could not be saved."));
  }

  function closeForm() {
    setEditing(null); setForm({ name: "", licenceNumber: "", licenceExpiryDate: "", mobileNumber: "", lifecycleState: "active" });
    setFormOpen(false); setCopy(undefined); copyRef.current = undefined;
  }

  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMessage("");
    try {
      await updateQueue.current;
      if (editing && form.lifecycleState !== editing.data.lifecycleState && (await workRuntime.snapshot()).state !== "idle") {
        throw new Error("operating_configuration_locked_during_shift");
      }
      const current = copyRef.current;
      if (!current) throw new Error("driver_form_not_ready");
      if (form.lifecycleState === "active") {
        const activeDrivers = await services.driverRecords.list();
        if (activeDrivers.some(row => row.data.lifecycleState === "active" && row.data.driverId !== editing?.data.driverId)) {
          throw new Error("operating_driver_already_configured");
        }
      }
      if (editing && form.lifecycleState === "inactive") {
        const history = await services.driverAssignments.getHistory(editing.data.driverId);
        if (history?.data.assignments.some(item => !item.unassignedAt)) {
          await services.driverAssignments.unassign({ driverId: editing.data.driverId, expectedRevision: history.revision, unassignedAt: new Date().toISOString() });
        }
      }
      await services.formRuntime.save(DRIVER_FORM_V1, current);
      await new Promise<void>((resolve, reject) => {
        window.dispatchEvent(new CustomEvent("work-operating-configuration-updated", {
          detail: { complete: (error?: unknown) => error ? reject(error) : resolve() },
        }));
      });
      closeForm(); setMessage(editing ? "Driver updated." : "Driver created."); await refresh();
    } catch (e) {
      const current = copyRef.current;
      if (current) {
        try {
          const pending = await services.formRuntime.open(DRIVER_FORM_V1, current.instanceId);
          copyRef.current = pending; setCopy(pending);
        } catch {
          // Preserve the original failure; a later form reopen can recover the durable copy.
        }
      }
      setMessage(e instanceof Error ? e.message : "Driver could not be saved.");
    }
    finally { setBusy(false); }
  }

  const operatingDriver = drivers.find(driver => driver.data.driverId === selectedWorkDriverId && driver.data.lifecycleState === "active")
    ?? drivers.find(driver => driver.data.lifecycleState === "active");

  return <div className="admin-capability-panel">
    <p className="admin-hint">Driver profile, licence and contact details belong to the Driver. The single active Driver is used automatically for Work; no Admin person, role or manual driver selection is required.</p>
    {!formOpen && !operatingDriver && <button className="admin-primary" type="button" onClick={() => { void startEdit(); }}>Set up driver</button>}
    {formOpen && <form className="admin-capability-form" onSubmit={save}>
      <div className="loan-form-grid">
        <label>Driver name<input required maxLength={120} disabled={busy || copy?.status === "pending"} value={form.name} onChange={e=>updateField("name",e.target.value)} /></label>
        <label>Driving licence number<input maxLength={64} disabled={busy || copy?.status === "pending"} value={form.licenceNumber} onChange={e=>updateField("licenceNumber",e.target.value)} /></label>
        <label>Licence expiry date<input type="date" disabled={busy || copy?.status === "pending"} value={form.licenceExpiryDate} onChange={e=>updateField("licenceExpiryDate",e.target.value)} /></label>
        <label>Mobile number<input maxLength={32} disabled={busy || copy?.status === "pending"} value={form.mobileNumber} onChange={e=>updateField("mobileNumber",e.target.value)} /></label>
        <label>Status<select disabled={busy || copy?.status === "pending"} value={form.lifecycleState} onChange={e=>updateField("lifecycleState",e.target.value as DriverRecordV1["lifecycleState"])}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      </div>
      <div className="loan-form-actions"><button className="admin-primary" disabled={busy || !copy}>{busy ? "Saving…" : "Save driver"}</button><button className="admin-secondary" type="button" disabled={busy || copy?.status === "pending"} onClick={closeForm}>Cancel</button></div>
      {copy && <small className="admin-hint">Draft status · {copy.status.replaceAll("_", " ")} · revision {copy.revision}</small>}
    </form>}
    {!operatingDriver ? <p className="admin-hint">Set up the business’s single Driver profile to use Work.</p> : <article className="admin-capability-record">
      <div style={{flex:1}}>
        <strong>{operatingDriver.data.name}</strong>
        <small>{operatingDriver.data.mobileNumber ?? "No mobile"} · Licence {operatingDriver.data.licenceNumber ?? "not recorded"}{operatingDriver.data.licenceExpiryDate ? " · Expires "+operatingDriver.data.licenceExpiryDate : ""}</small>
        <small>{operatingDriver.data.lifecycleState} · Single Driver used for Work</small>
      </div>
      <button className="admin-secondary" type="button" onClick={()=>{ void startEdit(operatingDriver); }}>Edit driver</button>
    </article>}
    {message && <p className="admin-message" role="status">{message}</p>}
  </div>;
}
