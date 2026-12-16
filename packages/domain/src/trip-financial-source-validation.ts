import type { RecordEnvelope } from "../../core/src/types";
import type { OperationalEventV1 as DriverEvent } from "../../core/src/operational-event";
import { buildTripHistory } from "./trip-history";

export type TripFinancialSourceLinkStatusV1 =
  | "source_reconciled"
  | "legacy_unresolved"
  | "source_mismatch";

type TripFinancialSourceDataV1 = Readonly<{
  schemaVersion?: number;
  tripId?: string;
  kind?: string;
  endRideEventId?: string;
  cancellationEventId?: string;
  tripContext?: unknown;
}>;

const contextFields = [
  "schemaVersion", "shiftId", "driverId", "assignmentId", "vehicleId", "operationalDate",
] as const;

function sameTripContext(left: unknown, right: unknown): boolean {
  if (!left || typeof left !== "object" || Array.isArray(left) ||
      !right || typeof right !== "object" || Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  return contextFields.every(field => a[field] === b[field]);
}

/** Reconcile a v2 financial obligation to its immutable trip and terminal event. */
export function classifyTripFinancialSourceLinkV1(
  record: Pick<RecordEnvelope<unknown>, "id" | "data">,
  events: readonly DriverEvent[],
): TripFinancialSourceLinkStatusV1 {
  const data = record.data as TripFinancialSourceDataV1;
  if (data.schemaVersion !== 1 ||
      (data.kind !== "completed_ride_financials" && data.kind !== "cancellation_fee") ||
      typeof data.tripId !== "string" || record.id !== "work:trip-financial-obligation:" + data.tripId) return "source_mismatch";
  // Legacy obligations without a creation-time attribution snapshot remain visible,
  // but are not upgraded by borrowing the currently selected driver or vehicle.
  if (data.tripContext === undefined || data.tripContext === null) return "legacy_unresolved";

  const trip = buildTripHistory(events).find(item => item.id === data.tripId);
  if (!trip || !sameTripContext(data.tripContext, trip.tripContext)) return "source_mismatch";
  const expectedStatus = data.kind === "completed_ride_financials" ? "completed" : "cancelled";
  const terminalEventId = data.kind === "completed_ride_financials"
    ? data.endRideEventId
    : data.cancellationEventId;
  return trip.status === expectedStatus && typeof terminalEventId === "string" &&
    trip.endEventId === terminalEventId
    ? "source_reconciled"
    : "source_mismatch";
}

/** Backup restore must reject v2 financial facts whose trip or terminal source no longer reconciles. */
export function validateTripFinancialSourceLinks(
  records: readonly RecordEnvelope<unknown>[],
  events: readonly DriverEvent[],
): void {
  for (const record of records) {
    if (!record.id.startsWith("work:trip-financial-obligation:")) continue;
    const data = record.data as TripFinancialSourceDataV1;
    if (data?.schemaVersion !== 1 ||
        (data.kind !== "completed_ride_financials" && data.kind !== "cancellation_fee")) continue;
    if (classifyTripFinancialSourceLinkV1(record, events) === "source_mismatch") {
      throw new Error("backup_trip_financial_source_mismatch:" + record.id);
    }
  }
}
