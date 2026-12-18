import { useState } from "react";
import type { FullCostBreakevenService } from "../../../../packages/application/src";
import type { BreakevenOutputSummaryV1 } from "../../../../packages/domain/src/full-cost-breakeven-outputs";

function dateOffset(days: number): string {
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const [year, month, dayOfMonth] = local.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, dayOfMonth - days)).toISOString().slice(0, 10);
}
function rupees(paise: number): string {
  return "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function OutputSummary({ title, output }: { title: string; output: BreakevenOutputSummaryV1 }) {
  return <section aria-label={title}>
    <h3>{title}</h3>
    <p><strong>{output.totalCostPaise === undefined
      ? "Verified subtotal: " + rupees(output.verifiedSubtotalPaise)
      : "Complete total: " + rupees(output.totalCostPaise)}</strong> · {output.status}</p>
    {output.withheldReasons.map((reason, index) => <p key={index}>{reason}</p>)}
    <h4>Weekly</h4>
    <div className="pending-list">{output.weekly.map(row => <div className="pending-row" key={row.period}>
      <span>{row.period}</span><strong>{row.totalCostPaise === undefined
        ? "Subtotal " + rupees(row.verifiedSubtotalPaise) : rupees(row.totalCostPaise)}</strong>
    </div>)}</div>
    <h4>Monthly</h4>
    <div className="pending-list">{output.monthly.map(row => <div className="pending-row" key={row.period}>
      <span>{row.period}</span><strong>{row.totalCostPaise === undefined
        ? "Subtotal " + rupees(row.verifiedSubtotalPaise) : rupees(row.totalCostPaise)}</strong>
    </div>)}</div>
    <h4>Yearly</h4>
    <div className="pending-list">{output.yearly.map(row => <div className="pending-row" key={row.period}>
      <span>{row.period}</span><strong>{row.totalCostPaise === undefined
        ? "Subtotal " + rupees(row.verifiedSubtotalPaise) : rupees(row.totalCostPaise)}</strong>
    </div>)}</div>
    <details><summary>Daily totals</summary><div className="pending-list">
      {output.daily.slice(-14).map(row => <div className="pending-row" key={row.date}>
        <span>{row.date}</span><strong>{row.totalCostPaise === undefined
          ? "Subtotal " + rupees(row.verifiedSubtotalPaise) : rupees(row.totalCostPaise)}</strong>
      </div>)}
    </div></details>
  </section>;
}

const costCategories = [
  ["fuel", "Fuel"], ["maintenance", "Maintenance"], ["emi", "Finance / EMI"],
  ["compliance", "Compliance"], ["platform-fee", "Platform fees"],
  ["traffic-challan", "Traffic challans"], ["miscellaneous", "Other expenses / driver-paid tolls & parking"],
] as const;

/** Read-only diagnostic surface; all breakeven totals come from the explicit dual-output contract. */
export function FullCostBreakevenPanel({ service }: { service: Pick<FullCostBreakevenService, "calculate"> }) {
  const [from, setFrom] = useState(dateOffset(29));
  const [to, setTo] = useState(dateOffset(0));
  const [result, setResult] = useState<Awaited<ReturnType<FullCostBreakevenService["calculate"]>>>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const readinessIdByKind = {
    fuel: "fuel", maintenance: "maintenance", emi: "emi", compliance: "compliance",
    "platform-fee": "platform-fees", "traffic-challan": "paid-challans",
    miscellaneous: "miscellaneous-expenses",
  } as const;
  const categoryTotals = result ? costCategories.map(([key, label]) => {
    const readiness = result.componentResults[readinessIdByKind[key]];
    return { key, label, readiness,
      amountPaise: readiness.status === "available" ? readiness.value : undefined };
  }) : [];

  async function calculate() {
    setLoading(true); setError("");
    try { setResult(await service.calculate(from, to)); }
    catch (reason) {
      setResult(undefined);
      setError(reason instanceof Error ? reason.message : "Breakeven calculation failed.");
    } finally { setLoading(false); }
  }

  return <section className="status-card breakeven-sanity-check" aria-labelledby="breakeven-title">
    <div className="status-heading">
      <div><small>CALCULATION VALIDATION</small><h2 id="breakeven-title">Breakeven outputs</h2></div>
      <span className="pill">V1</span>
    </div>
    <p>Operating Breakeven excludes traffic challans. Full-Cost Breakeven includes paid traffic challans. Each output withholds its complete total independently when required evidence is missing.</p>
    <div className="driver-actions">
      <label>From <input type="date" value={from} max={to} onChange={event => setFrom(event.target.value)} /></label>
      <label>To <input type="date" value={to} min={from} onChange={event => setTo(event.target.value)} /></label>
      <button className="primary-action" disabled={loading || !from || !to || from > to}
        onClick={() => void calculate()}>{loading ? "Calculating…" : "Calculate"}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {result && <>
      <p>{result.from} to {result.to}</p>
      <OutputSummary title="Operating Breakeven · challans excluded" output={result.operatingBreakeven} />
      <OutputSummary title="Full-Cost Breakeven · paid challans included" output={result.fullCostBreakeven} />
      <h3>Independent component readiness</h3>
      <div className="pending-list">
        {categoryTotals.map(item => <div className="pending-row" key={item.key}>
          <span><strong>{item.label}</strong>
            {item.readiness.status !== "available" && <>
              <small>{item.readiness.status}: {item.readiness.reason}</small>
              {item.readiness.provenance.length > 0 && <small>Sources: {item.readiness.provenance.map(ref =>
                ref.sourceId + " · r" + ref.revision).join(", ")}</small>}
            </>}
          </span>
          <strong>{item.amountPaise === undefined ? item.readiness.status : rupees(item.amountPaise)}</strong>
        </div>)}
      </div>
      <p>Calculation {result.calculationId} · version {result.calculationVersion}</p>
      {result.provenance.completeness.map(item => <p key={item.source}>
        <strong>{item.source}:</strong> {item.status}{item.detail ? " — " + item.detail : ""}
      </p>)}
      <details><summary>Source provenance ({result.provenance.sourceIds.length} records)</summary>
        <ul>{result.provenance.sourceRevisions.map((source, index) =>
          <li key={source.sourceId + ":" + index}>{source.sourceId} · revision {source.revision}
            {source.scheduleVersion ? " · schedule v" + source.scheduleVersion : ""}</li>)}</ul>
      </details>
    </>}
  </section>;
}
