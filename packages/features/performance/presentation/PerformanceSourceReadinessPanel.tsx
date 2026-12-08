import type { PerformanceSourceReadinessV1 } from "../../../domain/src/performance-source-readiness-v1";
import { money } from "./performance-screen-model";
import type { BreakevenPeriodResultV1 } from "../../../domain/src/full-cost-breakeven";
import { PerformanceFullCostReadinessPanel } from "./PerformanceFullCostReadinessPanel";

function uniqueProvenance(refs: readonly Readonly<{ sourceId: string; revision: number }>[]): readonly Readonly<{ sourceId: string; revision: number }>[] {
  const seen = new Set<string>();
  return refs.filter(ref => {
    const key = ref.sourceId + ":" + ref.revision;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const LABELS: Readonly<Record<string, string>> = { revenue: "Revenue", fuel: "Fuel", maintenance: "Maintenance", "dated-operating-costs": "Other operating costs", emi: "Loan EMI", compliance: "Compliance", "manual-pre-business-costs": "Pre-business costs", "source-completeness": "Source completeness", "driver-target": "Driver Target" };

export function PerformanceSourceReadinessPanel({ readiness, fullCostResult, onOpenBusinessAdmin }: {
  readiness: PerformanceSourceReadinessV1; fullCostResult?: BreakevenPeriodResultV1; onOpenBusinessAdmin?: () => void;
}) {
  return <>
    <section className="performance-source-readiness" aria-label="Independent calculation source readiness">
      <h3>Source results</h3>
      <ul>{Object.values(readiness).map(item => <li key={item.componentId}>
        <strong>{LABELS[item.componentId] ?? item.componentId}</strong>
        <span>{item.status === "available" ? (item.componentId === "source-completeness" ? "Complete" : money(item.value as number)) : item.status}</span>
        {item.reason && <small>{item.reason}</small>}
        {item.provenance.length > 0 && <small>Sources: {uniqueProvenance(item.provenance).map(ref => ref.sourceId + " · r" + ref.revision).join(", ")}</small>}
      </li>)}</ul>
    </section>
    {fullCostResult && <PerformanceFullCostReadinessPanel result={fullCostResult}
      {...(onOpenBusinessAdmin ? { onOpenBusinessAdmin } : {})} />}
  </>;
}
