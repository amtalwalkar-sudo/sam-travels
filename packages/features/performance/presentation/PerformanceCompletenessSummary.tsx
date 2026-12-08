import type { PerformanceCalculationResultV1 } from "../../../domain/src/performance-calculation-v1";

/** Compact source-completeness summary for the selected Performance period. */
export function PerformanceCompletenessSummary({ result }: { result: PerformanceCalculationResultV1 }) {
  const incomplete = result.provenance.completeness.filter(item => item.status !== "complete");
  return <div className="performance-meta">
    <span>Business started <strong>{result.businessStartDate}</strong></span>
    <span>Selected period <strong>{result.periodFrom} — {result.periodTo}</strong></span>
    <span>Operational days <strong>{result.daily.length}</strong></span>
    <a className={incomplete.length > 0 ? "performance-completeness-banner review" : "performance-completeness-banner complete"} href="#performance-provenance">
      {incomplete.length > 0 ? "Provisional · " + incomplete.length + " source checks need review" : "Completeness checks passed"}
    </a>
  </div>;
}
