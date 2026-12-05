import type { PerformanceSourceReadinessV1 } from "../../../domain/src/performance-source-readiness-v1";
import { money } from "./performance-screen-model";

export function PerformanceSourceReadinessPanel({ readiness }: { readiness: PerformanceSourceReadinessV1 }) {
  return <section className="performance-source-readiness" aria-label="Independent calculation source readiness">
    <h3>Source results</h3>
    <ul>{Object.values(readiness).map(item => <li key={item.componentId}>
      <strong>{item.componentId}</strong>
      <span>{item.status === "available" ? (item.componentId === "source-completeness" ? "Complete" : money(item.value as number)) : item.status}</span>
      {item.reason && <small>{item.reason}</small>}
      {item.provenance.length > 0 && <small>Sources: {item.provenance.map(ref => ref.sourceId + " · r" + ref.revision).join(", ")}</small>}
    </li>)}</ul>
  </section>;
}
