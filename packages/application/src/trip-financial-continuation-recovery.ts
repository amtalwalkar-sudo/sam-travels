import type { AtomicRecordRepository } from "../../core/src/repositories";
import type { RecordEnvelope } from "../../core/src/types";
import {
  assertTripFinancialContinuationV1,
  TRIP_FINANCIAL_CONTINUATION_PREFIX,
  type TripFinancialContinuationV1,
} from "../../domain/src/trip-financial-continuation";
import type { OperationalEventV1 } from "../../core/src/operational-event";

type DriverWorkflowRecoveryPort = {
  subscribeStatus(listener: () => void): () => void;
  subscribe(listener: (snapshot: any) => void): () => void;
  events(): Promise<OperationalEventV1[]>;
};

export const TRIP_FINANCIAL_CONTINUATION_CREATED_EVENT = "sam-travels:trip-financial-continuation-created";

/**
 * Reconciles financial continuation records without initiating driver actions.
 * Only acknowledges a trip_create event that was already committed by a legacy
 * app version; a new trip always requires the driver's explicit swipe.
 */
export class TripFinancialContinuationRecoveryV1 {
  private running?: Promise<void>;
  private unsubscribeStatus?: () => void;
  private unsubscribeSnapshot?: () => void;
  private rerunRequested = false;

  constructor(
    private readonly records: AtomicRecordRepository,
    private readonly workflow: DriverWorkflowRecoveryPort,
    _originSurface: "pwa" | "native_overlay" = "pwa",
    private readonly now: () => string = () => new Date().toISOString(),
    _createId: () => string = () => crypto.randomUUID(),
  ) {}

  start(): () => void {
    if (!this.unsubscribeStatus) {
      this.unsubscribeStatus = this.workflow.subscribeStatus(() => { void this.recover(false).catch(() => undefined); });
      this.unsubscribeSnapshot = this.workflow.subscribe(() => { void this.recover().catch(() => undefined); });
    }
    void this.recover().catch(() => undefined);
    return () => {
      this.unsubscribeStatus?.();
      this.unsubscribeSnapshot?.();
      this.unsubscribeStatus = undefined;
      this.unsubscribeSnapshot = undefined;
    };
  }

  recover(rerunIfBusy = true): Promise<void> {
    if (this.running) {
      if (rerunIfBusy) this.rerunRequested = true;
      return this.running;
    }
    const operation = this.recoverPending();
    this.running = operation;
    void operation.finally(() => {
      if (this.running === operation) this.running = undefined;
      if (this.rerunRequested) {
        this.rerunRequested = false;
        void this.recover();
      }
    }).catch(() => undefined);
    return operation;
  }

  private async recoverPending(): Promise<void> {
    const rows = await this.records.list<TripFinancialContinuationV1>();
    const continuations = rows.filter(row => row.id.startsWith(TRIP_FINANCIAL_CONTINUATION_PREFIX) && !row.deletedAt);
    for (const row of continuations) {
      assertTripFinancialContinuationV1(row.data);
      if (row.data.status === "completed") {
        const event = (await this.workflow.events()).find(item => item.eventId === row.data.completedEventId);
        if (!event || event.command.eventType !== "trip_create" || event.command.workflowVersion !== 2) {
          throw new Error("trip_financial_continuation_completion_invalid");
        }
        continue;
      }
      await this.reconcileOne(row);
    }
  }

  private async reconcileOne(row: RecordEnvelope<TripFinancialContinuationV1>): Promise<void> {
    const continuation = row.data;
    const source = await this.records.get<Record<string, unknown>>(continuation.sourceObligationId);
    if (!source || source.deletedAt || source.data.status !== "submitted" ||
        source.data.tripId !== continuation.tripId || source.data.kind !== continuation.sourceKind) {
      throw new Error("trip_financial_continuation_source_invalid");
    }
    const sourceEventId = continuation.sourceKind === "cancellation_fee"
      ? source.data.cancellationEventId : source.data.endRideEventId;
    if (sourceEventId !== continuation.sourceEventId) throw new Error("trip_financial_continuation_source_invalid");

    const events = await this.workflow.events();
    if (continuation.status === "completed") {
      const event = events.find(item => item.eventId === continuation.completedEventId);
      if (!event || event.command.eventType !== "trip_create" || event.command.workflowVersion !== 2) {
        throw new Error("trip_financial_continuation_completion_invalid");
      }
      return;
    }

    // Compatibility only: acknowledge a trip already committed by an older app
    // version. Never queue or resume an uncommitted attempt; the next trip is
    // created only by the driver's explicit "Going to pickup" swipe.
    if (continuation.status === "attempting" && continuation.attemptEventId) {
      const committed = events.find(event => event.eventId === continuation.attemptEventId);
      if (!committed) return;
      if (committed.command.eventType !== "trip_create" || committed.command.workflowVersion !== 2) {
        throw new Error("trip_financial_continuation_event_conflict");
      }
      await this.acknowledge(row, continuation.attemptEventId);
    }
  }

  private async acknowledge(row: RecordEnvelope<TripFinancialContinuationV1>, eventId: string): Promise<void> {
    if (row.data.status === "completed") return;
    const at = this.now();
    const data: TripFinancialContinuationV1 = {
      ...row.data,
      status: "completed",
      completedEventId: eventId,
      completedAt: at,
      updatedAt: at,
      reason: undefined,
    };
    assertTripFinancialContinuationV1(data);
    const next = { ...row, revision: row.revision + 1, updatedAt: at, data };
    if (!await this.records.compareAndSet(row.id, row.revision, next)) {
      const latest = await this.records.get<TripFinancialContinuationV1>(row.id);
      if (latest?.data.status === "completed" && latest.data.completedEventId === eventId) return;
      throw new Error("trip_financial_continuation_ack_conflict");
    }
  }
}
