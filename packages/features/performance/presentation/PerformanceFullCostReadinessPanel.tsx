import type { BreakevenPeriodResultV1 } from "../../../domain/src/full-cost-breakeven";
import { costReadinessLabel, money } from "./performance-screen-model";

function uniqueProvenance(refs: readonly Readonly<{ sourceId: string; revision: number }>[]): readonly Readonly<{ sourceId: string; revision: number }>[] {
  const seen = new Set<string>();
  return refs.filter(ref => {
    const key = ref.sourceId + ":" + ref.revision;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
const COMPONENTS = [
  ["fuel", "Fuel"], ["maintenance", "Maintenance"], ["platform-fees", "Platform fees"],
  ["paid-challans", "Paid traffic challans"], ["miscellaneous-expenses", "Miscellaneous expenses"],
  ["compliance", "Compliance"], ["emi", "Loan EMI"], ["confirmed-business-distance", "Confirmed business distance"],
  ["active-driving-days", "Active working days"],
] as const satisfies readonly (readonly [keyof BreakevenPeriodResultV1["componentResults"], string])[];
const PREREQUISITES = [
  ["businessStartDate", "Business Start Date"],
  ["vehicleIdentity", "Operating vehicle identity"],
  ["confirmedBusinessDistance", "Confirmed business distance"],
] as const;

/** Expandable source evidence; headline breakeven figures and readiness badges live on the main Performance layer. */
export function PerformanceFullCostReadinessPanel({ result, onOpenBusinessAdmin }: {
  result: BreakevenPeriodResultV1;
  onOpenBusinessAdmin?: () => void;
}) {
  const operatingState = costReadinessLabel(result, result.operatingBreakeven.status);
  const fullCostState = costReadinessLabel(result, result.fullCostBreakeven.status);
  const setupNeeded = [operatingState, fullCostState].some(state =>
    state === "Partially configured" || state === "Unconfigured");
  return <section className="performance-source-readiness performance-full-cost-readiness"
    aria-label="Cost calculation inputs and source evidence">
    <h3>Shared prerequisites</h3>
    <ul>{PREREQUISITES.map(([key, label]) => {
      const prerequisite = result.sharedPrerequisites[key];
      const displayValue = prerequisite.status !== "available" ? prerequisite.status
        : key === "confirmedBusinessDistance" ? prerequisite.value!.toLocaleString("en-IN") + " km"
        : String(prerequisite.value);
      return <li key={key}>
        <strong>{label}</strong><span>{displayValue}</span>
        {prerequisite.reason && <small>{prerequisite.reason}</small>}
        {prerequisite.provenance.length > 0 && <small>Sources: {uniqueProvenance(prerequisite.provenance).map(ref =>
          ref.sourceId + " · r" + ref.revision).join(", ")}</small>}
      </li>;
    })}</ul>
    <h3>Full-Cost component results</h3>
    <ul>{COMPONENTS.map(([key, label]) => {
      const component = result.componentResults[key];
      return <li key={key}>
        <strong>{label}</strong>
        <span>{component.status === "available" ? (key === "confirmed-business-distance"
          ? component.value!.toLocaleString("en-IN") + " km"
          : key === "active-driving-days" ? component.value!.toLocaleString("en-IN") + " days"
          : money(component.value!)) : component.status}</span>
        {component.reason && <small>{component.reason}</small>}
        {component.provenance.length > 0 && <small>Sources: {uniqueProvenance(component.provenance).map(ref =>
          ref.sourceId + " · r" + ref.revision).join(", ")}</small>}
      </li>;
    })}</ul>
    {setupNeeded && <p className="performance-setup-link">
      Some cost inputs need configuration. Review the exact missing items above in{" "}
      {onOpenBusinessAdmin
        ? <button type="button" onClick={onOpenBusinessAdmin}>Business/Admin</button>
        : <strong>Business/Admin</strong>}.
    </p>}
  </section>;
}
