import { useEffect, useMemo, useState } from "react";
import type { DriveDailyReadModelV1 } from "./drive-screen-model";

type LoadDaily = (date: string) => Promise<DriveDailyReadModelV1>;
type ShiftEnd = Readonly<{ eventId: string; transitionAt: string }>;

function operationalDateAt(instant: string): string {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(instant));
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23",
  }).format(new Date(instant)));
  return hour < 4
    ? new Date(Date.parse(date + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10)
    : date;
}
function money(paise: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR",
    minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
}

export function EndOfDaySummary({ shiftEnd, loadDaily, alwaysVisible = false }: {
  shiftEnd: ShiftEnd; loadDaily: LoadDaily; alwaysVisible?: boolean;
}) {
  const [dismissedEventId, setDismissedEventId] = useState<string>();
  const [model, setModel] = useState<DriveDailyReadModelV1>();
  const [error, setError] = useState("");
  const date = useMemo(() => operationalDateAt(shiftEnd.transitionAt), [shiftEnd.transitionAt]);
  useEffect(() => {
    setModel(undefined); setError(""); setDismissedEventId(undefined);
    let live = true;
    void loadDaily(date).then(value => { if (live) setModel(value); })
      .catch(cause => { if (live) setError(cause instanceof Error ? cause.message : "Daily summary unavailable."); });
    return () => { live = false; };
  }, [date, loadDaily, shiftEnd.eventId]);
  if (!alwaysVisible && dismissedEventId === shiftEnd.eventId) return null;
  const daily = model?.performanceDaily;
  const allocatedCosts = daily ? Object.values(daily.costs).reduce((sum, value) => sum + value, 0) : undefined;
  const profitAvailable = !!model?.revenueAvailable && daily?.profitReadiness.status === "available" && daily.profitReadiness.value !== undefined;
  const operating = model?.breakeven?.operatingBreakeven;
  const fullCost = model?.breakeven?.fullCostBreakeven;
  return <section className="end-of-day-summary" aria-label="End-of-Day summary">
    <header><div><small>SHIFT COMPLETED</small><h2>End-of-Day Summary</h2><span>{date}</span></div>
      {!alwaysVisible && <button type="button" onClick={() => setDismissedEventId(shiftEnd.eventId)}>Dismiss</button>}
    </header>
    {error && <p role="status">Some summary sources are unavailable: {error}</p>}
    {model?.performanceError && <p role="status">Recorded revenue / cost source unavailable: {model.performanceError}</p>}
    {model?.breakevenError && <p role="status">Breakeven source unavailable: {model.breakevenError}</p>}
    {!model && !error && <p role="status">Preparing your verified daily summary…</p>}
    {model && <>
      <div className="end-of-day-metrics">
        <div><small>Recorded revenue</small><strong>{daily && model?.revenueAvailable ? money(daily.grossRevenuePaise) : "Unavailable"}</strong></div>
        <div><small>{profitAvailable ? "Allocated eligible costs" : "Verified cost subtotal (incomplete)"}</small><strong>{profitAvailable && allocatedCosts !== undefined ? money(allocatedCosts) : allocatedCosts !== undefined && allocatedCosts > 0 ? money(allocatedCosts) : "Unavailable"}</strong></div>
        <div><small>Calculated profit</small><strong>{profitAvailable ? money(daily!.profitReadiness.value!) : "Unavailable"}</strong></div>
      </div>
      <p className="end-of-day-readiness">{profitAvailable
        ? "Profit is calculated from verified daily revenue and eligible allocated costs."
        : "Profit is withheld because one or more required source checks are incomplete. Recorded revenue and allocated costs are shown separately."}</p>
      <div className="end-of-day-breakeven">
        <span>Operating Breakeven · {operating?.status === "complete" ? money(operating.totalCostPaise!) : operating?.status ?? "Unavailable"}</span>
        <span>Full-Cost Breakeven · {fullCost?.status === "complete" ? money(fullCost.totalCostPaise!) : fullCost?.status ?? "Unavailable"}</span>
      </div>
    </>}
    {alwaysVisible && <small className="end-of-day-source">Shift-end event · {shiftEnd.eventId}</small>}
    {!alwaysVisible && <a href="#timeline">View this shift in Timeline</a>}
  </section>;
}
