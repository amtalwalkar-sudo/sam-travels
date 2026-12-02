import type { AtomicRecordRepository } from "../../core/src/repositories";
import type { RecordEnvelope } from "../../core/src/types";
import {
  assertTripFinancialContinuationV1,
  TRIP_FINANCIAL_CONTINUATION_PREFIX,
  tripFinancialContinuationId,
  type TripFinancialContinuationV1,
} from "../../domain/src/trip-financial-continuation";
import { isWithinGpsRecoveryWindow } from "../../domain/src/driver-workflow";
import { createDriverCommandV2, type DriverWorkflowService } from "./driver-workflow-service";

/**
 * Reconciles submitted financial obligations with the next genuine Work trip.
 * The durable continuation is written before dispatch; the Work repository
 * acknowledges it in the same transaction that commits trip_create.
 */
export class TripFinancialContinuationRecoveryV1 {
  private running?: Promise<void>;
  private unsubscribeStatus?: () => void;
  private unsubscribeSnapshot?: () => void;
  private rerunRequested = false;

  constructor(
    private readonly records: AtomicRecordRepository,
    private readonly workflow: DriverWorkflowService,
    private readonly originSurface: "pwa" | "native_overlay" = "pwa",
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly createId: () => string = () => crypto.randomUUID(),
  ) {}

  start(): () => void {
    if (!this.unsubscribeStatus) {
      this.unsubscribeStatus = this.workflow.subscribeStatus(() => { void this.recover(false); });
      this.unsubscribeSnapshot = this.workflow.subscribe(() => { void this.recover(); });
    }
    void this.recover();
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
    const [events, pending] = await Promise.all([this.workflow.events(), this.workflow.pending()]);
    const attemptId = continuation.attemptEventId;
    if (attemptId) {
      const committed = events.find(event => event.eventId === attemptId);
      if (committed) {
        if (committed.command.eventType !== "trip_create" || committed.command.workflowVersion !== 2) {
          throw new Error("trip_financial_continuation_event_conflict");
        }
        await this.acknowledge(row, attemptId);
        return;
      }
      const intent = pending.find(item => item.command.eventId === attemptId);
      if (intent) {
        if (intent.status === "needs_attention" && intent.reason !== "gps_recovery_window_expired") {
          // Permission/provider failures remain durable and user-retryable. Do
          // not spin on a permanently unavailable location source.
          return;
        }
        if (isWithinGpsRecoveryWindow(intent.command.transitionAt)) {
          await this.workflow.resumePendingBackground();
          return;
        }
        await this.workflow.retryBackground(attemptId);
        row = await this.resetAttempt(row, "gps_recovery_window_expired");
      } else {
        // A crash may occur after the continuation write but before Work queues
        // the intent. It is safe to start a fresh, newly timestamped attempt.
        row = await this.resetAttempt(row, "previous_attempt_not_queued");
      }
    }

    const snapshot = await this.workflow.snapshot();
    if (snapshot.state !== "shift_active" || !snapshot.shiftId || !snapshot.shiftContext) return;
    const at = this.now();
    const eventId = this.createId();
    const command = createDriverCommandV2(snapshot, "trip_create", this.originSurface, eventId, at);
    const attempting: TripFinancialContinuationV1 = {
      ...row.data,
      status: "attempting",
      attemptEventId: eventId,
      attemptTransitionAt: at,
      updatedAt: at,
      reason: undefined,
    };
    assertTripFinancialContinuationV1(attempting);
    const next: RecordEnvelope<TripFinancialContinuationV1> = {
      ...row, revision: row.revision + 1, updatedAt: at, data: attempting,
    };
    if (!await this.records.compareAndSet(row.id, row.revision, next)) return;
    // dispatchBackground persists the Work intent before requesting a fresh GPS
    // fix. It returns pending until the immutable trip_create event is committed.
    await this.workflow.dispatchBackground(command);
  }

  private async resetAttempt(
    row: RecordEnvelope<TripFinancialContinuationV1>,
    reason: string,
  ): Promise<RecordEnvelope<TripFinancialContinuationV1>> {
    const at = this.now();
    const data: TripFinancialContinuationV1 = {
      schemaVersion: 1,
      kind: "trip_financial_continuation",
      continuationId: tripFinancialContinuationId(row.data.tripId),
      tripId: row.data.tripId,
      sourceKind: row.data.sourceKind,
      sourceObligationId: row.data.sourceObligationId,
      sourceEventId: row.data.sourceEventId,
      status: "pending",
      createdAt: row.data.createdAt,
      updatedAt: at,
      reason,
    };
    assertTripFinancialContinuationV1(data);
    const next = { ...row, revision: row.revision + 1, updatedAt: at, data };
    if (!await this.records.compareAndSet(row.id, row.revision, next)) {
      const latest = await this.records.get<TripFinancialContinuationV1>(row.id);
      if (!latest) throw new Error("trip_financial_continuation_missing");
      assertTripFinancialContinuationV1(latest.data);
      return latest;
    }
    return next;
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
