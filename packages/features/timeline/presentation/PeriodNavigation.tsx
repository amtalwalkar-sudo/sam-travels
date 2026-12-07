export type TimelinePeriodNavigationProps = Readonly<{
  selectedDate: string;
  today: string;
  onDateChange: (date: string) => void;
  onMove: (direction: -1 | 1) => void;
  onToday: () => void;
}>;

/** Compact operational-day controls; the screen owns the 04:00 date policy. */
export function PeriodNavigation(props: TimelinePeriodNavigationProps) {
  const { selectedDate, today, onDateChange, onMove, onToday } = props;
  return <section className="timeline-period" aria-label="Choose operational day">
    <button type="button" className="timeline-day-step" aria-label="Previous operational day" onClick={() => onMove(-1)}>‹</button>
    <label className="timeline-day-choice">
      <small>OPERATIONAL DAY</small>
      <input aria-label="Choose operational day" type="date" value={selectedDate} max={today}
        onChange={event => onDateChange(event.target.value)} />
    </label>
    <button type="button" className="timeline-day-step" aria-label="Next operational day"
      onClick={() => onMove(1)} disabled={selectedDate >= today}>›</button>
    <button type="button" className="timeline-today" onClick={onToday} disabled={selectedDate === today}>Today</button>
  </section>;
}
