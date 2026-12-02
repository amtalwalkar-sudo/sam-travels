/**
 * Durable hand-off from a submitted trip-financial obligation to the next
 * real Work trip. The continuation is separate from the immutable Work log:
 * it may be retried, but it never fabricates or rewrites a Work event.
 */
export type TripFinancialContinuationV1 = Readonly<{
  schemaVersion: 1;
  kind: "trip_financial_continuation";
  continuationId: string;
  tripId: string;
  sourceKind: "cancellation_fee" | "completed_ride_financials";
  sourceObligationId: string;
  sourceEventId: string;
  status: "pending" | "attempting" | "completed";
  createdAt: string;
  updatedAt: string;
  attemptEventId?: string;
  attemptTransitionAt?: string;
  completedEventId?: string;
  completedAt?: string;
  reason?: string;
}>;

export const TRIP_FINANCIAL_CONTINUATION_PREFIX = "work:trip-financial-continuation:";

export function tripFinancialContinuationId(tripId: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(tripId)) throw new Error("trip_id_invalid");
  return TRIP_FINANCIAL_CONTINUATION_PREFIX + tripId;
}

function validInstant(value: unknown): value is string {
  // Android Instant.toString() may preserve nanosecond precision, while
  // JavaScript Date.toISOString() serializes only milliseconds. Both are
  // valid UTC instants and must survive Room ↔ Dexie backup interchange.
  return typeof value === "string" &&
    /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

export function assertTripFinancialContinuationV1(value: unknown): asserts value is TripFinancialContinuationV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("trip_financial_continuation_invalid");
  const row = value as Record<string, unknown>;
  const allowed = [
    "attemptEventId", "attemptTransitionAt", "completedAt", "completedEventId", "continuationId",
    "createdAt", "kind", "reason", "schemaVersion", "sourceEventId", "sourceKind",
    "sourceObligationId", "status", "tripId", "updatedAt",
  ];
  if (Object.keys(row).some(key => !allowed.includes(key)) ||
      row.schemaVersion !== 1 || row.kind !== "trip_financial_continuation" ||
      typeof row.tripId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(row.tripId) ||
      row.continuationId !== tripFinancialContinuationId(row.tripId) ||
      row.sourceObligationId !== "work:trip-financial-obligation:" + row.tripId ||
      typeof row.sourceEventId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(row.sourceEventId) ||
      !["cancellation_fee", "completed_ride_financials"].includes(row.sourceKind as string) ||
      !["pending", "attempting", "completed"].includes(row.status as string) ||
      !validInstant(row.createdAt) || !validInstant(row.updatedAt) ||
      Date.parse(row.updatedAt as string) < Date.parse(row.createdAt as string) ||
      (row.attemptEventId !== undefined && (typeof row.attemptEventId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(row.attemptEventId))) ||
      (row.attemptTransitionAt !== undefined && !validInstant(row.attemptTransitionAt)) ||
      (row.completedEventId !== undefined && (typeof row.completedEventId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(row.completedEventId))) ||
      (row.completedAt !== undefined && !validInstant(row.completedAt)) ||
      (row.reason !== undefined && (typeof row.reason !== "string" || !row.reason.trim()))) {
    throw new Error("trip_financial_continuation_invalid");
  }
  if (row.status === "pending" && (row.attemptEventId !== undefined || row.attemptTransitionAt !== undefined ||
      row.completedEventId !== undefined || row.completedAt !== undefined)) {
    throw new Error("trip_financial_continuation_pending_invalid");
  }
  if (row.status === "attempting" && (!row.attemptEventId || !row.attemptTransitionAt)) {
    throw new Error("trip_financial_continuation_attempt_invalid");
  }
  if (row.status === "completed" && (!row.attemptEventId || !row.attemptTransitionAt ||
      !row.completedEventId || row.completedEventId !== row.attemptEventId || !row.completedAt)) {
    throw new Error("trip_financial_continuation_completion_invalid");
  }
}

export function createTripFinancialContinuationV1(input: Readonly<{
  tripId: string;
  sourceKind: TripFinancialContinuationV1["sourceKind"];
  sourceEventId: string;
  now: string;
}>): TripFinancialContinuationV1 {
  if (!validInstant(input.now) || !/^[A-Za-z0-9_-]{1,128}$/.test(input.sourceEventId)) {
    throw new Error("trip_financial_continuation_source_invalid");
  }
  const tripId = input.tripId;
  const result: TripFinancialContinuationV1 = {
    schemaVersion: 1,
    kind: "trip_financial_continuation",
    continuationId: tripFinancialContinuationId(tripId),
    tripId,
    sourceKind: input.sourceKind,
    sourceObligationId: "work:trip-financial-obligation:" + tripId,
    sourceEventId: input.sourceEventId,
    status: "pending",
    createdAt: input.now,
    updatedAt: input.now,
  };
  assertTripFinancialContinuationV1(result);
  return result;
}
