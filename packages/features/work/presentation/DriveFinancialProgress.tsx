import { useEffect, useState } from "react";
import type { BreakevenOutputSummaryV1 } from "../../../domain/src/full-cost-breakeven-outputs";
import type { DriveDailyReadModelV1 } from "./drive-screen-model";

type LoadDaily = (date: string) => Promise<DriveDailyReadModelV1>;
type Readiness = "fully calculated" | "partially configured" | "source unavailable" | "calculation incomplete" | "unconfigured";

function readiness(summary: BreakevenOutputSummaryV1, breakeven: NonNullable<DriveDailyReadModelV1["breakeven"]>): Readiness {
  if (summary.status === "complete") return "fully calculated";
  const components = [
    ...Object.values(breakeven.componentResults),
    ...Object.values(breakeven.sharedPrerequisites),
  ];
  const available = components.filter(item => item.status === "available").length;
  const calculationIncomplete = components.some(item => item.status === "incomplete" || item.status === "building");
  const failures = components.some(item => item.status === "unavailable" &&
    /read failed|read unavailable|source unavailable|could not read|temporarily unavailable/i.test(item.reason ?? ""));
  if (failures) return "source unavailable";
  if (calculationIncomplete) return "calculation incomplete";
  if (available === 0) return "unconfigured";
  if (available < components.length) return "partially configured";
  return "calculation incomplete";
}

function money(paise: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR",
    minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(paise / 100);
}

function ProgressItem({ label, summary, model, breakeven }: {
  label: string; summary: BreakevenOutputSummaryV1; model: DriveDailyReadModelV1;
  breakeven: NonNullable<DriveDailyReadModelV1["breakeven"]>;
}) {
  const state = readiness(summary, breakeven);
  const daily = summary.daily.find(row => row.date === breakeven.from);
  const threshold = daily?.totalCostPaise;
  const revenue = model.performanceDaily?.grossRevenuePaise;
  const canShowProgress = summary.status === "complete" && threshold !== undefined &&
    threshold > 0 && model.revenueAvailable && revenue !== undefined;
  const percent = canShowProgress ? Math.min(100, Math.round((revenue! / threshold!) * 100)) : undefined;
  return <article className="drive-breakeven-item">
    <div className="drive-breakeven-heading">
      <strong>{label}</strong><span className={"drive-readiness " + state.replaceAll(" ", "-")}>{state}</span>
    </div>
    {model.revenueAvailable && revenue !== undefined
      ? <p>Today's verified revenue <strong>{money(revenue)}</strong></p>
      : <p>Today's revenue · source unavailable</p>}
    {summary.status === "complete" && threshold !== undefined
      ? <p>Daily threshold <strong>{money(threshold)}</strong></p>
      : summary.verifiedSubtotalPaise > 0
        ? <p>Verified partial cost subtotal <strong>{money(summary.verifiedSubtotalPaise)}</strong> · not a complete threshold</p>
        : <p>Daily threshold withheld until required sources are ready.</p>}
    {percent !== undefined
      ? <>
        <p>Progress toward today's threshold <strong>{percent}%</strong></p>
        <div className="drive-progress-track" role="progressbar" aria-label={label + " progress"}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span style={{ width: percent + "%" }} />
        </div>
      </>
      : <div className="drive-progress-unavailable" role="status">
          {summary.status === "complete" && threshold === 0
            ? "No positive daily cost threshold to measure."
            : "Progress unavailable until revenue and a complete daily threshold are verified."}
        </div>}
    {summary.withheldReasons.slice(0, 2).map((reason, index) =>
      <small key={label + index}>{reason}</small>)}
  </article>;
}

export function DriveFinancialProgress({ loadDaily, refreshKey }: {
  loadDaily: LoadDaily; refreshKey: number;
}) {
  const [model, setModel] = useState<DriveDailyReadModelV1>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const operationalDate = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23",
  }).format(new Date())) < 4
    ? new Date(Date.parse(date + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10)
    : date;
  useEffect(() => {
    let live = true;
    setLoading(true); setError("");
    void loadDaily(operationalDate).then(value => {
      if (live) setModel(value);
    }).catch(cause => {
      if (live) setError(cause instanceof Error ? cause.message : "Daily calculation unavailable.");
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [loadDaily, operationalDate, refreshKey]);
  return <section className="drive-financial-progress" aria-label="Today's breakeven progress">
    <header><div><small>DAILY FINANCIAL PROGRESS</small><h2>Today's breakeven</h2></div><span>{operationalDate}</span></header>
    {loading && <p role="status">Checking verified daily sources…</p>}
    {error && <p className="drive-progress-error" role="alert">Daily calculation unavailable: {error}</p>}
    {model?.performanceError && <p className="drive-progress-error" role="status">Revenue progress unavailable: {model.performanceError}</p>}
    {model && (model.breakeven ? <>
      <ProgressItem label="Operating Breakeven" summary={model.breakeven.operatingBreakeven} model={model} breakeven={model.breakeven} />
      <ProgressItem label="Full-Cost Breakeven" summary={model.breakeven.fullCostBreakeven} model={model} breakeven={model.breakeven} />
    </> : <>
      <article className="drive-breakeven-item"><div className="drive-breakeven-heading"><strong>Operating Breakeven</strong><span className="drive-readiness source-unavailable">source unavailable</span></div><p>{model.breakevenError ?? "Operating Breakeven sources unavailable."}</p></article>
      <article className="drive-breakeven-item"><div className="drive-breakeven-heading"><strong>Full-Cost Breakeven</strong><span className="drive-readiness source-unavailable">source unavailable</span></div><p>{model.breakevenError ?? "Full-Cost Breakeven sources unavailable."}</p></article>
    </>)}
  </section>;
}
