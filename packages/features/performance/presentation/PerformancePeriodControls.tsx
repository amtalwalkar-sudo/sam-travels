import type { FormEvent } from "react";

export type PerformanceRangePreset = "today" | "week" | "month" | "custom" | "lifetime";
export type PerformancePeriodControlsProps = Readonly<{
  today: string;
  from: string;
  to: string;
  rangePreset: PerformanceRangePreset;
  loading: boolean;
  calculationVersion: number;
  businessStartDate?: string;
  onPresetChange: (preset: PerformanceRangePreset) => void;
  onFromChange: (date: string) => void;
  onToChange: (date: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}>;

/** Compact period controls; all date semantics remain owned by the screen. */
export function PerformancePeriodControls({
  today, from, to, rangePreset, loading, calculationVersion, businessStartDate,
  onPresetChange, onFromChange, onToChange, onSubmit,
}: PerformancePeriodControlsProps) {
  return <>
    <header className="performance-dashboard-heading">
      <div><small>BUSINESS</small><h2 id="performance-title">Performance overview</h2>
        <p>Explore verified costs and source details.</p></div>
      <span className="performance-version">Calculation v{calculationVersion}</span>
    </header>
    <div className="performance-range-presets" role="group" aria-label="Performance date range presets">
      <button type="button" className={rangePreset === "today" ? "active" : ""} onClick={() => onPresetChange("today")}>Today</button>
      <button type="button" className={rangePreset === "week" ? "active" : ""} onClick={() => onPresetChange("week")}>This week</button>
      <button type="button" className={rangePreset === "month" ? "active" : ""} onClick={() => onPresetChange("month")}>This month</button>
      <button type="button" className={rangePreset === "custom" ? "active" : ""} onClick={() => onPresetChange("custom")}>Custom</button>
      <button type="button" className={rangePreset === "lifetime" ? "active" : ""} disabled={!businessStartDate}
        onClick={() => onPresetChange("lifetime")}>Lifetime</button>
    </div>
    <form className="performance-period-form" onSubmit={onSubmit}>
      <label>Period from<input type="date" required value={from} max={to}
        onChange={event => onFromChange(event.target.value)} /></label>
      <label>Period to<input type="date" required value={to} min={from}
        onChange={event => onToChange(event.target.value)} /></label>
      <button className="primary-action" type="submit" disabled={loading || !from || !to || from > to}>
        {loading ? "Calculating…" : "Refresh performance"}
      </button>
    </form>
  </>;
}
