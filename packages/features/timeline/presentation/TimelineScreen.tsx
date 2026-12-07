import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DriverEvent } from "../../../domain/src/driver-workflow";
import type { TimelineMetric, TimelineMetricId, TimelineShiftProjection } from "../../../domain/src/timeline";
import type { TimelineDailyFinancialSummary, TimelineFinancialEvent, TimelineFilter, TimelineScreenContext } from "./timeline-screen-model";
import type { TimelineLocationEnrichment, TimelineLocationMap } from "../application/timeline-reverse-geocoding";
import type { TimelineEventDetailModel } from "./TimelineEventDetail";
import type { TimelineShiftDetailModel } from "./TimelineShiftDetail";
import { timelineShiftDisplayStatus } from "./timeline-shift-status";
import { TimelineScreenShell } from "./TimelineScreenShell";
import type { TimelineEventCardModel } from "./TimelineEventCard";
import { indiaOperationalDate, moveTimelineDate, operationalDayBounds, formatTimelineDate, formatTimelineEventTime } from "./timeline-date";

function eventTitle(event: DriverEvent): string {
  const names: Record<string, string> = {
    shift_start: "Shift started", shift_end: "Shift ended",
    trip_create: "Pickup started", start_ride: "Ride started",
    end_ride: "Ride completed", cancel_ride: "Pickup cancelled",
    trip_start: "Ride started", trip_end: "Ride completed", ride_cancel: "Ride cancelled",
  };
  return names[event.command.eventType] ?? event.command.eventType.replaceAll("_", " ");
}
function elapsed(start: string, end: string): number | undefined {
  const from = Date.parse(start), to = Date.parse(end);
  return Number.isFinite(from) && Number.isFinite(to) && to >= from ? (to - from) / 60_000 : undefined;
}
function durationLabel(minutes: number): string {
  const seconds = Math.round(minutes * 60);
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return hours > 0
    ? [hours, mins, secs].map(value => String(value).padStart(2, "0")).join(":")
    : mins + "m " + String(secs).padStart(2, "0") + "s";
}
function metricLabel(metric: TimelineMetric): string {
  if (metric.status !== "available") {
    if (metric.status === "pending") return "In progress";
    if (metric.status === "invalid") return "Needs review";
    if (metric.status === "not_applicable") return "Not applicable";
    return "Not available";
  }
  if (metric.unit === "count") return String(metric.value);
  if (metric.unit === "minutes") return durationLabel(metric.value);
  if (metric.unit === "km") return metric.value.toFixed(1) + " km";
  if (metric.unit === "minor_currency_units") {
    if (metric.currency) return new Intl.NumberFormat("en-IN", {
      style: "currency", currency: metric.currency, maximumFractionDigits: 2,
    }).format(metric.value / 100);
    return new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      .format(metric.value / 100) + " · currency not supplied";
  }
  return "Not available";
}
const METRICS: Array<[TimelineMetricId, string]> = [
  ["total_fare", "Total fare"], ["shift_duration", "Shift duration"],
  ["passenger_trip_time", "Passenger trip time"], ["pickup_time", "Pickup time"],
  ["idle_time", "Idle time"], ["completed_ride_count", "Completed rides"],
  ["cancelled_attempt_count", "Cancelled attempts"], ["toll_total", "Toll"],
  ["parking_total", "Parking"], ["business_km", "Business distance"],
];
function locationLabel(event: DriverEvent, location?: TimelineLocationEnrichment): string {
  if (location?.status === "resolved") return location.label ?? "Location captured · place name not available";
  if (location?.status === "pending") return "Location captured · place name pending";
  if (location?.status === "unavailable") return "Location captured · place name will retry";
  return event.gps ? "Location captured · name not available" : "Location not available";
}
function eventDescription(event: DriverEvent, allEvents: readonly DriverEvent[]): string {
  const kind = event.command.eventType;
  const at = event.command.transitionAt;
  const starts = allEvents.filter(item => item.command.eventType === "trip_create" || item.command.eventType === "trip_start");
  const rideStarts = allEvents.filter(item => item.command.eventType === "start_ride" || item.command.eventType === "trip_start");
  if (kind === "start_ride" || kind === "cancel_ride" || kind === "ride_cancel") {
    const start = [...starts].reverse().find(item => Date.parse(item.command.transitionAt) <= Date.parse(at));
    const minutes = start ? elapsed(start.command.transitionAt, at) : undefined;
    return minutes === undefined ? "Pickup duration unavailable" :
      durationLabel(minutes) + (kind === "start_ride" ? " to pickup" : " until cancellation");
  }
  if (kind === "end_ride" || kind === "trip_end") {
    const start = [...rideStarts].reverse().find(item => Date.parse(item.command.transitionAt) <= Date.parse(at));
    const minutes = start ? elapsed(start.command.transitionAt, at) : undefined;
    return minutes === undefined ? "Ride duration unavailable" : "Ride duration · " + durationLabel(minutes);
  }
  if (kind === "trip_create") return "Pickup journey started";
  if (kind === "shift_start" || kind === "shift_end") return "Recorded driver action";
  return "Recorded system activity";
}
function eventKind(event: DriverEvent): TimelineEventCardModel["kind"] {
  const kind = event.command.eventType;
  if (kind === "shift_start" || kind === "shift_end") return "shift";
  if (kind === "trip_create") return "pickup";
  if (kind === "start_ride" || kind === "end_ride" || kind === "trip_start" || kind === "trip_end") return "ride";
  if (kind === "cancel_ride" || kind === "ride_cancel") return "cancelled";
  return "other";
}
function money(paise: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR",
    minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
}
function isTripEvent(event: DriverEvent): boolean {
  return ["trip_create", "start_ride", "end_ride", "cancel_ride", "trip_start", "trip_end", "ride_cancel"]
    .includes(event.command.eventType);
}
type LoadedTimeline = Awaited<ReturnType<TimelineScreenContext["loadTimeline"]>>;
type TimelineModel = LoadedTimeline["model"] & { locations: TimelineLocationMap };

export function TimelineScreen({ context }: { context: TimelineScreenContext }) {
  const [selectedDate, setSelectedDate] = useState(indiaOperationalDate(new Date()));
  const [followsToday, setFollowsToday] = useState(true);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [model, setModel] = useState<TimelineModel | null>(null);
  const [financialEntries, setFinancialEntries] = useState<readonly TimelineFinancialEvent[]>([]);
  const [dailySummary, setDailySummary] = useState<TimelineDailyFinancialSummary | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [financialError, setFinancialError] = useState("");
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [selectedEvent, setSelectedEvent] = useState<TimelineEventDetailModel | null>(null);
  const [selectedShift, setSelectedShift] = useState<TimelineShiftDetailModel | null>(null);
  const [expandedSummaryEventId, setExpandedSummaryEventId] = useState<string | null>(null);
  const detailReturnFocus = useRef<HTMLElement | null>(null);
  const detailWasOpen = useRef(false);
  const requestSequence = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const today = indiaOperationalDate(new Date(clockNow));
  const nextDate = moveTimelineDate(selectedDate, 1);
  const bounds = operationalDayBounds(selectedDate);

  useEffect(() => {
    const updateClock = () => setClockNow(Date.now());
    window.addEventListener("focus", updateClock);
    window.addEventListener("pageshow", updateClock);
    document.addEventListener("visibilitychange", updateClock);
    return () => {
      window.removeEventListener("focus", updateClock);
      window.removeEventListener("pageshow", updateClock);
      document.removeEventListener("visibilitychange", updateClock);
    };
  }, []);

  useEffect(() => {
    if (followsToday) setSelectedDate(today);
  }, [today, followsToday]);

  useEffect(() => setExpandedSummaryEventId(null), [selectedDate]);

  const refresh = useCallback(async () => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const requestId = ++requestSequence.current;
    setLoading(true);
    setError("");
    setFinancialError("");
    const [timelineRead, financialRead, dailyRead] = await Promise.allSettled([
      context.loadTimeline(selectedDate, nextDate, controller.signal),
      context.loadFinancialEntries ? context.loadFinancialEntries(selectedDate, nextDate) : Promise.resolve([]),
      context.loadDailySummary ? context.loadDailySummary(selectedDate) : Promise.resolve(undefined),
    ]);
    if (requestId !== requestSequence.current) return;
    try {
      if (timelineRead.status === "rejected") throw timelineRead.reason;
      setModel({ ...timelineRead.value.model, locations: {} });
      if (financialRead.status === "fulfilled") setFinancialEntries(financialRead.value);
      else {
        setFinancialEntries([]);
        setFinancialError("Fuel and Tolls/Park records are temporarily unavailable.");
      }
      if (dailyRead.status === "fulfilled") setDailySummary(dailyRead.value);
      else setDailySummary(undefined);
      void timelineRead.value.locations.then(locations => {
        if (requestId === requestSequence.current) setModel(current => current ? { ...current, locations } : current);
      }).catch(() => {
        // Optional locality enrichment never blocks or invalidates core history.
      }).finally(() => {
        if (requestId === requestSequence.current && activeRequest.current === controller) activeRequest.current = null;
      });
    } catch (cause) {
      if (requestId === requestSequence.current) {
        setError(cause instanceof Error ? cause.message : "Timeline is temporarily unavailable");
      }
    } finally {
      if (requestId === requestSequence.current) {
        setLoading(false);
        if (activeRequest.current === controller) activeRequest.current = null;
      }
    }
  }, [context.loadTimeline, context.loadFinancialEntries, context.loadDailySummary, selectedDate, nextDate]);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequence.current += 1;
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [refresh]);

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("timeline-enrichment-updated", resume);
    return () => window.removeEventListener("timeline-enrichment-updated", resume);
  }, [refresh]);

  useEffect(() => {
    if (selectedEvent || selectedShift) detailWasOpen.current = true;
    else if (detailWasOpen.current) {
      detailReturnFocus.current?.focus();
      detailReturnFocus.current = null;
      detailWasOpen.current = false;
    }
  }, [selectedEvent, selectedShift]);

  const allEvents = model?.events ?? [];
  const eventById = useMemo(() => new Map(allEvents.map(event => [event.eventId, event])), [allEvents]);
  const financialById = useMemo(() => new Map(financialEntries.map(event => [event.id, event])), [financialEntries]);
  const shiftByEvent = useMemo(() => {
    const map = new Map<string, TimelineShiftProjection>();
    for (const shift of model?.projection.logicalShifts ?? []) {
      for (const id of shift.eventIds) map.set(id, shift);
    }
    return map;
  }, [model]);
  const dayEvents = useMemo(() => allEvents.filter(event => {
    const at = Date.parse(event.command.transitionAt);
    return Number.isFinite(at) && at >= bounds.start && at < bounds.end;
  }), [allEvents, bounds.start, bounds.end]);
  const dayFinancialEntries = useMemo(
    () => financialEntries.filter(entry => entry.businessDate === selectedDate),
    [financialEntries, selectedDate],
  );

  const openShift = (shiftId: string) => {
    if (!selectedEvent && !selectedShift && document.activeElement instanceof HTMLElement) detailReturnFocus.current = document.activeElement;
    const shift = model?.projection.logicalShifts.find(item => item.id === shiftId);
    if (!shift) return;
    setSelectedEvent(null);
    setSelectedShift({
      title: "Shift · " + shift.anchorDate,
      status: "Read-only summary",
      rows: METRICS.map(([id, label]) => ({
        label,
        value: metricLabel(shift.metrics[id]),
        status: shift.metrics[id].status.replaceAll("_", " "),
      })),
    });
  };

  const openEvent = (eventId: string) => {
    if (!selectedEvent && document.activeElement instanceof HTMLElement) detailReturnFocus.current = document.activeElement;
    const financial = financialById.get(eventId);
    if (financial) {
      setSelectedEvent({
        title: financial.title,
        category: financial.category === "fuel" ? "FUEL" : "TOLLS / PARKING",
        status: financial.reversal ? "Reversal recorded" : "Recorded",
        time: formatTimelineEventTime(financial.occurredAt) + " · " + formatTimelineDate(financial.businessDate),
        duration: "Not applicable",
        location: "Location not available from this record",
        evidence: "Source record " + financial.sourceId + " · revision " + financial.revision + (financial.detail ? " · " + financial.detail : ""),
        fare: (financial.reversal ? "Reversal · " : "") + money(financial.amountPaise),
      });
      return;
    }
    if (eventId.startsWith("system-rotation:")) {
      setSelectedEvent({
        title: "Operational-day boundary", category: "SYSTEM", status: "System-generated",
        time: "04:00 AM · " + formatTimelineDate(selectedDate), duration: "Not applicable",
        location: "No new driver action", evidence: "Logical shift boundary; no separate driver action was recorded",
        fare: "Not applicable",
      });
      return;
    }
    const event = eventById.get(eventId);
    if (!event) return;
    const location = locationLabel(event, model?.locations[eventId]);
    setSelectedEvent({
      title: eventTitle(event),
      category: eventKind(event).toUpperCase(),
      status: event.command.eventType === "cancel_ride" || event.command.eventType === "ride_cancel"
        ? "Cancelled attempt" : event.command.eventType === "end_ride" || event.command.eventType === "trip_end"
          ? "Completed" : event.command.eventType === "shift_end" ? "Shift ended"
            : event.command.eventType === "shift_start" ? "Shift started" : "Recorded",
      time: formatTimelineEventTime(event.command.transitionAt) + " · " + formatTimelineDate(selectedDate),
      duration: eventDescription(event, allEvents), location,
      evidence: event.gps ? "GPS evidence is attached to this event" : "GPS evidence not available",
      fare: "Not available from the current public Timeline detail contract",
    });
  };

  const onMove = (direction: -1 | 1) => {
    setFollowsToday(false);
    setSelectedDate(value => {
      const next = moveTimelineDate(value, direction);
      return next > today ? today : next;
    });
  };
  const onDateChange = (date: string) => {
    if (!date || date > today) return;
    setFollowsToday(false);
    setSelectedDate(date);
  };
  const onToday = () => { setFollowsToday(true); setSelectedDate(today); };

  const driverCards = dayEvents.map(event => {
    const shift = shiftByEvent.get(event.eventId);
    const type = event.command.eventType;
    const isShift = type === "shift_start" || type === "shift_end";
    const isTrip = isTripEvent(event);
    const secondary = isShift ? undefined : isTrip
      ? type === "start_ride" || type === "trip_start" ? "Fare · Not available"
        : type === "cancel_ride" || type === "ride_cancel" ? "Cancellation fee · Not available" : undefined
      : !shift ? "Off-shift activity" : undefined;
    const summary = type === "shift_end" ? <div className="timeline-summary-actions">
      {context.renderEndOfDaySummary && <button type="button" onClick={() =>
        setExpandedSummaryEventId(current => current === event.eventId ? null : event.eventId)}>
        {expandedSummaryEventId === event.eventId ? "Hide End-of-Day Summary" : "End-of-Day Summary"}
      </button>}
      {shift && <button type="button" onClick={() => openShift(shift.id)}>Shift details</button>}
      {expandedSummaryEventId === event.eventId && context.renderEndOfDaySummary &&
        context.renderEndOfDaySummary({ eventId: event.eventId, transitionAt: event.command.transitionAt })}
    </div> : undefined;
    return {
      filterCategory: isTrip ? "trips" as const : "all" as const,
      sortAt: Date.parse(event.command.transitionAt),
      model: {
        id: event.eventId, time: formatTimelineEventTime(event.command.transitionAt),
        title: eventTitle(event), description: eventDescription(event, allEvents), secondary,
        location: locationLabel(event, model?.locations[event.eventId]), kind: eventKind(event),
        ...(secondary ? { secondary } : {}), ...(summary ? { summary } : {}),
      },
    };
  });

  const boundaryCards = (model?.projection.logicalShifts ?? [])
    .filter(shift => shift.anchorDate === selectedDate)
    .flatMap(shift => {
      const shiftEvents = shift.eventIds.map(id => eventById.get(id))
        .filter((event): event is DriverEvent => !!event)
        .sort((a, b) => Date.parse(a.command.transitionAt) - Date.parse(b.command.transitionAt));
      const { continued } = timelineShiftDisplayStatus(shift, shiftEvents, allEvents, clockNow);
      return continued ? [{
        filterCategory: "all" as const, sortAt: bounds.start,
        model: { id: "system-rotation:" + shift.id, time: "04:00 AM",
          title: "Operational-day boundary", description: "Online session continued · system-generated",
          location: "No new driver action", kind: "system" as const },
      }] : [];
    });

  const financialCards = dayFinancialEntries.map(entry => ({
    filterCategory: entry.category,
    sortAt: Date.parse(entry.occurredAt),
    model: {
      id: entry.id,
      time: Number.isFinite(Date.parse(entry.occurredAt)) ? formatTimelineEventTime(entry.occurredAt) : "Time unavailable",
      title: entry.title, description: entry.description,
      secondary: (entry.reversal ? "Reversal · " : "Recorded amount · ") + money(entry.amountPaise) + " · Business expense record",
      location: "Location not available",
      kind: entry.category === "fuel" ? "fuel" as const : "expense" as const,
    },
  }));

  const allCards = [...driverCards, ...boundaryCards, ...financialCards];
  const filteredCards = allCards.filter(item => filter === "all" || item.filterCategory === filter)
    .sort((a, b) => a.sortAt - b.sortAt || a.model.id.localeCompare(b.model.id));
  const events = filteredCards.map(item => item.model);
  const integrityIssues = (model?.projection.integrityIssues ?? []).map(issue => issue.code);
  const earnedLabel = dailySummary?.earned.status === "available" && dailySummary.earned.amountPaise !== undefined
    ? money(dailySummary.earned.amountPaise) : loading ? "Loading…"
      : dailySummary?.earned.status === "incomplete" ? "Incomplete" : "Unavailable";
  const outflowLabel = dailySummary?.outflow.status === "available" && dailySummary.outflow.amountPaise !== undefined
    ? money(dailySummary.outflow.amountPaise) : loading ? "Loading…"
      : dailySummary?.outflow.status === "incomplete" ? "Incomplete" : "Unavailable";

  return <TimelineScreenShell
    selectedDate={selectedDate} today={today}
    selectedPeriodLabel={formatTimelineDate(selectedDate) + " · 04:00–04:00"}
    earnedLabel={earnedLabel} outflowLabel={outflowLabel} filter={filter}
    loading={loading} hasLoadedModel={!!model} error={error} financialError={financialError}
    integrityIssues={integrityIssues} events={events} selectedEvent={selectedEvent} selectedShift={selectedShift}
    onDateChange={onDateChange} onMove={onMove} onToday={onToday} onFilterChange={setFilter}
    onRefresh={() => { void refresh(); }} onOpenEvent={openEvent}
    onCloseEvent={() => setSelectedEvent(null)} onCloseShift={() => setSelectedShift(null)}
  />;
}
