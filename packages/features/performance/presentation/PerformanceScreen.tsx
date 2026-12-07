import { useState, type FormEvent } from "react";
import type { BreakevenPeriodResultV1 } from "../../../domain/src/full-cost-breakeven";
import type { PerformanceCalculationResultV1, PerformanceCostKindV1 } from "../../../domain/src/performance-calculation-v1";
import type { PerformanceScreenContextV1 } from "./performance-screen-model";
import { PerformanceDistanceHistory } from "./PerformanceDistanceHistory";
import { PerformanceSourceReadinessPanel } from "./PerformanceSourceReadinessPanel";
import { aggregateCosts, CATEGORY_LABELS, INSIGHT_DEFINITIONS, money, monthlyTotals, offsetDate, operationalToday, signedMoney, costReadinessLabel, type ShiftDurationReadModelV1 } from "./performance-screen-model";
import "./performance-screen.css";
export function PerformanceScreen({ context }: { context: PerformanceScreenContextV1 }) {
const today = operationalToday();
const [from, setFrom] = useState(today);
const [to, setTo] = useState(today);
const [rangePreset, setRangePreset] = useState<"today" | "week" | "month" | "custom" | "lifetime">("today");
const [result, setResult] = useState<PerformanceCalculationResultV1>();
const [distanceProjection, setDistanceProjection] = useState<BreakevenPeriodResultV1>();
const [shiftDuration, setShiftDuration] = useState<ShiftDurationReadModelV1>();
const [loading, setLoading] = useState(false);
const [error, setError] = useState("");
const [distanceError, setDistanceError] = useState("");
const [activeView, setActiveView] = useState<"daily" | "distance" | "monthly" | "passbook" | "recovery">("daily");
const [selectedInsight, setSelectedInsight] = useState("lifetime-target-position");
async function calculate(event?: FormEvent) {
event?.preventDefault();
if (!from || !to || from > to) return;
setLoading(true); setError(""); setDistanceError("");
try {
const [loaded, duration] = await Promise.all([
  context.loadPeriod(from, to),
  context.loadShiftDuration
    ? context.loadShiftDuration(from, to).catch(() => ({ status: "unavailable" as const }))
    : Promise.resolve(undefined),
]);
setResult(loaded.result);
setDistanceProjection(loaded.distanceProjection);
setShiftDuration(duration);
setDistanceError(loaded.distanceError ?? "");
}
catch (reason) {
setResult(undefined); setDistanceProjection(undefined); setShiftDuration(undefined);
setError(reason instanceof Error ? reason.message : "Performance calculation failed.");
} finally { setLoading(false); }
}

const categories = result ? aggregateCosts(result) : [];
const months = result ? monthlyTotals(result) : [];
const incomplete = result?.provenance.completeness.filter(item => item.status !== "complete") ?? [];
const revenueSourceAvailable = result?.sourceReadiness.revenue.status === "available";
const costsSourceAvailable = result ? [result.sourceReadiness.fuel, result.sourceReadiness.maintenance, result.sourceReadiness.datedOperatingCosts, result.sourceReadiness.emi, result.sourceReadiness.compliance, result.sourceReadiness.manualPreBusinessCosts].every(item => item.status === "available") : false;
const profitAvailable = result?.period.profitReadiness.status === "available";
const lifetimeProfitAvailable = result?.lifetime.profitReadiness.status === "available";
const targetAchievementAvailable = result?.period.targetAchievementReadiness.status === "available";
const lifetimeTargetAchievementAvailable = result?.lifetime.targetAchievementReadiness.status === "available";
const distanceSummary = distanceProjection?.distanceSummary;
const businessKm = distanceSummary?.totalBusinessKm ?? distanceProjection?.daily.reduce((sum, row) => sum + row.businessKm, 0) ?? 0;
const fuelCostPaise = categories.find(item => item.key === "fuel")?.amount ?? 0;
const fuelCostPerBusinessKmPaise = result?.sourceReadiness.fuel.status === "available" && distanceSummary?.complete && businessKm > 0
  ? fuelCostPaise / businessKm : undefined;
const businessKmLabel = distanceSummary?.complete
  ? businessKm.toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " km"
  : distanceSummary && businessKm > 0
    ? "Verified subtotal · " + businessKm.toLocaleString("en-IN", { maximumFractionDigits: 1 }) + " km"
    : "Unavailable";
const activeDaysLabel = result?.period.activeDrivingDayReadiness?.status === "available"
  ? String(result.period.activeDrivingDayCount ?? 0)
  : distanceProjection?.componentResults["active-driving-days"].status === "available"
    ? String(distanceProjection.componentResults["active-driving-days"].value!) : "Unavailable";
const averageKmLabel = distanceSummary?.complete && distanceSummary.averageBusinessKmPerActiveDrivingDay != null
  ? distanceSummary.averageBusinessKmPerActiveDrivingDay.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " km"
  : "Unavailable";
const revenueValueLabel = !result ? "Unavailable" : revenueSourceAvailable ? money(result.period.revenuePaise)
  : result.period.revenuePaise > 0 ? "Verified subtotal · " + money(result.period.revenuePaise) : "Unavailable";
const costValueLabel = !result ? "Unavailable" : costsSourceAvailable ? money(result.period.costPaise)
  : result.period.costPaise > 0 ? "Verified subtotal · " + money(result.period.costPaise) : "Unavailable";
const lifetimeRevenueValueLabel = !result ? "Unavailable" : lifetimeProfitAvailable ? money(result.lifetime.revenuePaise)
  : result.lifetime.revenuePaise > 0 ? "Verified subtotal · " + money(result.lifetime.revenuePaise) : "Unavailable";
const lifetimeCostValueLabel = !result ? "Unavailable" : lifetimeProfitAvailable ? money(result.lifetime.costPaise)
  : result.lifetime.costPaise > 0 ? "Verified subtotal · " + money(result.lifetime.costPaise) : "Unavailable";
const recordedCostPaise = categories.filter(item => ["platform-fee", "traffic-challan", "toll-parking", "miscellaneous"].includes(item.key))
  .reduce((sum, item) => sum + item.amount, 0);
const allocatedCostPaise = categories.filter(item => ["fuel", "maintenance", "emi", "compliance", "pre-business-manual-recovery"].includes(item.key))
  .reduce((sum, item) => sum + item.amount, 0);
const recordedCostLabel = costsSourceAvailable ? money(recordedCostPaise)
  : recordedCostPaise > 0 ? "Verified subtotal · " + money(recordedCostPaise) : "Unavailable";
const allocatedCostLabel = costsSourceAvailable ? money(allocatedCostPaise)
  : allocatedCostPaise > 0 ? "Verified subtotal · " + money(allocatedCostPaise) : "Unavailable";
const operatingState = distanceProjection
  ? costReadinessLabel(distanceProjection, distanceProjection.operatingBreakeven.status) : "Source unavailable";
const fullCostState = distanceProjection
  ? costReadinessLabel(distanceProjection, distanceProjection.fullCostBreakeven.status) : "Source unavailable";
const operatingValue = !distanceProjection ? "Unavailable"
  : distanceProjection.operatingBreakeven.status === "complete" && distanceProjection.operatingBreakeven.totalCostPaise !== undefined
    ? money(distanceProjection.operatingBreakeven.totalCostPaise)
    : distanceProjection.operatingBreakeven.verifiedSubtotalPaise > 0
      ? "Verified subtotal · " + money(distanceProjection.operatingBreakeven.verifiedSubtotalPaise)
      : distanceProjection.operatingBreakeven.status === "unavailable" ? "Unavailable" : "Amount withheld";
const fullCostValue = !distanceProjection ? "Unavailable"
  : distanceProjection.fullCostBreakeven.status === "complete" && distanceProjection.fullCostBreakeven.totalCostPaise !== undefined
    ? money(distanceProjection.fullCostBreakeven.totalCostPaise)
    : distanceProjection.fullCostBreakeven.verifiedSubtotalPaise > 0
      ? "Verified subtotal · " + money(distanceProjection.fullCostBreakeven.verifiedSubtotalPaise)
      : distanceProjection.fullCostBreakeven.status === "unavailable" ? "Unavailable" : "Amount withheld";
const operatingGapPaise = result && revenueSourceAvailable && distanceProjection?.operatingBreakeven.status === "complete" &&
  distanceProjection.operatingBreakeven.totalCostPaise !== undefined
  ? result.period.revenuePaise - distanceProjection.operatingBreakeven.totalCostPaise : undefined;
const fullCostGapPaise = result && revenueSourceAvailable && distanceProjection?.fullCostBreakeven.status === "complete" &&
  distanceProjection.fullCostBreakeven.totalCostPaise !== undefined
  ? result.period.revenuePaise - distanceProjection.fullCostBreakeven.totalCostPaise : undefined;
const gapLabel = (gap: number | undefined, kind: "operating" | "full-cost") => gap === undefined
  ? "Gap unavailable until earnings and costs are complete"
  : gap === 0 ? "At " + kind + " breakeven · " + money(0)
    : gap > 0 ? "Above " + kind + " breakeven · " + money(gap)
      : "Below " + kind + " breakeven · " + money(Math.abs(gap));
const monthlyTargetReason = result?.sourceReadiness.driverTarget.reason ?? "";
const monthlyTargetState = result?.sourceReadiness.driverTarget.status === "available"
  ? "Configured" : /not[_ -]?configured|unconfigured|missing/i.test(monthlyTargetReason) ? "Unconfigured" : "Source unavailable";
const monthlyTargetAvailable = monthlyTargetState === "Configured" && result?.period.monthlyDriverTargetPaise !== undefined;
const monthlyTargetValue = monthlyTargetAvailable ? money(result!.period.monthlyDriverTargetPaise!)
  : monthlyTargetState === "Unconfigured" ? "Unconfigured" : "Unavailable";
const currentOperationalDate = operationalToday();
const isMonthToDateSelected = !!result && from === currentOperationalDate.slice(0, 7) + "-01" && to === currentOperationalDate;
const monthToDateAchievementPercent = isMonthToDateSelected && targetAchievementAvailable && result.period.targetPaise !== undefined && result.period.targetPaise > 0
  ? Math.round((result.period.targetAchievementReadiness.value! + result.period.targetPaise) / result.period.targetPaise * 100)
  : undefined;
const monthToDateSurplus = isMonthToDateSelected && targetAchievementAvailable && result?.period.targetPaise !== undefined
  ? result.period.targetAchievementReadiness.value! + result.period.targetPaise : undefined;
const monthToDateRemaining = isMonthToDateSelected && targetAchievementAvailable && result?.period.targetPaise !== undefined
  ? Math.max(0, -result.period.targetAchievementReadiness.value!) : undefined;
const netPerKmLabel = profitAvailable && distanceSummary?.complete && businessKm > 0
  ? money(result!.period.profitReadiness.value! / businessKm) : "Unavailable";
const netPerHourLabel = profitAvailable && shiftDuration?.status === "available" &&
  shiftDuration.minutes !== undefined && shiftDuration.minutes > 0
  ? money(result!.period.profitReadiness.value! * 60 / shiftDuration.minutes) : "Unavailable";
const fuelShareLabel = costsSourceAvailable && result && result.period.costPaise > 0
  ? (fuelCostPaise / result.period.costPaise * 100).toFixed(1) + "%" : "Unavailable";
const insight = INSIGHT_DEFINITIONS[selectedInsight] ?? {
label: selectedInsight.startsWith("cost-kind:") ? CATEGORY_LABELS[selectedInsight.slice(9) as PerformanceCostKindV1] ?? "Cost category" : "Performance figure",
formula: selectedInsight.startsWith("cost-kind:")
? "This category total is the sum of verified daily amounts for this cost kind over the selected period."
: "The figure is calculated from the selected period's verified and allocated source records.",
};;
return <section className="performance-dashboard" aria-labelledby="performance-title">
<header className="performance-dashboard-heading">
<div><small>BUSINESS</small><h2 id="performance-title">Performance overview</h2>
<p>Explore verified costs and source details.</p></div>
<span className="performance-version">Calculation v{result?.calculationVersion ?? 1}</span>
</header>
<div className="performance-range-presets" role="group" aria-label="Performance date range presets">
<button type="button" className={rangePreset === "today" ? "active" : ""} onClick={() => { setFrom(today); setTo(today); setRangePreset("today"); }}>Today</button>
<button type="button" className={rangePreset === "week" ? "active" : ""} onClick={() => { const weekday = new Date(today + "T00:00:00Z").getUTCDay(); const daysFromMonday = (weekday + 6) % 7; setFrom(offsetDate(today, -daysFromMonday)); setTo(today); setRangePreset("week"); }}>This week</button>
<button type="button" className={rangePreset === "month" ? "active" : ""} onClick={() => { setFrom(today.slice(0, 7) + "-01"); setTo(today); setRangePreset("month"); }}>This month</button>
<button type="button" className={rangePreset === "custom" ? "active" : ""} onClick={() => setRangePreset("custom")}>Custom</button>
<button type="button" className={rangePreset === "lifetime" ? "active" : ""} disabled={!result} onClick={() => { if (result) { setFrom(result.businessStartDate); setTo(today); setRangePreset("lifetime"); } }}>Lifetime</button>
</div>
<form className="performance-period-form" onSubmit={calculate}>
<label>Period from<input type="date" required value={from} max={to} onChange={event => { setFrom(event.target.value); setRangePreset("custom"); }} /></label>
<label>Period to<input type="date" required value={to} min={from} onChange={event => { setTo(event.target.value); setRangePreset("custom"); }} /></label>
<button className="primary-action" type="submit" disabled={loading || !from || !to || from > to}
onClick={event => { event.preventDefault(); void calculate(); }}>
{loading ? "Calculating…" : "Refresh performance"}
</button>
</form>
{error && <p className="performance-error" role="alert">{error}</p>}
{distanceError && <p className="performance-loading" role="status">Distance and fuel-per-km metrics unavailable: {distanceError}</p>}
{!result && !loading && !error && <div className="performance-empty">
<strong>Ready to calculate</strong><p>Choose the reporting period and refresh to load the Performance figures.</p>
</div>}
{loading && <p className="performance-loading" role="status">Calculating from verified records…</p>}
{result && <>
<div className="performance-meta"><span>Business started <strong>{result.businessStartDate}</strong></span>
<span>Selected period <strong>{result.periodFrom} — {result.periodTo}</strong></span>
<span>Operational days <strong>{result.daily.length}</strong></span>
<a className={incomplete.length > 0 ? "performance-completeness-banner review" : "performance-completeness-banner complete"} href="#performance-provenance">
{incomplete.length > 0 ? "Provisional · " + incomplete.length + " source checks need review" : "Completeness checks passed"}
</a></div>
<PerformanceSourceReadinessPanel readiness={result.sourceReadiness} fullCostResult={distanceProjection} onOpenBusinessAdmin={context.onOpenBusinessAdmin} />
<section className="performance-milestones" aria-label="Three financial milestones">
  <article className="performance-milestone">
    <header><h3>{from === to ? "Daily Operating Breakeven" : "Operating Breakeven · selected period"}</h3>
      <span className={"performance-readiness-badge " + operatingState.toLowerCase().replaceAll(" ", "-")}>{operatingState}</span></header>
    <strong>{operatingValue}</strong><small>Operating costs only · traffic challans excluded</small><small>{gapLabel(operatingGapPaise, "operating")}</small>
  </article>
  <article className="performance-milestone">
    <header><h3>{from === to ? "Daily Full-Cost Breakeven" : "Full-Cost Breakeven · selected period"}</h3>
      <span className={"performance-readiness-badge " + fullCostState.toLowerCase().replaceAll(" ", "-")}>{fullCostState}</span></header>
    <strong>{fullCostValue}</strong><small>Operating costs plus applicable full-cost allocations</small><small>{gapLabel(fullCostGapPaise, "full-cost")}</small>
  </article>
  <article className="performance-milestone">
    <header><h3>Monthly Driver Target</h3>
      <span className={"performance-readiness-badge " + monthlyTargetState.toLowerCase().replaceAll(" ", "-")}>{monthlyTargetState}</span></header>
    <strong>{monthlyTargetValue}</strong>
    <small>Fixed monthly surplus target above Full-Cost; active days do not prorate it</small>
    {monthlyTargetState === "Unconfigured" && context.onOpenBusinessAdmin && <button type="button" onClick={context.onOpenBusinessAdmin}>Configure in Business/Admin</button>}
    {monthToDateSurplus === undefined
      ? <small>Select This month for month-to-date achievement.</small>
      : <small>Surplus achieved: {signedMoney(monthToDateSurplus)} · Remaining to month-to-date target: {money(monthToDateRemaining ?? 0)}</small>}
  </article>
</section>
<details className="performance-waterfall">
  <summary>Earnings-to-profit breakdown</summary>
  <div className="performance-waterfall-steps">
    <article><small>Earnings</small><strong>{revenueSourceAvailable ? money(result.period.revenuePaise) : result.period.revenuePaise > 0 ? "Verified subtotal · " + money(result.period.revenuePaise) : "Unavailable"}</strong></article>
    <article><small>Recorded expenses</small><strong>{recordedCostLabel}</strong><small>Platform fees, paid challans, tolls/parking and miscellaneous</small></article>
    <article><small>Allocated costs</small><strong>{allocatedCostLabel}</strong><small>Fuel, maintenance, EMI, compliance and pre-business recovery</small></article>
    <article><small>Provisional / incomplete sources</small><strong>{incomplete.length > 0 ? incomplete.length + " checks need review" : "None reported"}</strong>
      {incomplete.length > 0 && <ul>{incomplete.map((item, index) => <li key={item.source + ":" + index}>{item.source}{item.detail ? " · " + item.detail : ""}</li>)}</ul>}
    </article>
    <article><small>Calculated result</small><strong>{profitAvailable ? signedMoney(result.period.profitReadiness.value!) : "Withheld"}</strong></article>
  </div>
  <p>Recorded, allocated and provisional information stays distinct. An incomplete source never becomes a zero-cost assumption.</p>
</details>
<section className="performance-kpi-grid" aria-label="Period results">
<button type="button" className="performance-kpi performance-number-action" aria-label="Explain Period revenue" onClick={() => setSelectedInsight("period-revenue")}><small>{revenueSourceAvailable ? "Period revenue" : "Verified revenue subtotal"}</small><strong>{revenueValueLabel}</strong><span>{revenueSourceAvailable ? "Verified fares and fees" : "Partial revenue"}</span></button>
<button type="button" className="performance-kpi performance-number-action" aria-label="Explain Performance ledger cost subtotal" onClick={() => setSelectedInsight("period-cost")}><small>{costsSourceAvailable ? "Ledger costs" : "Verified cost subtotal"}</small><strong>{costValueLabel}</strong><span>{costsSourceAvailable ? "Includes paid challans and recovery; breakeven outputs shown separately" : "Partial ledger subtotal; total withheld"}</span></button>
<button type="button" className="performance-kpi performance-number-action" aria-label="Explain Period net position" onClick={() => setSelectedInsight("period-net")}><small>Period net position</small><strong className={profitAvailable ? (result.period.profitReadiness.value! >= 0 ? "positive" : "negative") : ""}>{profitAvailable ? signedMoney(result.period.profitReadiness.value!) : "Unavailable"}</strong><span>{profitAvailable ? "Revenue minus eligible costs" : "Withheld because required source data is incomplete"}</span></button>

<button type="button" className="performance-kpi performance-number-action" aria-label="Explain Business distance" onClick={() => setSelectedInsight("business-distance")}><small>Business distance</small><strong>{businessKmLabel}</strong><span>Confirmed allocated business kilometres</span></button>
<button type="button" className="performance-kpi performance-number-action" aria-label="Explain Fuel cost per business km" onClick={() => setSelectedInsight("fuel-per-km")}><small>Fuel cost per business km</small><strong>{fuelCostPerBusinessKmPaise === undefined ? "—" : money(fuelCostPerBusinessKmPaise)}</strong><span>{businessKm > 0 ? "Selected-period fuel cost ÷ confirmed business km" : "Unavailable without confirmed distance"}</span></button>
<button type="button" className="performance-kpi performance-number-action" aria-label="Explain active driving days" onClick={() => setSelectedInsight("active-driving-days")}><small>Active driving days</small><strong>{activeDaysLabel}</strong><span>Online shift plus at least one recorded ride</span></button>
<button type="button" className="performance-kpi performance-number-action" aria-label="Explain average business kilometres per active driving day" onClick={() => setSelectedInsight("average-km-active-day")}><small>Average km per active day</small><strong>{averageKmLabel}</strong><span>Confirmed business km ÷ qualifying active driving days</span></button>
</section>
<section className="performance-unit-economics" aria-label="Unit economics">
  <article><small>Net ₹/km</small><strong>{netPerKmLabel}</strong><small>Net position ÷ confirmed business kilometres</small></article>
  <article><small>Net ₹/hr</small><strong>{netPerHourLabel}</strong><small>Net position ÷ recorded shift hours</small></article>
  <article><small>Fuel Share %</small><strong>{fuelShareLabel}</strong><small>Fuel cost ÷ complete eligible costs</small></article>
</section>
<section className="performance-story" aria-labelledby="performance-lifetime-title">
<div className="performance-story-title"><small>BUSINESS STORY</small><h3>Am I ahead of breakeven?</h3></div>
<section className="performance-lifetime" aria-labelledby="performance-lifetime-title">
<header><div><small>FROM BUSINESS START DATE THROUGH PERIOD END</small><h3 id="performance-lifetime-title">Lifetime breakeven & target position</h3></div>
<button type="button" className={"performance-position performance-number-action " + (lifetimeTargetAchievementAvailable ? (result.lifetime.targetAchievementReadiness.value! >= 0 ? "positive" : "negative") : "")} aria-label="Explain Lifetime target position" onClick={() => setSelectedInsight("lifetime-target-position")}>{lifetimeTargetAchievementAvailable ? signedMoney(result.lifetime.targetAchievementReadiness.value!) : "Unavailable"}</button></header>
<div className="performance-lifetime-grid">
<button type="button" onClick={() => setSelectedInsight("lifetime-revenue")}><small>{revenueSourceAvailable ? "Lifetime revenue" : "Verified lifetime revenue subtotal"}</small><strong>{lifetimeRevenueValueLabel}</strong></button>
<button type="button" onClick={() => setSelectedInsight("lifetime-cost")}><small>{costsSourceAvailable ? "Lifetime ledger" : "Lifetime subtotal"}</small><strong>{lifetimeCostValueLabel}</strong></button>
<button type="button" onClick={() => setSelectedInsight("lifetime-net")}><small>Lifetime net</small><strong className={lifetimeProfitAvailable ? (result.lifetime.profitReadiness.value! >= 0 ? "positive" : "negative") : ""}>{lifetimeProfitAvailable ? signedMoney(result.lifetime.profitReadiness.value!) : "Unavailable"}</strong></button>
<button type="button" onClick={() => setSelectedInsight("lifetime-target")}><small>Accumulated target</small><strong>{result.sourceReadiness.driverTarget.status !== "available" || result.lifetime.targetPaise === undefined ? "Unavailable" : money(result.lifetime.targetPaise)}</strong></button>
<button type="button" onClick={() => setSelectedInsight("target-month-count")}><small>Target months counted</small><strong>{result.lifetime.elapsedCalendarMonths}</strong></button>
</div>
<p className="performance-explainer">Target position = verified revenue − Full-Cost − the calendar-day-prorated monthly surplus target. Active days do not prorate it.</p>
</section>
</section>
<section className="performance-understand" aria-labelledby="performance-understand-title">
<header><small>UNDERSTAND MY BUSINESS</small><h3 id="performance-understand-title">Money breakdown</h3></header>
<section className="performance-category-panel" aria-labelledby="performance-cost-breakdown-title">
<h3 id="performance-cost-breakdown-title">Explore performance by period</h3>
<div className="performance-tabs" role="tablist" aria-label="Performance detail views">
<button type="button" role="tab" aria-selected={activeView === "daily"} className={activeView === "daily" ? "active" : ""} onClick={() => setActiveView("daily")}>Daily details</button>
<button type="button" role="tab" aria-selected={activeView === "distance"} className={activeView === "distance" ? "active" : ""} onClick={() => setActiveView("distance")}>Distance history</button>
<button type="button" role="tab" aria-selected={activeView === "monthly"} className={activeView === "monthly" ? "active" : ""} onClick={() => setActiveView("monthly")}>Monthly roll-up</button>
<button type="button" role="tab" aria-selected={activeView === "passbook"} className={activeView === "passbook" ? "active" : ""} onClick={() => setActiveView("passbook")}>Driver Passbook</button>
<button type="button" role="tab" aria-selected={activeView === "recovery"} className={activeView === "recovery" ? "active" : ""} onClick={() => setActiveView("recovery")}>Pre-business recovery</button>
</div>
{activeView === "daily" && <div className="performance-table-wrap"><table className="performance-table">
<thead><tr><th>Operational date</th><th>Revenue subtotal</th><th>Ledger cost subtotal</th><th>Net</th><th>Record status</th></tr></thead>
<tbody>{result.daily.slice().reverse().map(row => <tr key={row.date}>
<td>{row.date}</td><td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("daily-revenue")}>{money(row.grossRevenuePaise)}</button></td>
<td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("daily-cost")}>{money(row.totalCostPaise)}</button></td>
<td><button type="button" className={"performance-table-number " + (row.profitReadiness.status === "available" ? (row.profitReadiness.value! >= 0 ? "positive" : "negative") : "")} onClick={() => setSelectedInsight("daily-net")}>{row.profitReadiness.status === "available" ? signedMoney(row.profitReadiness.value!) : "Unavailable"}</button></td>
<td><button type="button" className={"performance-table-number " + (row.complete ? "positive" : "negative")} onClick={() => setSelectedInsight("daily-completeness")}><span className={row.complete ? "performance-status complete" : "performance-status review"}>{row.complete ? "Complete" : "Review"}</span></button></td>
</tr>)}</tbody>
</table></div>}
{activeView === "distance" && <PerformanceDistanceHistory summary={distanceSummary}/>}
{activeView === "monthly" && <div className="performance-table-wrap"><table className="performance-table">
<caption>Ledger includes challans and recovery; breakeven outputs separate.</caption>
<thead><tr><th>Month</th><th>Revenue subtotal</th><th>Ledger cost subtotal</th><th>Net</th><th>Monthly target</th><th>Target position</th></tr></thead>
<tbody>{months.map(row => <tr key={row.month}><td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("monthly-net")}>{row.month}</button></td>
<td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("monthly-revenue")}>{money(row.revenue)}</button></td>
<td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("monthly-cost")}>{money(row.cost)}</button></td>
<td><button type="button" className={"performance-table-number " + (profitAvailable && row.profit !== undefined ? (row.profit >= 0 ? "positive" : "negative") : "")} onClick={() => setSelectedInsight("monthly-net")}>{profitAvailable && row.profit !== undefined ? signedMoney(row.profit) : "Unavailable"}</button></td>
<td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("monthly-target")}>{row.target === undefined ? "Unavailable" : money(row.target)}</button></td>
<td><button type="button" className={"performance-table-number " + (targetAchievementAvailable && row.targetPosition !== undefined ? (row.targetPosition >= 0 ? "positive" : "negative") : "")} onClick={() => setSelectedInsight("monthly-target-position")}>{targetAchievementAvailable && row.targetPosition !== undefined ? signedMoney(row.targetPosition) : "Unavailable"}</button></td></tr>)}</tbody>
</table></div>}
{activeView === "passbook" && !lifetimeTargetAchievementAvailable && <p className="performance-readiness-notice" role="status">Driver Passbook unavailable: Full-Cost or active-day evidence incomplete.</p>}
{activeView === "passbook" && lifetimeTargetAchievementAvailable && <div className="performance-recovery">
<div className="performance-recovery-summary">
<span>Expected cumulative surplus <strong>{money(result.passbook.expectedCumulativeTargetPaise)}</strong></span>
<span>Actual cumulative surplus <strong>{money(result.passbook.actualEligibleSurplusPaise)}</strong></span>
<span>{result.passbook.positionPaise >= 0 ? "Ahead of target" : "Behind target"} <strong>{signedMoney(result.passbook.positionPaise)}</strong></span>
<span>Remaining to target <strong>{money(result.passbook.remainingTargetPaise)}</strong></span>
</div>
<p className="performance-explainer">Passbook progress runs from the Business Start Date. Daily actual surplus is gross completed-trip fares and cancellation fees minus the same verified full-cost expenses used by Performance. Earlier shortfalls carry forward and later surplus can recover them.</p>
<div className="performance-table-wrap"><table className="performance-table">
<thead><tr><th>Date</th><th>Expected cumulative</th><th>Actual daily surplus</th><th>Actual cumulative</th><th>Ahead / behind</th><th>Remaining</th><th>Source records</th></tr></thead>
<tbody>{result.passbook.daily.slice().reverse().map(row => <tr key={row.date}>
<td>{row.date}</td><td>{money(row.expectedCumulativeTargetPaise)}</td>
<td>{signedMoney(row.actualDailySurplusPaise)}</td><td>{signedMoney(row.actualCumulativeSurplusPaise)}</td>
<td className={row.positionPaise >= 0 ? "positive" : "negative"}>{signedMoney(row.positionPaise)}</td>
<td>{money(row.remainingTargetPaise)}</td>
<td><details><summary>{row.sourceRefs.length} source{row.sourceRefs.length === 1 ? "" : "s"}</summary>
<ul>{row.sourceRefs.map((ref, index) => <li key={ref.sourceId + ":" + ref.revision + ":" + index}>
{ref.sourceId} · revision {ref.revision}{ref.scheduleVersion === undefined ? "" : " · schedule " + ref.scheduleVersion}
</li>)}</ul>
</details></td>
</tr>)}</tbody>
</table></div>
</div>}
{activeView === "recovery" && <div className="performance-recovery">
<div className="performance-recovery-summary"><span>Recovery window <strong>{result.recovery.from} — {result.recovery.toExclusive} (exclusive)</strong></span>
<span>Total eligible pre-business amounts <strong>{money(result.recovery.totalPaise)}</strong></span></div>
<div className="performance-table-wrap"><table className="performance-table">
<thead><tr><th>Source / note</th><th>Origin</th><th>Allocated daily</th><th>Source revision</th></tr></thead>
<tbody>{result.recovery.daily.filter(row => row.date >= result.periodFrom && row.date <= result.periodTo).slice(-90).map((row, index) => <tr key={row.sourceId + ":" + row.date + ":" + index}>
<td>{row.note}<small className="performance-subtext">{row.date}</small></td><td>{row.origin}</td>
<td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("recovery-allocation")}>{money(row.amountPaise)}</button></td>
<td><button type="button" className="performance-table-number" onClick={() => setSelectedInsight("recovery-source-revision")}>{row.sourceId} · r{row.revision}</button></td></tr>)}</tbody>
</table></div><p className="performance-explainer">Showing at most the most recent 90 recovery dates within the selected period. The full calculation window is exactly 18 months from business start.</p>
</div>}
</section>
<section className="performance-category-panel" aria-labelledby="performance-category-list-title">
<h3 id="performance-category-list-title">Selected period cost breakdown</h3>
{categories.length === 0 ? <p>No verified costs were allocated to this period.</p> : <div className="performance-category-list">
{categories.map(item => <button type="button" className="performance-category-row performance-number-action" key={item.key} onClick={() => setSelectedInsight("cost-kind:" + item.key)}><span>{item.label}</span><strong>{money(item.amount)}</strong></button>)}
</div>}
</section>
</section>
<section className="performance-check-numbers" aria-labelledby="performance-check-numbers-title">
<header><small>CHECK MY NUMBERS</small><h3 id="performance-check-numbers-title">Figure calculations</h3></header>
<div className="performance-insight" aria-live="polite"><h4>{insight.label}</h4><p className="performance-formula">{insight.formula}</p><details><summary>Source-record path ({result.provenance.sourceRefs.length} source references)</summary><p>These immutable source IDs and revisions are passed through the Performance calculation provenance from their owning modules. Use the owning module's record/history view to inspect or correct source data; Performance is read-only.</p><ul>{result.provenance.sourceRefs.map((ref, index) => <li key={ref.sourceId + ":" + ref.revision + ":" + index}>{ref.sourceId} · revision {ref.revision}</li>)}</ul></details></div>
<details className="performance-provenance" id="performance-provenance"><summary>Calculation completeness & source provenance ({result.provenance.sourceRefs.length} source references)</summary>
{incomplete.length === 0 ? <p>All supplied completeness checks are complete.</p> : <ul>{incomplete.map((item, index) =>
<li key={item.source + ":" + index}><strong>{item.source}:</strong> {item.status}{item.detail ? " — " + item.detail : ""}</li>)}</ul>}
<p>Calculation ID {result.calculationId} · version {result.calculationVersion}</p>
<details><summary>Source IDs and revisions</summary><ul>{result.provenance.sourceRefs.map((ref, index) =>
<li key={ref.sourceId + ":" + ref.revision + ":" + index}>{ref.sourceId} · revision {ref.revision}</li>)}</ul></details>
</details>
</section>
</>}
</section>;
}
