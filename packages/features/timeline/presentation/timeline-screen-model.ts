import type { ReactNode } from "react";
import type { TimelineReadModel } from "../application/timeline-projection-service";
import type { TimelineLocationMap } from "../application/timeline-reverse-geocoding";

export type TimelineFilter = "all" | "trips" | "fuel" | "tolls_parking";
export type TimelineDailyFinancialSummary = Readonly<{
  earned: Readonly<{ status: "available" | "incomplete" | "unavailable"; amountPaise?: number }>;
  outflow: Readonly<{ status: "available" | "incomplete" | "unavailable"; amountPaise?: number }>;
}>;
export type TimelineShiftEndRef = Readonly<{ eventId: string; transitionAt: string }>;

/** Read-only expense event projected from an existing Business Expenses source record. */
export type TimelineFinancialEvent = Readonly<{
  id: string;
  sourceId: string;
  revision: number;
  category: "fuel" | "tolls_parking";
  businessDate: string;
  occurredAt: string;
  title: string;
  description: string;
  amountPaise: number;
  reversal?: boolean;
  detail?: string;
}>;

/** Stable presentation action contract for the replaceable Timeline screen. */
export type TimelineScreenContext = Readonly<{
  /** fromDate is inclusive and toDate is exclusive; both use 04:00 Asia/Kolkata boundaries. */
  loadTimeline: (fromDate: string, toDate: string, signal?: AbortSignal) => Promise<Readonly<{
    model: TimelineReadModel;
    locations: Promise<TimelineLocationMap>;
  }>>;
  /** Existing read-only Business Expenses records; no Timeline-owned storage or calculations. */
  loadFinancialEntries?: (fromDate: string, toDate: string) => Promise<readonly TimelineFinancialEvent[]>;
  /** Presentation DTO mapped from the existing Performance read service. */
  loadDailySummary?: (date: string) => Promise<TimelineDailyFinancialSummary>;
  /** Application composition owns the Work feature component and supplies it as a lightweight disclosure. */
  renderEndOfDaySummary?: (shiftEnd: TimelineShiftEndRef) => ReactNode;
}>;
