import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PRE_BUSINESS_COST_FORM_V1 } from "../../../../packages/application/src";
import { useAdminPerformanceServices } from "./admin-services-context";
import "./AdminFormControls.css";

function rupees(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Finance-facing presentation for the existing pre-business cost capability. */
export function PreBusinessCostSection() {
  const services = useAdminPerformanceServices();
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof services.performanceSettings.listEntries>>>([]);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof services.formRuntime.open>>>();
  const instanceId = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [currentEntries, pendingCosts] = await Promise.all([
        services.performanceSettings.listEntries(),
        services.formRuntime.listDrafts(PRE_BUSINESS_COST_FORM_V1),
      ]);
      const pending = [...pendingCosts].filter(item => item.status === "pending")
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
      if (pending) {
        instanceId.current = pending.instanceId;
        setCopy(pending);
        setAmount(String(pending.values.amountRupees ?? ""));
        setNote(String(pending.values.note ?? ""));
      }
      setEntries(currentEntries);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load pre-business costs.");
    } finally {
      setLoading(false);
    }
  }, [services]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function addCost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    try {
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(Math.round(value * 100)) || !note.trim()) {
        throw new Error("performance_pre_business_cost_invalid");
      }
      const workingId = instanceId.current ?? crypto.randomUUID();
      instanceId.current = workingId;
      let workingCopy = await services.formRuntime.open(PRE_BUSINESS_COST_FORM_V1, workingId);
      if (workingCopy.status !== "pending") {
        workingCopy = await services.formRuntime.update(PRE_BUSINESS_COST_FORM_V1, workingCopy, "amountRupees", value);
        workingCopy = await services.formRuntime.update(PRE_BUSINESS_COST_FORM_V1, workingCopy, "note", note.trim());
      }
      setCopy(workingCopy);
      await services.formRuntime.save(PRE_BUSINESS_COST_FORM_V1, workingCopy);
      instanceId.current = undefined;
      setCopy(undefined);
      setAmount("");
      setNote("");
      await refresh();
      setMessage("Pre-business cost entry saved.");
    } catch (error) {
      if (instanceId.current) {
        try {
          const pending = await services.formRuntime.open(PRE_BUSINESS_COST_FORM_V1, instanceId.current);
          setCopy(pending);
          if (pending.status === "pending") {
            setAmount(String(pending.values.amountRupees ?? ""));
            setNote(String(pending.values.note ?? ""));
          }
        } catch {
          // Preserve the original error; the durable shared-form intent remains recoverable.
        }
      }
      setMessage(error instanceof Error ? error.message : "Pre-business cost could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="admin-capability-panel" aria-label="Pre-business costs">
    <h3>Pre-business costs</h3>
    <p className="admin-hint">Add each cost incurred before the actual business start date separately, with a note. Each eligible entry is recovered over the 18-month period beginning on that date.</p>
    {loading ? <p className="admin-hint">Loading pre-business costs…</p> : <>
      <form className="admin-capability-form" onSubmit={addCost}>
        <label>Amount (₹)
          <input required type="number" min="0.01" step="0.01" disabled={saving || copy?.status === "pending"} value={amount}
            onChange={event => setAmount(event.target.value)} />
        </label>
        <label>What was this cost for?
          <input required maxLength={240} type="text" disabled={saving || copy?.status === "pending"} value={note}
            onChange={event => setNote(event.target.value)} />
        </label>
        <div className="loan-form-actions">
          <button className="admin-primary" type="submit" disabled={saving || !amount || !note.trim()}>
            {saving ? "Saving…" : "Add pre-business cost"}
          </button>
        </div>
        {copy && <small className="admin-hint">Draft status · {copy.status.replaceAll("_", " ")}</small>}
      </form>
      <h4>Saved entries</h4>
      {entries.length === 0 ? <p className="admin-hint">No pre-business costs recorded.</p> : <ul className="admin-performance-cost-list">
        {entries.map(entry => <li key={entry.sourceId}>
          <strong>₹{rupees(entry.amountPaise)}</strong>
          <span>{entry.note}</span>
          <small>Revision {entry.revision}</small>
        </li>)}
      </ul>}
    </>}
    {message && <p className="admin-message" role="status">{message}</p>}
  </section>;
}
