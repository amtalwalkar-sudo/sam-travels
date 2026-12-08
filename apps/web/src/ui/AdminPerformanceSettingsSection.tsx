import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  PERFORMANCE_DRIVER_TARGET_FORM_V1,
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

export function AdminPerformanceSettingsSection() {
  const services = useAdminPerformanceServices();
  const [target, setTarget] = useState("");
  const [targetCopy, setTargetCopy] = useState<Awaited<ReturnType<typeof services.formRuntime.open>>>();
  const [loading, setLoading] = useState(true);
  const [savingTarget, setSavingTarget] = useState(false);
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
      const currentTarget = await services.performanceSettings.getMonthlyTargetPaise().catch(error => {
        if (error instanceof Error && error.message === "performance_driver_target_not_configured") return undefined;
        throw error;
      });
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


  return <div className="admin-capability-panel">
    <p className="admin-hint">The Driver Target is a fixed rupee surplus amount per calendar month, not a percentage. Performance prorates it by the included calendar days for partial-month date ranges.</p>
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
    </>}
    {message && <p className="admin-message" role="status">{message}</p>}
  </div>;
}
