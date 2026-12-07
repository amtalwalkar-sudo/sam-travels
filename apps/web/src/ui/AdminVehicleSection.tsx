import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { VEHICLE_FORM_V1, type AdminPresentationServices, type VehicleRecordV1 } from "../../../../packages/application/src";
import { useAdminVehicleServices } from "./admin-services-context";
import { useWorkApplicationRuntime } from "./work-application-runtime-context";
import "./AdminFormControls.css";

type Vehicle = Awaited<ReturnType<AdminPresentationServices["vehicles"]["list"]>>[number];
type VehicleForm = {
  registrationNumber: string; make: string; model: string; vehicleType: string;
  fuelType: string; yearOfManufacture: string; ownership: string; lifecycleState: VehicleRecordV1["lifecycleState"];
};
const EMPTY_VEHICLE: VehicleForm = {
  registrationNumber: "", make: "", model: "", vehicleType: "Car",
  fuelType: "Diesel", yearOfManufacture: "", ownership: "Owned", lifecycleState: "active",
};

export function VehicleSection({ autoStartOnEmpty = false, onSummaryChange }: { autoStartOnEmpty?: boolean; onSummaryChange?: (summary: string) => void }) {
  const services = useAdminVehicleServices();
  const workRuntime = useWorkApplicationRuntime();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [form, setForm] = useState<VehicleForm>(EMPTY_VEHICLE);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof services.formRuntime.open>>>();
  const copyRef = useRef<Awaited<ReturnType<typeof services.formRuntime.open>> | undefined>(undefined);
  const updateQueue = useRef<Promise<void>>(Promise.resolve());
  const instanceIdRef = useRef("");
  const autoStartAttempted = useRef(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const records = await services.vehicles.list();
      setVehicles(records);
      setLoadFailed(false);
      const operating = records.find(vehicle => vehicle.data.lifecycleState === "active") ?? records[0];
      onSummaryChange?.(operating?.data.registrationNumber ?? "");
      setMessage("");
    } catch (error) {
      setLoadFailed(true);
      setMessage(error instanceof Error ? error.message : "Could not load vehicles.");
    } finally { setLoading(false); }
  }, [services, onSummaryChange]);
  useEffect(() => { void refresh(); }, [refresh]);
  const hasActiveVehicle = vehicles.some(vehicle => vehicle.data.lifecycleState === "active");
  useEffect(() => {
    if (autoStartOnEmpty && !loading && !loadFailed && !hasActiveVehicle && !formOpen && !autoStartAttempted.current) {
      autoStartAttempted.current = true;
      void beginForm();
    }
  }, [autoStartOnEmpty, loading, loadFailed, hasActiveVehicle, formOpen]);

  async function beginForm(vehicle?: Vehicle) {
    const drafts = vehicle ? [] : await services.formRuntime.listDrafts(VEHICLE_FORM_V1);
    const resumable = [...drafts].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt) || b.revision - a.revision || b.instanceId.localeCompare(a.instanceId)
    )[0];
    const instanceId = vehicle?.id ?? resumable?.instanceId ?? "new:" + crypto.randomUUID();
    instanceIdRef.current = instanceId;
    updateQueue.current = Promise.resolve();
    let workingCopy = resumable ?? await services.formRuntime.open(VEHICLE_FORM_V1, instanceId);
    const initial: Record<string, unknown> = vehicle ? {
      registrationNumber: vehicle.data.registrationNumber, make: vehicle.data.make,
      model: vehicle.data.model, vehicleType: vehicle.data.vehicleType, fuelType: vehicle.data.fuelType,
      yearOfManufacture: vehicle.data.yearOfManufacture, ownership: vehicle.data.ownership,
      lifecycleState: vehicle.data.lifecycleState, _recordRevision: vehicle.revision,
    } : {
      registrationNumber: "", make: "", model: "", vehicleType: "Car",
      fuelType: "Diesel", yearOfManufacture: undefined, ownership: "Owned", lifecycleState: "active",
    };
    if (workingCopy.status !== "pending") {
      for (const [field, value] of Object.entries(initial)) {
        if (workingCopy.values[field] === undefined && value !== undefined) {
          workingCopy = await services.formRuntime.update(VEHICLE_FORM_V1, workingCopy, field, value);
        }
      }
    }
    const restoredValues = workingCopy.submission?.values ?? workingCopy.values;
    const display = { ...initial, ...restoredValues };
    copyRef.current = workingCopy;
    setCopy(workingCopy);
    setEditing(vehicle ?? null);
    setForm({
      registrationNumber: String(display.registrationNumber ?? ""),
      make: String(display.make ?? ""), model: String(display.model ?? ""),
      vehicleType: String(display.vehicleType ?? "Car"), fuelType: String(display.fuelType ?? "Diesel"),
      yearOfManufacture: display.yearOfManufacture === undefined ? "" : String(display.yearOfManufacture),
      ownership: String(display.ownership ?? "Owned"),
      lifecycleState: (display.lifecycleState ?? "active") as VehicleRecordV1["lifecycleState"],
    });
    setFormOpen(true);
    setMessage("");
  }

  function updateField<K extends keyof VehicleForm>(field: K, value: VehicleForm[K]) {
    setForm(previous => ({ ...previous, [field]: value }));
    updateQueue.current = updateQueue.current.then(async () => {
      const current = copyRef.current;
      if (!current) return;
      const storedValue = field === "yearOfManufacture" ? (value === "" ? undefined : Number(value)) : value;
      const next = await services.formRuntime.update(VEHICLE_FORM_V1, current, field, storedValue);
      copyRef.current = next;
      setCopy(next);
    }).catch(error => {
      setMessage(error instanceof Error ? error.message : "Vehicle draft could not be saved.");
    });
  }

  function closeForm() {
    setEditing(null); setForm(EMPTY_VEHICLE); setFormOpen(false);
    setCopy(undefined); copyRef.current = undefined; instanceIdRef.current = "";
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setMessage("");
    try {
      await updateQueue.current;
      if (editing && form.lifecycleState !== editing.data.lifecycleState && (await workRuntime.snapshot()).state !== "idle") {
        throw new Error("operating_configuration_locked_during_shift");
      }
      const current = copyRef.current;
      if (!current) throw new Error("vehicle_form_not_ready");
      if (form.lifecycleState === "active") {
        const existing = await services.vehicles.list();
        if (existing.some(row => row.data.lifecycleState === "active" && row.id !== editing?.id)) {
          throw new Error("operating_vehicle_already_configured");
        }
      }
      await services.formRuntime.save(VEHICLE_FORM_V1, current);
      await new Promise<void>((resolve, reject) => {
        window.dispatchEvent(new CustomEvent("work-operating-configuration-updated", {
          detail: { complete: (error?: unknown) => error ? reject(error) : resolve() },
        }));
      });
      closeForm();
      setMessage(editing ? "Vehicle details updated." : "Vehicle record created.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Vehicle could not be saved.");
    } finally { setSaving(false); }
  }

  // Retired records remain in history, but only an active Vehicle can serve Work.
  // With no active Vehicle, keep first-time setup available for its replacement.
  const operatingVehicle = vehicles.find(vehicle => vehicle.data.lifecycleState === "active");

  return <div className="admin-capability-panel">
    <p className="admin-hint">This is the business’s operating car. Registration, ownership and vehicle-specific records belong to this Vehicle, not to a person. Work uses the single active Vehicle automatically; no vehicle selection is needed. Registration number cannot be changed after creation.</p>
    {!formOpen && !operatingVehicle && <button className="admin-primary" type="button" onClick={() => { void beginForm(); }}>Set up vehicle</button>}
    {formOpen && <form className="admin-capability-form" onSubmit={save}>
      <div className="loan-form-grid">
        <label>Registration number<input required disabled={!!editing || copy?.status === "pending"} value={form.registrationNumber} onChange={event => updateField("registrationNumber", event.target.value)} /></label>
        <label>Make<input required disabled={copy?.status === "pending"} value={form.make} onChange={event => updateField("make", event.target.value)} /></label>
        <label>Model<input required disabled={copy?.status === "pending"} value={form.model} onChange={event => updateField("model", event.target.value)} /></label>
        <label>Vehicle type<input required disabled={copy?.status === "pending"} value={form.vehicleType} onChange={event => updateField("vehicleType", event.target.value)} /></label>
        <label>Fuel type<select disabled={copy?.status === "pending"} value={form.fuelType} onChange={event => updateField("fuelType", event.target.value)}><option>Diesel</option><option>Petrol</option><option>CNG</option><option>Electric</option><option>Hybrid</option><option>Other</option></select></label>
        <label>Year of manufacture<input required disabled={copy?.status === "pending"} type="number" min="1" step="1" value={form.yearOfManufacture} onChange={event => updateField("yearOfManufacture", event.target.value)} /></label>
        <label>Ownership<select disabled={copy?.status === "pending"} value={form.ownership} onChange={event => updateField("ownership", event.target.value)}><option>Owned</option><option>Financed</option><option>Leased</option><option>Attached</option><option>Other</option></select></label>
        <label>Lifecycle status<select disabled={copy?.status === "pending"} value={form.lifecycleState} onChange={event => updateField("lifecycleState", event.target.value as VehicleRecordV1["lifecycleState"])}><option value="active">Active</option><option value="inactive">Inactive</option><option value="sold">Sold</option></select></label>
      </div>
      <div className="loan-form-actions"><button className="admin-primary" type="submit" disabled={saving || !copy}>{saving ? "Saving…" : copy?.status === "pending" ? "Retry save" : editing ? "Save vehicle" : "Create vehicle"}</button><button className="admin-secondary" type="button" disabled={saving} onClick={closeForm}>Cancel</button></div>
      {copy && <small className="admin-hint">Draft status · {copy.status.replaceAll("_", " ")} · revision {copy.revision}</small>}
    </form>}
    {loading ? <p className="admin-hint">Loading vehicle…</p> : vehicles.length === 0
      ? <p className="admin-hint">Set up the business’s single operating Vehicle to use Work.</p>
      : vehicles.map(vehicle => <article className="admin-capability-record" key={vehicle.id}>
        <div><strong>{vehicle.data.registrationNumber}</strong><small>{vehicle.data.make} {vehicle.data.model} · {vehicle.data.yearOfManufacture}</small><small>{vehicle.data.vehicleType} · {vehicle.data.fuelType} · {vehicle.data.ownership}</small><small>{vehicle.data.lifecycleState}{vehicle.data.lifecycleState === "active" ? " · Single Vehicle used for Work" : " · Historical Vehicle"}</small></div>
        <div className="admin-capability-record-actions"><span>{vehicle.data.lifecycleState}</span><button className="admin-secondary" type="button" onClick={() => { void beginForm(vehicle); }}>Edit vehicle</button></div>
      </article>)}
    {message && <p className="admin-message" role="status">{message}</p>}
  </div>;
}
