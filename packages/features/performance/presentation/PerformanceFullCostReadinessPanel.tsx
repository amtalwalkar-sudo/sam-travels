import type { BreakevenPeriodResultV1 } from "../../../domain/src/full-cost-breakeven";
import { money } from "./performance-screen-model";

const COMPONENTS = [
  ["fuel", "Fuel"],
  ["maintenance", "Maintenance"],
  ["platform-fees", "Platform fees"],
  ["paid-challans", "Paid traffic challans"],
  ["miscellaneous-expenses", "Miscellaneous expenses"],
  ["compliance", "Compliance"],
  ["emi", "Loan EMI"],
  ["confirmed-business-distance", "Confirmed business distance"],
] as const satisfies readonly (readonly [keyof BreakevenPeriodResultV1["componentResults"], string])[];

/** Full-Cost's independent component outcomes; unavailable components never render their numeric fallback. */
export function PerformanceFullCostReadinessPanel({ result }: { result: BreakevenPeriodResultV1 }) {
  return <section className="performance-source-readiness performance-full-cost-readiness"
    aria-label="Full-Cost component readiness">
    <h3>Full-Cost component results</h3>
    <ul>{COMPONENTS.map(([key, label]) => {
      const component = result.componentResults[key];
      return <li key={key}>
        <strong>{label}</strong>
        <span>{component.status === "available" ? (key === "confirmed-business-distance"
          ? component.value!.toLocaleString("en-IN") + " km" : money(component.value!)) : component.status}</span>
        {component.reason && <small>{component.reason}</small>}
        {component.provenance.length > 0 && <small>Sources: {component.provenance.map(ref =>
          ref.sourceId + " · r" + ref.revision).join(", ")}</small>}
      </li>;
    })}</ul>
  </section>;
}
