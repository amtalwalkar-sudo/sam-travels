import type { ReactNode } from "react";
import type { TimelineReadModel } from "../application/timeline-projection-service";
import type { TimelineLocationMap } from "../application/timeline-reverse-geocoding";

/** Stable presentation action contract for the replaceable Timeline screen. */
export type TimelineScreenContext = Readonly<{
  endOfDaySummary?: ReactNode;
  loadTimeline: (
    fromDate: string,
    toDate: string,
    signal?: AbortSignal,
  ) => Promise<Readonly<{
    model: TimelineReadModel;
    locations: Promise<TimelineLocationMap>;
  }>>;
}>;
