import type { BreakevenPeriodResultV1 } from "../../../domain/src/full-cost-breakeven";
import type { PerformanceCalculationResultV1 } from "../../../domain/src/performance-calculation-v1";
import { aggregateCosts, costReadinessLabel, money, operationalToday, signedMoney, type ShiftDurationReadModelV1 } from "./performance-screen-model";

export type PerformanceFinancialInterpretationProps = Readonly<{
  result: PerformanceCalculationResultV1;
  distanceProjection?: BreakevenPeriodResultV1;
  from: string;
  to: string;
  shiftDuration?: ShiftDurationReadModelV1;
  onOpenBusinessAdmin?: () => void;
}>;

/** Read-only interpretation of existing Performance outputs; this component owns no calculations or persistence. */
export function PerformanceFinancialInterpretation({
  result, distanceProjection, from, to, shiftDuration, onOpenBusinessAdmin,
}: PerformanceFinancialInterpretationProps) {
  const categories = aggregateCosts(result);
  const incomplete = result.provenance.completeness.filter(item => item.status !== "complete");
  const revenueAvailable = result.sourceReadiness.revenue.status === "available";
  const costsAvailable = [
    result.sourceReadiness.fuel, result.sourceReadiness.maintenance,
    result.sourceReadiness.datedOperatingCosts, result.sourceReadiness.emi,
    result.sourceReadiness.compliance, result.sourceReadiness.manualPreBusinessCosts,
  ].every(item => item.status === "available");
  const profitAvailable = result.period.profitReadiness.status === "available";
  const targetAvailable = result.period.targetAchievementReadiness.status === "available";
  const distanceSummary = distanceProjection?.distanceSummary;
  const businessKm = distanceSummary?.totalBusinessKm ??
    distanceProjection?.daily.reduce((sum, row) => sum + row.businessKm, 0) ?? 0;
  const fuelCostPaise = categories.find(item => item.key === "fuel")?.amount ?? 0;
  const recordedCostPaise = categories.filter(item =>
    ["platform-fee", "traffic-challan", "toll-parking", "miscellaneous"].includes(item.key))
    .reduce((sum, item) => sum + item.amount, 0);
  const allocatedCostPaise = categories.filter(item =>
    ["fuel", "maintenance", "emi", "compliance", "pre-business-manual-recovery"].includes(item.key))
    .reduce((sum, item) => sum + item.amount, 0);
  const recordedCostLabel = costsAvailable ? money(recordedCostPaise)
    : recordedCostPaise > 0 ? "Verified subtotal · " + money(recordedCostPaise) : "Unavailable";
  const allocatedCostLabel = costsAvailable ? money(allocatedCostPaise)
    : allocatedCostPaise > 0 ? "Verified subtotal · " + money(allocatedCostPaise) : "Unavailable";

  const operatingState = distanceProjection
    ? costReadinessLabel(distanceProjection, distanceProjection.operatingBreakeven.status) : "Source unavailable";
  const fullCostState = distanceProjection
    ? costReadinessLabel(distanceProjection, distanceProjection.fullCostBreakeven.status) : "Source unavailable";
  const operating = distanceProjection?.operatingBreakeven;
  const fullCost = distanceProjection?.fullCostBreakeven;
  const outputValue = (output: typeof operating) => !output ? "Unavailable"
    : output.status === "complete" && output.totalCostPaise !== undefined ? money(output.totalCostPaise)
    : output.verifiedSubtotalPaise > 0 ? "Verified subtotal · " + money(output.verifiedSubtotalPaise)
    : output.status === "unavailable" ? "Unavailable" : "Amount withheld";
  const operatingGap = revenueAvailable && operating?.status === "complete" && operating.totalCostPaise !== undefined
    ? result.period.revenuePaise - operating.totalCostPaise : undefined;
  const fullCostGap = revenueAvailable && fullCost?.status === "complete" && fullCost.totalCostPaise !== undefined
    ? result.period.revenuePaise - fullCost.totalCostPaise : undefined;
  const gapLabel = (gap: number | undefined, kind: "operating" | "full-cost") => gap === undefined
    ? "Gap unavailable until earnings and costs are complete"
    : gap === 0 ? "At " + kind + " breakeven · " + money(0)
    : gap > 0 ? "Above " + kind + " breakeven · " + money(gap)
    : "Below " + kind + " breakeven · " + money(Math.abs(gap));

  const targetReason = result.sourceReadiness.driverTarget.reason ?? "";
  const monthlyTargetAvailable = result.sourceReadiness.driverTarget.status === "available" &&
    result.period.monthlyDriverTargetPaise !== undefined;
  const monthlyTargetState = monthlyTargetAvailable ? "Configured"
    : /not[_ -]?configured|unconfigured|missing/i.test(targetReason) ? "Unconfigured" : "Source unavailable";
  const monthlyTargetValue = monthlyTargetAvailable ? money(result.period.monthlyDriverTargetPaise!)
    : monthlyTargetState === "Unconfigured" ? "Unconfigured" : "Unavailable";
  const currentOperationalDate = operationalToday();
  const monthToDateSelected = from === currentOperationalDate.slice(0, 7) + "-01" && to === currentOperationalDate;
  const monthToDateSurplus = monthToDateSelected && targetAvailable && result.period.targetPaise !== undefined
    ? result.period.targetAchievementReadiness.value! + result.period.targetPaise : undefined;
  const monthToDateRemaining = monthToDateSelected && targetAvailable && result.period.targetPaise !== undefined
    ? Math.max(0, -result.period.targetAchievementReadiness.value!) : undefined;

  const netPerKm = profitAvailable && distanceSummary?.complete && businessKm > 0
    ? money(result.period.profitReadiness.value! / businessKm) : "Unavailable";
  const netPerHour = profitAvailable && shiftDuration?.status === "available" &&
    shiftDuration.minutes !== undefined && shiftDuration.minutes > 0
    ? money(result.period.profitReadiness.value! * 60 / shiftDuration.minutes) : "Unavailable";
  const fuelShare = costsAvailable && result.period.costPaise > 0
    ? (fuelCostPaise / result.period.costPaise * 100).toFixed(1) + "%" : "Unavailable";
  const revenueLabel = revenueAvailable ? money(result.period.revenuePaise)
    : result.period.revenuePaise > 0 ? "Verified subtotal · " + money(result.period.revenuePaise) : "Unavailable";
  const className = (label: string) => label.toLowerCase().replaceAll(" ", "-");

  return <>
    <section className="performance-milestones" aria-label="Three financial milestones">
      <article className="performance-milestone">
        <header><h3>{from === to ? "Daily Operating Breakeven" : "Operating Breakeven · selected period"}</h3>
          <span className={"performance-readiness-badge " + className(operatingState)}>{operatingState}</span></header>
        <strong>{outputValue(operating)}</strong>
        <small>Operating costs only · traffic challans excluded</small>
        <small>{gapLabel(operatingGap, "operating")}</small>
      </article>
      <article className="performance-milestone">
        <header><h3>{from === to ? "Daily Full-Cost Breakeven" : "Full-Cost Breakeven · selected period"}</h3>
          <span className={"performance-readiness-badge " + className(fullCostState)}>{fullCostState}</span></header>
        <strong>{outputValue(fullCost)}</strong>
        <small>Operating costs plus applicable full-cost allocations</small>
        <small>{gapLabel(fullCostGap, "full-cost")}</small>
      </article>
      <article className="performance-milestone">
        <header><h3>Monthly Driver Target</h3>
          <span className={"performance-readiness-badge " + className(monthlyTargetState)}>{monthlyTargetState}</span></header>
        <strong>{monthlyTargetValue}</strong>
        <small>Fixed monthly surplus target above Full-Cost; active days do not prorate it</small>
        {monthToDateSurplus === undefined
          ? <small>Select This month for month-to-date achievement.</small>
          : <small>Surplus achieved: {signedMoney(monthToDateSurplus)} · Remaining to month-to-date target: {money(monthToDateRemaining ?? 0)}</small>}
        {monthlyTargetState === "Unconfigured" && onOpenBusinessAdmin &&
          <button type="button" onClick={onOpenBusinessAdmin}>Configure in Business/Admin</button>}
      </article>
    </section>
    <details className="performance-waterfall">
      <summary>Earnings-to-profit breakdown</summary>
      <div className="performance-waterfall-steps">
        <article><small>Earnings</small><strong>{revenueLabel}</strong></article>
        <article><small>Recorded expenses</small><strong>{recordedCostLabel}</strong><small>Platform fees, paid challans, tolls/parking and miscellaneous</small></article>
        <article><small>Allocated costs</small><strong>{allocatedCostLabel}</strong><small>Fuel, maintenance, EMI, compliance and pre-business recovery</small></article>
        <article><small>Provisional / incomplete sources</small><strong>{incomplete.length > 0 ? incomplete.length + " checks need review" : "None reported"}</strong>
          {incomplete.length > 0 && <ul>{incomplete.map((item, index) =>
            <li key={item.source + ":" + index}>{item.source}{item.detail ? " · " + item.detail : ""}</li>)}</ul>}
        </article>
        <article><small>Calculated result</small><strong>{profitAvailable ? signedMoney(result.period.profitReadiness.value!) : "Withheld"}</strong></article>
      </div>
      <p>Recorded, allocated and provisional information stays distinct. An incomplete source never becomes a zero-cost assumption.</p>
    </details>
    <section className="performance-unit-economics" aria-label="Unit economics">
      <article><small>Net ₹/km</small><strong>{netPerKm}</strong><small>Net position ÷ confirmed business kilometres</small></article>
      <article><small>Net ₹/hr</small><strong>{netPerHour}</strong><small>Net position ÷ recorded shift hours</small></article>
      <article><small>Fuel Share %</small><strong>{fuelShare}</strong><small>Fuel cost ÷ complete eligible costs</small></article>
    </section>
  </>;
}
