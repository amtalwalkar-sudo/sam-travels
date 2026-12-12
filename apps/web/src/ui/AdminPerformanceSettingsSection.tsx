import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  PERFORMANCE_DRIVER_TARGET_FORM_V1,
  PRE_BUSINESS_COST_FORM_V1,
} from "../../../../packages/application/src";
import { affectedCalculationComponentsV1 } from "../../../../packages/domain/src/calculation-readiness-v1";
import { useAdminPerformanceServices } from "./admin-services-context";
import "./AdminFormControls.css";

const DIAGNOSTIC_SOURCE_DEPENDENCIES: Readonly<Record<string, string>> = Object.freeze({
  revenue: "submitted-trip-financials",
  fuel: "fuel-rate-history",
  maintenance: "maintenance-daily-accruals",
  datedOperatingCosts: "business-expense-entries",
  emi: "loan-records",
  compliance: "compliance-records",
  driverTarget: "driver-target-setting",
});

function affectedCalculations(sourceKey: string): readonly string[] {
  const dependency = DIAGNOSTIC_SOURCE_DEPENDENCIES[sourceKey];
  return dependency ? affectedCalculationComponentsV1([dependency]) : [];
}

function rupees(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function AdminPerformanceSettingsSection() {
  const services = useAdminPerformanceServices();
  const [target, setTarget] = useState("");
  const [targetCopy, setTargetCopy] = useState<Awaited<ReturnType<typeof services.formRuntime.open>>>();
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof services.performanceSettings.listEntries>>>([]);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [businessDate, setBusinessDate] = useState("");
  const [legacyDates, setLegacyDates] = useState<Record<string, string>>({});
  const [legacyReasons, setLegacyReasons] = useState<Record<string, string>>({});
  const [legacyCommands, setLegacyCommands] = useState<Record<string, string>>({});
  const [assigningDate, setAssigningDate] = useState<string | undefined>();
  const [preBusinessCopy, setPreBusinessCopy] = useState<Awaited<ReturnType<typeof services.formRuntime.open>>>();
  const preBusinessInstanceId = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [savingTarget, setSavingTarget] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);
  const [message, setMessage] = useState("");
  const [diagnostics, setDiagnostics] = useState<Awaited<ReturnType<typeof services.performanceCalculation.calculate>>>();
  const [diagnosticsError, setDiagnosticsError] = useState("");
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [diagnosticsDate, setDiagnosticsDate] = useState(() => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date()));

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [currentTarget, currentEntries, pendingCosts] = await Promise.all([
        services.performanceSettings.getMonthlyTargetPaise().catch(error => {
          if (error instanceof Error && error.message === "performance_driver_target_not_configured") return undefined;
          throw error;
        }),
        services.performanceSettings.listEntries(),
        services.formRuntime.listDrafts(PRE_BUSINESS_COST_FORM_V1),
      ]);
      let copy = await services.formRuntime.open(PERFORMANCE_DRIVER_TARGET_FORM_V1, "performance-driver-target");
      if (currentTarget !== undefined && copy.values.monthlyTargetRupees === undefined) {
        copy = await services.formRuntime.update(
          PERFORMANCE_DRIVER_TARGET_FORM_V1, copy, "monthlyTargetRupees", currentTarget / 100,
        );
      }
      setTargetCopy(copy);
      const pendingTarget = copy.status === "pending" && typeof copy.values.monthlyTargetRupees === "number"
        ? String(copy.values.monthlyTargetRupees) : currentTarget === undefined ? "" : (currentTarget / 100).toString();
      setTarget(pendingTarget);
      const pendingCost = [...pendingCosts].filter(item => item.status === "pending")
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
      if (pendingCost) {
        preBusinessInstanceId.current = pendingCost.instanceId;
        setPreBusinessCopy(pendingCost);
        setAmount(String(pendingCost.values.amountRupees ?? ""));
        setNote(String(pendingCost.values.note ?? ""));
        setBusinessDate(String(pendingCost.values.businessDate ?? ""));
      }
      setEntries(currentEntries);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load Performance settings.");
    } finally {
      setLoading(false);
    }
  }, [services]);
  useEffect(() => { void refresh(); }, [refresh]);

  async function refreshCalculationDiagnostics() {
    setDiagnosticsLoading(true);
    setDiagnosticsError("");
    setDiagnostics(undefined);
    try {
      const result = await services.performanceCalculation.calculate(diagnosticsDate, diagnosticsDate);
      setDiagnostics(result);
    } catch (error) {
      setDiagnosticsError(error instanceof Error ? error.message : "Calculation diagnostics could not be loaded.");
    } finally {
      setDiagnosticsLoading(false);
    }
  }

  async function saveTarget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingTarget(true);
    setMessage("");
    try {
      const value = Number(target);
      if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100))) {
        throw new Error("performance_driver_target_invalid");
      }
      let copy = targetCopy ?? await services.formRuntime.open(PERFORMANCE_DRIVER_TARGET_FORM_V1, "performance-driver-target");
      if (copy.status !== "pending") {
        copy = await services.formRuntime.update(PERFORMANCE_DRIVER_TARGET_FORM_V1, copy, "monthlyTargetRupees", value);
      }
      setTargetCopy(copy);
      await services.formRuntime.save(PERFORMANCE_DRIVER_TARGET_FORM_V1, copy);
      await refresh();
      setMessage("Monthly Driver Target saved.");
    } catch (error) {
      try {
        const pending = await services.formRuntime.open(PERFORMANCE_DRIVER_TARGET_FORM_V1, "performance-driver-target");
        setTargetCopy(pending);
        if (pending.status === "pending" && typeof pending.values.monthlyTargetRupees === "number") {
          setTarget(String(pending.values.monthlyTargetRupees));
        }
      } catch {
        // Preserve the original failure; the next refresh can recover the pending copy.
      }
      setMessage(error instanceof Error ? error.message : "Monthly Driver Target could not be saved.");
    } finally {
      setSavingTarget(false);
    }
  }

  async function addPreBusinessCost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingEntry(true);
    setMessage("");
    let copy: Awaited<ReturnType<typeof services.formRuntime.open>> | undefined;
    let value = Number(amount);
    try {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate) || !Number.isFinite(Date.parse(businessDate + "T00:00:00.000Z")) ||
          new Date(businessDate + "T00:00:00.000Z").toISOString().slice(0, 10) !== businessDate ||
          !Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(Math.round(value * 100)) || !note.trim()) {
        throw new Error("performance_pre_business_cost_invalid");
      }
      const instanceId = preBusinessInstanceId.current ?? crypto.randomUUID();
      preBusinessInstanceId.current = instanceId;
      copy = await services.formRuntime.open(PRE_BUSINESS_COST_FORM_V1, instanceId);
      if (copy.status !== "pending") {
        copy = await services.formRuntime.update(PRE_BUSINESS_COST_FORM_V1, copy, "businessDate", businessDate);
        copy = await services.formRuntime.update(PRE_BUSINESS_COST_FORM_V1, copy, "amountRupees", value);
        copy = await services.formRuntime.update(PRE_BUSINESS_COST_FORM_V1, copy, "note", note.trim());
      }
      setPreBusinessCopy(copy);
      await services.formRuntime.save(PRE_BUSINESS_COST_FORM_V1, copy);
      preBusinessInstanceId.current = undefined;
      setPreBusinessCopy(undefined);
      setAmount("");
      setNote("");
      setBusinessDate("");
      await refresh();
      setMessage("Pre-business cost entry saved.");
    } catch (error) {
      let failure = error;
      if (error instanceof Error && error.message === "performance_pre_business_cost_invalid" &&
          copy?.status === "pending" && preBusinessInstanceId.current) {
        try {
          const restarted = await services.formRuntime.restartRejectedSubmission(
            PRE_BUSINESS_COST_FORM_V1, preBusinessInstanceId.current, copy.operationId,
            { businessDate, amountRupees: value, note: note.trim() },
          );
          copy = restarted;
          setPreBusinessCopy(restarted);
          await services.formRuntime.save(PRE_BUSINESS_COST_FORM_V1, restarted);
          preBusinessInstanceId.current = undefined;
          setPreBusinessCopy(undefined);
          setAmount("");
          setNote("");
          setBusinessDate("");
          await refresh();
          setMessage("Pre-business cost entry saved.");
          return;
        } catch (retryError) {
          failure = retryError;
        }
      }
      if (preBusinessInstanceId.current) {
        try {
          const pending = await services.formRuntime.open(PRE_BUSINESS_COST_FORM_V1, preBusinessInstanceId.current);
          setPreBusinessCopy(pending);
          if (pending.status === "pending") {
            setAmount(String(pending.values.amountRupees ?? ""));
            setNote(String(pending.values.note ?? ""));
            setBusinessDate(String(pending.values.businessDate ?? ""));
          }
        } catch {
          // Preserve the original failure; the pending intent remains in the shared form repository.
        }
      }
      setMessage(failure instanceof Error ? failure.message : "Pre-business cost could not be saved.");
    } finally {
      setSavingEntry(false);
    }
  }

  async function assignLegacyDate(sourceId: string, sourceRevision: number) {
    const afterBusinessDate = legacyDates[sourceId] ?? "";
    const reason = (legacyReasons[sourceId] ?? "").trim();
    if (!afterBusinessDate || !reason) return;
    setAssigningDate(sourceId);
    setMessage("");
    const commandId = legacyCommands[sourceId] ?? crypto.randomUUID();
    setLegacyCommands(current => ({ ...current, [sourceId]: commandId }));
    const payload = { sourceId, sourceRevision, afterBusinessDate, reason };
    try {
      await services.performanceSettings.assignPreBusinessCostDate({
        ...payload, commandId, source: "web",
        operation: { operationId: commandId, payloadFingerprint: JSON.stringify(payload) },
      });
      setLegacyCommands(current => { const next = { ...current }; delete next[sourceId]; return next; });
      await refresh();
      setMessage("Manual cost effective date assigned with an append-only audit record.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Manual cost date assignment could not be saved.");
    } finally {
      setAssigningDate(undefined);
    }
  }

  return <div className="admin-capability-panel">
    <p className="admin-hint">The Driver Target is a fixed monthly rupee surplus. Only the Business-Start-Date month is prorated; every later month carries the full target. Passbook progress accrues gradually across calendar days.</p>
    {loading ? <p className="admin-hint">Loading Performance settings…</p> : <>
      <form className="admin-capability-form" onSubmit={saveTarget}>
        <label>Monthly Driver Target (₹)
          <input required type="number" min="0" step="0.01" disabled={savingTarget || targetCopy?.status === "pending"} value={target}
            onChange={event => setTarget(event.target.value)} />
        </label>
        <div className="loan-form-actions">
          <button className="admin-primary" type="submit" disabled={savingTarget || !target}>
            {savingTarget ? "Saving…" : "Save monthly target"}
          </button>
        </div>
        {targetCopy && <small className="admin-hint">Draft status · {targetCopy.status.replaceAll("_", " ")}</small>}
      </form>

      <div className="admin-form-divider" />
      <h4>Calculation diagnostics</h4>
      <p className="admin-hint">Read-only source readiness for the selected operational calendar date. This does not change Work or financial records.</p>
      <div className="admin-capability-form">
        <label>Operational date
          <input type="date" value={diagnosticsDate} onChange={event => setDiagnosticsDate(event.target.value)} />
        </label>
        <div className="loan-form-actions">
          <button className="admin-secondary" type="button" disabled={diagnosticsLoading || !diagnosticsDate}
            onClick={() => { void refreshCalculationDiagnostics(); }}>
            {diagnosticsLoading ? "Checking sources…" : "Refresh calculation diagnostics"}
          </button>
        </div>
      </div>
      {diagnosticsError && <p className="admin-message" role="status">Calculation diagnostics unavailable: {diagnosticsError}</p>}
      {diagnostics && <>
        <p className="admin-hint">Snapshot · {diagnostics.provenance.sourceSnapshotId ?? "No shared snapshot identity"} · Period {diagnostics.periodFrom} to {diagnostics.periodTo}</p>
        <ul className="admin-performance-cost-list" aria-label="Calculation source readiness">
          {Object.values(diagnostics.sourceReadiness).map(component => <li key={component.componentId}>
            <strong>{component.componentId}</strong>
            <span>{component.status === "available" ? "Available" : component.status.replaceAll("_", " ")}</span>
            {component.reason && <small>{component.reason}</small>}
            <small>Affected calculations: {affectedCalculations(component.componentId === "revenue" ? "revenue" : component.componentId === "fuel" ? "fuel" : component.componentId === "maintenance" ? "maintenance" : component.componentId === "dated-operating-costs" ? "datedOperatingCosts" : component.componentId === "emi" ? "emi" : component.componentId === "compliance" ? "compliance" : component.componentId === "driver-target" ? "driverTarget" : "").join(", ") || "None mapped from this source"}</small>
            <small>{component.provenance.length} source revision(s)</small>
          </li>)}
          <li>
            <strong>active-driving-days</strong>
            <span>{diagnostics.period.activeDrivingDayReadiness?.status ?? "unavailable"}</span>
            {diagnostics.period.activeDrivingDayReadiness?.reason && <small>{diagnostics.period.activeDrivingDayReadiness.reason}</small>}
            <small>Affected calculations: {affectedCalculationComponentsV1(["work-shift-records"]).join(", ")}</small>
            <small>{diagnostics.period.activeDrivingDayReadiness?.provenance.length ?? 0} source revision(s)</small>
          </li>
          <li>
            <strong>driver-target-achievement</strong>
            <span>{diagnostics.period.targetAchievementReadiness.status}</span>
            {diagnostics.period.targetAchievementReadiness.reason && <small>{diagnostics.period.targetAchievementReadiness.reason}</small>}
            <small>{diagnostics.period.targetAchievementReadiness.provenance.length} source revision(s)</small>
          </li>
        </ul>
        <h4>Source revisions</h4>
        {diagnostics.provenance.sourceRefs.length === 0
          ? <p className="admin-hint">No source revisions were available for this calculation.</p>
          : <ul className="admin-performance-cost-list" aria-label="Calculation source revisions">
            {diagnostics.provenance.sourceRefs.map((ref, index) => <li key={ref.sourceId + ":" + ref.revision + ":" + index}>
              <strong>{ref.sourceId}</strong><span>Revision {ref.revision}{ref.scheduleVersion ? " · Schedule " + ref.scheduleVersion : ""}</span>
            </li>)}
          </ul>}
        <p className="admin-hint">A source failure can affect only calculations that depend on that source. Driver Target and Passbook remain withheld when their required Full-Cost or active-day dependencies are incomplete.</p>
      </>}
      <div className="admin-form-divider" />
      <h3>Pre-business costs</h3>
      <p className="admin-hint">Add each cost incurred before the actual business start date separately, with a note. Each eligible entry dated strictly before Business Start Date is recovered in the shared 18-month pool. Undated entries require review and are excluded until assigned their actual effective date.</p>
      <form className="admin-capability-form" onSubmit={addPreBusinessCost}>
        <label>Date incurred
          <input required type="date" disabled={savingEntry || preBusinessCopy?.status === "pending"} value={businessDate}
            onChange={event => setBusinessDate(event.target.value)} />
        </label>
        <label>Amount (₹)
          <input required type="number" min="0.01" step="0.01" disabled={savingEntry || preBusinessCopy?.status === "pending"} value={amount}
            onChange={event => setAmount(event.target.value)} />
        </label>
        <label>What was this cost for?
          <input required maxLength={240} type="text" disabled={savingEntry || preBusinessCopy?.status === "pending"} value={note}
            onChange={event => setNote(event.target.value)} />
        </label>
        <div className="loan-form-actions">
          <button className="admin-primary" type="submit" disabled={savingEntry || !businessDate || !amount || !note.trim()}>
            {savingEntry ? "Saving…" : "Add pre-business cost"}
          </button>
        </div>
      </form>

      <h3>Saved entries</h3>
      {entries.length === 0 ? <p className="admin-hint">No pre-business costs recorded.</p> : <ul className="admin-performance-cost-list">
        {entries.map(entry => <li key={entry.sourceId}>
          <strong>₹{rupees(entry.amountPaise)}</strong>
          <span>{entry.note}</span>
          <small>{entry.businessDate ? "Effective date " + entry.businessDate : "Review required · no effective date"} · Revision {entry.revision}</small>
          {entry.reviewRequired && <small>{entry.reviewRequired}</small>}
          {!entry.businessDate && !entry.reviewRequired && <div className="admin-capability-form">
            <label>Actual date incurred
              <input type="date" value={legacyDates[entry.sourceId] ?? ""}
                onChange={event => setLegacyDates(current => ({ ...current, [entry.sourceId]: event.target.value }))} />
            </label>
            <label>Review reason
              <input type="text" maxLength={240} value={legacyReasons[entry.sourceId] ?? ""}
                onChange={event => setLegacyReasons(current => ({ ...current, [entry.sourceId]: event.target.value }))} />
            </label>
            <button className="admin-secondary" type="button"
              disabled={assigningDate === entry.sourceId || !legacyDates[entry.sourceId] || !legacyReasons[entry.sourceId]?.trim()}
              onClick={() => { void assignLegacyDate(entry.sourceId, entry.revision); }}>
              {assigningDate === entry.sourceId ? "Saving review…" : "Assign reviewed effective date"}
            </button>
          </div>}
        </li>)}
      </ul>}
    </>}
    {message && <p className="admin-message" role="status">{message}</p>}
  </div>;
}
