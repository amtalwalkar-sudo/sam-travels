import { PeriodNavigation } from "./PeriodNavigation";
import { TimelineEventCard, type TimelineEventCardModel } from "./TimelineEventCard";
import { TimelineEventDetail, type TimelineEventDetailModel } from "./TimelineEventDetail";
import { TimelineShiftDetail, type TimelineShiftDetailModel } from "./TimelineShiftDetail";
import "./timeline.css";

export type TimelineScreenShellProps = Readonly<{
  selectedDate: string;
  today: string;
  selectedPeriodLabel: string;
  earnedLabel: string;
  outflowLabel: string;
  filter: "all" | "trips" | "fuel" | "tolls_parking";
  loading: boolean;
  hasLoadedModel: boolean;
  error: string;
  financialError: string;
  integrityIssues: readonly string[];
  events: readonly TimelineEventCardModel[];
  selectedEvent: TimelineEventDetailModel | null;
  selectedShift: TimelineShiftDetailModel | null;
  onDateChange: (date: string) => void;
  onMove: (direction: -1 | 1) => void;
  onToday: () => void;
  onFilterChange: (filter: "all" | "trips" | "fuel" | "tolls_parking") => void;
  onRefresh: () => void;
  onOpenEvent: (eventId: string) => void;
  onCloseEvent: () => void;
  onCloseShift: () => void;
}>;

/** Replaceable Timeline shell; it receives display values and callbacks only. */
export function TimelineScreenShell(props: TimelineScreenShellProps) {
  const { selectedDate, today, selectedPeriodLabel, earnedLabel, outflowLabel, filter,
    loading, hasLoadedModel, error, financialError, integrityIssues, events,
    selectedEvent, selectedShift, onDateChange, onMove, onToday, onFilterChange,
    onRefresh, onOpenEvent, onCloseEvent, onCloseShift } = props;
  const filters = [
    { id: "all" as const, label: "All" }, { id: "trips" as const, label: "Trips" },
    { id: "fuel" as const, label: "Fuel" }, { id: "tolls_parking" as const, label: "Tolls/Park" },
  ];
  return <section className="timeline-screen" aria-label="Timeline history">
    <header className="timeline-toolbar">
      <div className="timeline-heading"><small>YOUR WORK</small><h2>Timeline</h2></div>
      <button type="button" className="timeline-refresh" onClick={onRefresh} disabled={loading}>Refresh</button>
    </header>
    <div className="timeline-overview-row">
      <PeriodNavigation selectedDate={selectedDate} today={today} onDateChange={onDateChange} onMove={onMove} onToday={onToday} />
      <div className="timeline-financial-header" aria-label="Operational day financial summary">
        <div><small>Earned</small><strong>{earnedLabel}</strong></div>
        <div><small>Outflow</small><strong>{outflowLabel}</strong></div>
      </div>
    </div>
    <p className="timeline-selected-period">{selectedPeriodLabel}</p>
    <nav className="timeline-filter-strip" aria-label="Filter operational day activity">
      {filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id}
        className={filter === item.id ? "selected" : ""} onClick={() => onFilterChange(item.id)}>{item.label}</button>)}
    </nav>
    {error && <p className="timeline-error" role="alert">{error}</p>}
    {financialError && <p className="timeline-source-notice" role="status">{financialError}</p>}
    {loading && hasLoadedModel && <p className="timeline-refreshing" role="status">Refreshing activity · showing the last loaded records</p>}
    {integrityIssues.length > 0 && <aside className="timeline-integrity" role="alert">
      <strong>Some recorded activity needs review.</strong>
      <ul>{integrityIssues.map((issue, index) => <li key={issue + ":" + index}>{issue.replaceAll("_", " ")}</li>)}</ul>
    </aside>}
    {loading && !hasLoadedModel && <p className="timeline-empty" role="status">Loading your activity…</p>}
    {!loading && !error && !financialError && events.length === 0 &&
      <p className="timeline-empty">{filter === "all" ? "No activity recorded for this operational day." :
        "No " + (filter === "tolls_parking" ? "Tolls/Park" : filter) + " entries recorded for this operational day."}</p>}
    <section className="timeline-stream" aria-label={"Activity for " + selectedPeriodLabel}>
      {events.map(event => <TimelineEventCard key={event.id} event={event} onOpen={onOpenEvent} />)}
    </section>
    <p className="timeline-attribution">Location names powered by <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></p>
    <p className="timeline-readonly-note">Timeline is read-only. Shift and trip records remain owned by Work and Log Book.</p>
    <TimelineEventDetail event={selectedEvent} onClose={onCloseEvent} />
    <TimelineShiftDetail shift={selectedShift} onClose={onCloseShift} />
  </section>;
}
