import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { AdminPresentationServices, DriverRecordV1 } from "../../../../packages/application/src";
import { DRIVER_FORM_V1 } from "../../../../packages/application/src";
import { useAdminDriverServices } from "./admin-services-context";
import { useWorkApplicationRuntime } from "./work-application-runtime-context";
import "./AdminFormControls.css";

type Driver = Awaited<ReturnType<AdminPresentationServices["driverRecords"]["list"]>>[number];
type Vehicle = Awaited<ReturnType<AdminPresentationServices["vehicles"]["list"]>>[number];
export function DriverSection() {
  const services = useAdminDriverServices();
  const workRuntime = useWorkApplicationRuntime();
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [histories, setHistories] = useState<Record<string, Awaited<ReturnType<AdminPresentationServices["driverAssignments"]["getHistory"]>>>>({});
  const [editing, setEditing] = useState<Driver | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ name: "", licenceNumber: "", licenceExpiryDate: "", mobileNumber: "", lifecycleState: "active" as DriverRecordV1["lifecycleState"] });
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof services.formRuntime.open>>>();
  const copyRef = useRef<Awaited<ReturnType<typeof services.formRuntime.open>> | undefined>(undefined);
  const updateQueue = useRef<Promise<void>>(Promise.resolve());
  const draftWriteSequence = useRef(0);
  const [selectedWorkDriverId, setSelectedWorkDriverId] = useState("");
  const [busy, setBusy] = useState(false);
  const [saveStage, setSaveStage] = useState("idle");
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    try {
      const [d,v] = await Promise.all([services.driverRecords.list(), services.vehicles.list()]);
      const selected = await services.workDriverSelection.getSelectedDriver().catch(() => undefined);
      const hs = await Promise.all(d.map(async x => [x.data.driverId, await services.driverAssignments.getHistory(x.data.driverId)] as const));
      setDrivers(d); setVehicles(v); setHistories(Object.fromEntries(hs)); setSelectedWorkDriverId(selected?.driverId ?? "");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not load drivers."); }
  }, [services]);
  useEffect(() => {
    void refresh();
    window.addEventListener("admin-vehicle-records-updated", refresh);
    return () => window.removeEventListener("admin-vehicle-records-updated", refresh);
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
    const sequence = ++draftWriteSequence.current;
    document.documentElement.dataset.driverDraftQueued = String(sequence);
    updateQueue.current = updateQueue.current.then(async () => {
      document.documentElement.dataset.driverDraftActive = String(sequence);
      const current = copyRef.current;
      if (!current) { document.documentElement.dataset.driverDraftCompleted = String(sequence); return; }
      const next = await services.formRuntime.update(DRIVER_FORM_V1, current, field, value);
      copyRef.current = next; setCopy(next);
      document.documentElement.dataset.driverDraftCompleted = String(sequence);
    }).catch(error => { document.documentElement.dataset.driverDraftFailed = String(sequence); setMessage(error instanceof Error ? error.message : "Driver draft could not be saved."); });
  }

  function closeForm() {
    setEditing(null); setForm({ name: "", licenceNumber: "", licenceExpiryDate: "", mobileNumber: "", lifecycleState: "active" });
    setFormOpen(false); setCopy(undefined); copyRef.current = undefined;
  }

  async function save(e: FormEvent) {
    e.preventDefault(); const formElement = e.currentTarget as HTMLFormElement; setBusy(true); setSaveStage("waiting_for_draft_writes"); formElement.dataset.saveStage = "waiting_for_draft_writes"; setMessage("");
    try {
      await updateQueue.current;
      formElement.dataset.saveStage = "draft_writes_complete";
      setSaveStage("checking_operating_state"); formElement.dataset.saveStage = "checking_operating_state";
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
      setSaveStage("shared_form_submission"); formElement.dataset.saveStage = "shared_form_submission";
      await services.formRuntime.save(DRIVER_FORM_V1, current);
      setSaveStage("shared_form_completed"); formElement.dataset.saveStage = "shared_form_completed";
      closeForm(); await refresh(); window.dispatchEvent(new Event("admin-driver-records-updated")); setBusy(false); setMessage(editing ? "Driver updated." : "Driver created.");
    } catch (e) { setSaveStage("failed"); formElement.dataset.saveStage = "failed"; setMessage(e instanceof Error ? e.message : "Driver could not be saved."); }
    finally { setBusy(false); }
  }

  async function configureOperatingPair(driver: Driver) {
    if (driver.data.lifecycleState !== "active") return;
    setBusy(true); setMessage("");
    try {
      setMessage("Checking Work shift state…");
      // A first-time Work setup cannot have an active shift: shift_start requires
      // an existing selected Driver and Vehicle assignment. Avoid blocking the
      // initial setup flow on a redundant native snapshot read.
      if (selectedWorkDriverId && (await workRuntime.snapshot()).state !== "idle") {
        throw new Error("operating_configuration_locked_during_shift");
      }
      setMessage("Checking the active Driver and Vehicle…");
      const [allDrivers, allVehicles] = await Promise.all([services.driverRecords.list(), services.vehicles.list()]);
      const activeDrivers = allDrivers.filter(row => row.data.lifecycleState === "active");
      const activeVehicles = allVehicles.filter(row => row.data.lifecycleState === "active");
      if (activeDrivers.length !== 1 || activeDrivers[0].data.driverId !== driver.data.driverId) {
        throw new Error("operating_driver_missing_or_ambiguous");
      }
      if (activeVehicles.length !== 1) throw new Error("operating_vehicle_missing_or_ambiguous");
      const vehicle = activeVehicles[0];
      const configuredAt = new Date().toISOString();
      setMessage("Checking existing vehicle assignments…");
      const histories = await services.driverAssignments.list();
      for (const history of histories) {
        const current = history.data.assignments.find(item => !item.unassignedAt);
        if (current && history.data.driverId !== driver.data.driverId) {
          await services.driverAssignments.unassign({
            driverId: history.data.driverId, expectedRevision: history.revision, unassignedAt: configuredAt,
          });
        }
      }
      setMessage("Saving the Driver–Vehicle assignment…");
      const history = await services.driverAssignments.getHistory(driver.data.driverId);
      const current = history?.data.assignments.find(item => !item.unassignedAt);
      if (!current || current.vehicleId !== vehicle.id) {
        await services.driverAssignments.assign({
          driverId: driver.data.driverId, vehicleId: vehicle.id, assignmentId: crypto.randomUUID(),
          assignedAt: configuredAt, source: services.recordSource,
        });
      }
      setMessage("Selecting the Driver for Work…");
      await services.workDriverSelection.selectDriver(driver.data.driverId, services.recordSource);
      // The assignment and selected-driver record are already committed. Reflect
      // that successful command immediately instead of making its completion
      // depend on a second, read-only refresh of every driver's history.
      setSelectedWorkDriverId(driver.data.driverId);
      window.dispatchEvent(new Event("work-operating-configuration-updated"));
      setMessage(driver.data.name + " is configured with " + vehicle.data.registrationNumber + " for Work.");
      setBusy(false);
      void refresh();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Operating configuration could not be saved."); }
    finally { setBusy(false); }
  }
  const activeDriverCount = drivers.filter(row => row.data.lifecycleState === "active").length;
  const activeVehicleCount = vehicles.filter(row => row.data.lifecycleState === "active").length;
  const operatingPairReady = activeDriverCount === 1 && activeVehicleCount === 1;
  return <div className="admin-capability-panel">
    <p className="admin-hint">Configure one active Driver with the single active Vehicle. Assignment history is retained for reference; routine driver and vehicle reassignment is not part of daily operations.</p>
    <p className="admin-message" role="status">
      Work setup {operatingPairReady ? "is ready to configure" : "is blocked"}: {activeDriverCount} active Driver record(s), {activeVehicleCount} active Vehicle record(s). Exactly one of each is required.
      {activeDriverCount === 0 ? " Add or activate a Driver in this section." : activeDriverCount > 1 ? " Deactivate the extra active Driver records." : ""}
      {activeVehicleCount === 0 ? " Open the Vehicle section and add or activate the operating Vehicle." : activeVehicleCount > 1 ? " Deactivate the extra active Vehicle records in the Vehicle section." : ""}
    </p>
    {!formOpen && <button className="admin-primary" type="button" onClick={() => { void startEdit(); }}>Add driver</button>}
    {formOpen && <form className="admin-capability-form" data-save-stage={saveStage} onSubmit={save}>
      <div className="loan-form-grid">
        <label>Driver name<input required maxLength={120} value={form.name} onChange={e=>updateField("name",e.target.value)} /></label>
        <label>Driving licence number<input maxLength={64} value={form.licenceNumber} onChange={e=>updateField("licenceNumber",e.target.value)} /></label>
        <label>Licence expiry date<input type="date" value={form.licenceExpiryDate} onChange={e=>updateField("licenceExpiryDate",e.target.value)} /></label>
        <label>Mobile number<input maxLength={32} value={form.mobileNumber} onChange={e=>updateField("mobileNumber",e.target.value)} /></label>
        <label>Status<select value={form.lifecycleState} onChange={e=>updateField("lifecycleState",e.target.value as DriverRecordV1["lifecycleState"])}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      </div>
      <div className="loan-form-actions"><button className="admin-primary" disabled={busy || !copy}>{busy ? "Saving…" : "Save driver"}</button><button className="admin-secondary" type="button" disabled={busy} onClick={closeForm}>Cancel</button></div>
      {copy && <small className="admin-hint">Draft status · {copy.status.replaceAll("_", " ")} · revision {copy.revision}</small>}
    </form>}
    {drivers.length===0 ? <p className="admin-hint">No driver records yet.</p> : drivers.map(driver=>{
      const history=histories[driver.data.driverId];
      const active=history?.data.assignments.find(x=>!x.unassignedAt);
      const activeVehicle=vehicles.find(v=>v.id===active?.vehicleId);
      return <article className="admin-capability-record" key={driver.id}>
        <div style={{flex:1}}>
          <strong>{driver.data.name}</strong>
          <small>{driver.data.mobileNumber ?? "No mobile"} · Licence {driver.data.licenceNumber ?? "not recorded"}{driver.data.licenceExpiryDate ? " · Expires "+driver.data.licenceExpiryDate : ""}</small>
          <small>{activeVehicle ? "Assigned: "+activeVehicle.data.registrationNumber : "No active vehicle assignment"} · {driver.data.lifecycleState}{selectedWorkDriverId === driver.data.driverId ? " · Configured for Work" : ""}</small>
          {driver.data.lifecycleState === "active" && <button className="admin-secondary" type="button" disabled={busy} onClick={()=>void configureOperatingPair(driver)}>{selectedWorkDriverId === driver.data.driverId ? "Verify operating configuration" : "Configure for Work"}</button>}
          {history?.data.assignments.length ? <details className="loan-schedule"><summary>Assignment history ({history.data.assignments.length})</summary>{history.data.assignments.map(a=><small key={a.assignmentId}>{vehicles.find(v=>v.id===a.vehicleId)?.data.registrationNumber ?? a.vehicleId} · {a.assignedAt} → {a.unassignedAt ?? "Active"}</small>)}</details> : null}
        </div>
        <button className="admin-secondary" type="button" onClick={()=>{ void startEdit(driver); }}>Edit</button>
      </article>;
    })}
    {message && <p className="admin-message" role="status">{message}</p>}
  </div>;
}
