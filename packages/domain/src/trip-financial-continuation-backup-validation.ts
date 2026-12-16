import type { RecordEnvelope } from "../../core/src/types";
type DriverEvent = Readonly<{ eventId: string; command: Readonly<{ eventType: string; workflowVersion?: number }> }>;
import {
  assertTripFinancialContinuationV1,
  TRIP_FINANCIAL_CONTINUATION_PREFIX,
  type TripFinancialContinuationV1,
} from "./trip-financial-continuation";

/** Cross-platform restore validation for the durable financial-to-Work hand-off. */
export function validateTripFinancialContinuationsBackup(
  records: readonly RecordEnvelope<unknown>[],
  events: readonly DriverEvent[],
): void {
  const byId = new Map(records.map(record => [record.id, record]));
  const eventsById = new Map(events.map(event => [event.eventId, event]));
  for (const envelope of records) {
    if (!envelope.id.startsWith(TRIP_FINANCIAL_CONTINUATION_PREFIX) || envelope.deletedAt) continue;
    const continuation = envelope.data as TripFinancialContinuationV1;
    assertTripFinancialContinuationV1(continuation);
    if (envelope.id !== continuation.continuationId) throw new Error("backup_trip_financial_continuation_identity_mismatch:" + envelope.id);
    const sourceEnvelope = byId.get(continuation.sourceObligationId);
    if (!sourceEnvelope || sourceEnvelope.deletedAt) throw new Error("backup_trip_financial_continuation_source_missing:" + envelope.id);
    const source = sourceEnvelope.data as Record<string, unknown>;
    const expectedKind = continuation.sourceKind;
    const expectedEventId = expectedKind === "cancellation_fee" ? source.cancellationEventId : source.endRideEventId;
    if (source.status !== "submitted" || source.tripId !== continuation.tripId ||
        source.kind !== expectedKind || expectedEventId !== continuation.sourceEventId) {
      throw new Error("backup_trip_financial_continuation_source_mismatch:" + envelope.id);
    }
    if (continuation.status === "attempting") {
      if (!continuation.attemptEventId || !continuation.attemptTransitionAt) {
        throw new Error("backup_trip_financial_continuation_attempt_invalid:" + envelope.id);
      }
      const attempt = eventsById.get(continuation.attemptEventId);
      if (attempt && attempt.command.eventType !== "trip_create") {
        throw new Error("backup_trip_financial_continuation_event_conflict:" + envelope.id);
      }
    }
    if (continuation.status === "completed") {
      const event = eventsById.get(continuation.completedEventId!);
      if (!event || event.command.eventType !== "trip_create" || event.command.workflowVersion !== 2 ||
          continuation.attemptEventId !== continuation.completedEventId) {
        throw new Error("backup_trip_financial_continuation_completion_invalid:" + envelope.id);
      }
    }
  }
}
