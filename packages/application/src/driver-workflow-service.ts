import type { DriverStateProjection, DriverTransitionCommand } from "../../core/src/commands";
import type { GpsFix } from "../../core/src/types";
import {
  isWithinGpsRecoveryWindow,
  validateDriverCommand,
  type DriverEvent,
  type DriverIntent,
} from "../../domain/src/driver-workflow";
import { DRIVER_GPS_ATTEMPT_INTERVAL_MS, DRIVER_GPS_ATTEMPT_TIMEOUT_MS, DRIVER_GPS_MAX_ATTEMPTS, type LocationEvidenceRecordV1 } from "../../domain/src/location-evidence";

export interface DriverWorkflowRepository {
  getSnapshot(): Promise<DriverStateProjection>;
  queueIntent(intent: DriverIntent, continuationId?: string): Promise<DriverIntent>;
  getIntent(eventId: string): Promise<DriverIntent | undefined>;
  reactivateIntent(eventId: string): Promise<DriverIntent>;
  listPending(): Promise<DriverIntent[]>;
  completeIntent(eventId: string, gps?: GpsFix, now?: string): Promise<DriverStateProjection>;
  getGpsEvidence(eventId: string): Promise<LocationEvidenceRecordV1 | undefined>;
  listPendingGpsEvidence(): Promise<LocationEvidenceRecordV1[]>;
  listGpsEvidence(): Promise<LocationEvidenceRecordV1[]>;
  recordGpsEvidence(eventId: string, gps: GpsFix, now?: string): Promise<void>;
  markGpsEvidenceFailed(eventId: string, reason: string, now?: string): Promise<void>;
  reactivateGpsEvidence(eventId: string, now?: string): Promise<LocationEvidenceRecordV1>;
  claimGpsEvidenceAttempt?(eventId: string, now?: string): Promise<number | null>;
  scheduleGpsEvidence?(eventId: string): Promise<boolean>;
  markNeedsAttention(eventId: string, reason: string): Promise<void>;
  listEvents(): Promise<DriverEvent[]>;
  listUndeliveredEvents(): Promise<DriverEvent[]>;
  markEventDelivered(eventId: string): Promise<void>;
  subscribe(listener: (snapshot: DriverStateProjection) => void): () => void;
}

export interface EventLocationProvider {
  capture(transitionAt: string, timeoutMs?: number): Promise<GpsFix>;
}

/** Consumer delivery is at-least-once; the immutable event log is the replay source. */
export type DriverEventPublisher = (event: DriverEvent) => Promise<void>;

export class DriverWorkflowService {
  private readonly pendingIntegrationEventIds = new Set<string>();
  private readonly deliveredIntegrationEventIds = new Set<string>();
  private readonly statusListeners = new Set<() => void>();
  private readonly backgroundTasks = new Map<string, Promise<void>>();

  constructor(
    private readonly repository: DriverWorkflowRepository,
    private readonly location: EventLocationProvider,
    private readonly publishEvent?: DriverEventPublisher,
    private readonly publishGpsEvidence?: (eventId: string, gps: GpsFix) => Promise<void>,
  ) {}

  snapshot() { return this.repository.getSnapshot(); }
  pending() { return this.repository.listPending(); }
  pendingEvidence() { return this.repository.listPendingGpsEvidence(); }
  evidence() { return this.repository.listGpsEvidence(); }
  events() { return this.repository.listEvents(); }

  async reconcilePending(nowMs = Date.now()) {
    await this.resumePendingBackground(undefined, nowMs);
    return this.repository.listPending();
  }

  /** Resume persisted evidence after a PWA process restart; the action is never replayed. */
  async resumePendingBackground(eventId?: string, nowMs = Date.now()) {
    // Upgrade durable intents left by an older build or a crash between queue
    // and commit. Business recording is independent of the GPS deadline.
    for (const queued of await this.repository.listPending()) {
      if (eventId && queued.command.eventId !== eventId) continue;
      if (queued.command.originSurface === "native_overlay") continue;
      try {
        const intent = queued.status === "needs_attention"
          ? await this.repository.reactivateIntent(queued.command.eventId)
          : queued;
        await this.repository.completeIntent(intent.command.eventId);
      } catch {
        // A stale/conflicting intent is preserved for explicit reconciliation.
        continue;
      }
    }
    const pendingEvidence = await this.repository.listPendingGpsEvidence();
    for (const evidence of pendingEvidence) {
      if (eventId && evidence.subjectId !== eventId) continue;
      const intent = await this.repository.getIntent(evidence.subjectId);
      if (!intent || intent.status !== "recorded") continue;
      // Native overlay evidence is recovered by the Android worker; the PWA
      // must not race it for the same event-scoped evidence task.
      if (intent.command.originSurface === "native_overlay") continue;
      if (isWithinGpsRecoveryWindow(evidence.transitionAt, nowMs)) {
        this.startBackgroundCompletion(intent);
      } else {
        await this.repository.markGpsEvidenceFailed(evidence.subjectId, "gps_recovery_window_expired");
      }
    }
    this.notifyStatus();
    return this.repository.listPending();
  }

  subscribe(listener: (snapshot: DriverStateProjection) => void) {
    return this.repository.subscribe(listener);
  }

  /** Emits workflow-status changes so the UI can refresh pending intents without polling. */
  subscribeStatus(listener: () => void) {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private notifyStatus() {
    this.statusListeners.forEach(listener => listener());
  }

  /** Persist the intent, return promptly, and finish GPS acquisition/commit asynchronously. */
  async dispatchBackground(command: DriverTransitionCommand, continuationId?: string): Promise<{
    status: "pending_location" | "recorded" | "needs_attention";
    snapshot: DriverStateProjection;
  }> {
    const checked = validateDriverCommand(command);
    if (!checked.ok) throw new Error(checked.error);
    const before = await this.repository.getSnapshot();
    if (command.expectedRevision !== before.revision || command.expectedPriorState !== before.state) {
      throw new Error("stale_revision");
    }
    const now = new Date().toISOString();
    const intent: DriverIntent = { command, status: "pending_location", createdAt: now, updatedAt: now };
    const queued = await this.repository.queueIntent(intent, continuationId);
    this.notifyStatus();
    if (queued.status === "needs_attention") {
      return { status: "needs_attention", snapshot: await this.snapshot() };
    }
    if (queued.status !== "recorded") {
      try {
        await this.repository.completeIntent(command.eventId);
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : "business_transition_rejected";
        await this.repository.markNeedsAttention(command.eventId, reason);
        this.notifyStatus();
        return { status: "needs_attention", snapshot: await this.snapshot() };
      }
    }
    // Start location acquisition immediately after the business event commits.
    // Downstream event consumers must not consume the event-time GPS recovery window.
    this.startBackgroundCompletion(queued);
    await this.publishById(command.eventId);
    this.notifyStatus();
    return { status: "recorded", snapshot: await this.snapshot() };
  }

  async retryBackground(eventId: string): Promise<{
    status: "pending_location" | "recorded" | "needs_attention";
    snapshot: DriverStateProjection;
    reason?: string;
  }> {
    const existing = await this.repository.getIntent(eventId);
    if (!existing) throw new Error("intent_missing");
    if (existing.status !== "recorded") {
      const intent = existing.status === "needs_attention"
        ? await this.repository.reactivateIntent(eventId)
        : existing;
      await this.repository.completeIntent(eventId);
      const evidence = await this.repository.getGpsEvidence(eventId);
      if (evidence?.status === "pending") {
        if (isWithinGpsRecoveryWindow(evidence.transitionAt)) this.startBackgroundCompletion(intent);
        else await this.repository.markGpsEvidenceFailed(eventId, "gps_recovery_window_expired");
      }
    } else {
      const evidence = await this.repository.getGpsEvidence(eventId);
      if (evidence?.status === "failed") {
        if (!isWithinGpsRecoveryWindow(evidence.transitionAt)) {
          return { status: "recorded", snapshot: await this.snapshot(), reason: "gps_recovery_window_expired" };
        }
        await this.repository.reactivateGpsEvidence(eventId);
      }
      if (evidence?.status !== "verified") this.startBackgroundCompletion(existing);
    }
    await this.publishById(eventId);
    this.notifyStatus();
    return { status: "recorded", snapshot: await this.snapshot() };
  }

  private startBackgroundCompletion(intent: DriverIntent) {
    const eventId = intent.command.eventId;
    if (this.backgroundTasks.has(eventId)) return;
    const task = (async () => {
      let failureReason = "location_unavailable";
      try {
        const evidence = await this.repository.getGpsEvidence(eventId);
        if (!evidence || evidence.status !== "pending") return;
        if (this.repository.scheduleGpsEvidence && await this.repository.scheduleGpsEvidence(eventId)) return;
        for (let index = 0; index < DRIVER_GPS_MAX_ATTEMPTS; index += 1) {
          if (!isWithinGpsRecoveryWindow(intent.command.transitionAt)) {
            failureReason = "gps_recovery_window_expired";
            break;
          }
          const attempt = this.repository.claimGpsEvidenceAttempt
            ? await this.repository.claimGpsEvidenceAttempt(eventId)
            : index + 1;
          if (attempt === null) {
            failureReason = "gps_acquisition_attempt_limit_reached";
            break;
          }
          const attemptStartedAt = Date.now();
          try {
            const gps = await this.location.capture(intent.command.transitionAt, DRIVER_GPS_ATTEMPT_TIMEOUT_MS);
            await this.repository.recordGpsEvidence(eventId, gps);
            try {
              await this.publishGpsEvidence?.(eventId, gps);
            } catch (cause) {
              console.warn("Committed Work GPS evidence delivery failed", eventId,
                cause instanceof Error ? cause.message : String(cause));
            }
            return;
          } catch (cause) {
            failureReason = cause instanceof Error ? cause.message : "location_unavailable";
            if (failureReason === "permission_denied" || failureReason === "gps_permission_denied" || attempt >= DRIVER_GPS_MAX_ATTEMPTS) break;
          }
          const elapsed = Date.now() - attemptStartedAt;
          const transitionMs = Date.parse(intent.command.transitionAt);
          const remaining = 120_000 - Math.abs(Date.now() - transitionMs);
          if (remaining <= 0) {
            failureReason = "gps_recovery_window_expired";
            break;
          }
          const delay = Math.min(Math.max(0, DRIVER_GPS_ATTEMPT_INTERVAL_MS - elapsed), remaining);
          if (delay > 0 && index + 1 < DRIVER_GPS_MAX_ATTEMPTS) {
            await new Promise<void>(resolve => setTimeout(resolve, delay));
          }
        }
        if (!isWithinGpsRecoveryWindow(intent.command.transitionAt)) failureReason = "gps_recovery_window_expired";
        await this.repository.markGpsEvidenceFailed(eventId, failureReason);
      } catch (cause) {
        failureReason = cause instanceof Error ? cause.message : "location_unavailable";
        console.warn("Work GPS background acquisition failed", eventId, failureReason);
        try {
          await this.repository.markGpsEvidenceFailed(eventId, failureReason);
        } catch (failure) {
          console.warn("Work GPS evidence failure status could not be persisted", eventId,
            failure instanceof Error ? failure.message : String(failure));
        }
      } finally {
        this.backgroundTasks.delete(eventId);
        this.notifyStatus();
      }
    })();
    this.backgroundTasks.set(eventId, task);
  }

  /** Replay only durable, unacknowledged outbox events after startup or interruption. */
  async replayCommittedEvents(): Promise<{ delivered: number; pending: number }> {
    if (!this.publishEvent) {
      return { delivered: 0, pending: (await this.repository.listUndeliveredEvents()).length };
    }
    const events = await this.repository.listUndeliveredEvents();
    let delivered = 0;
    for (const event of events) {
      if (this.deliveredIntegrationEventIds.has(event.eventId)) continue;
      if (await this.publishCommittedEvent(event)) delivered += 1;
    }
    const pending = await this.repository.listUndeliveredEvents();
    return { delivered, pending: pending.length };
  }

  /** Retry only events whose durable outbox acknowledgement is still false. */
  async retryPendingIntegrations(): Promise<{ delivered: number; pending: number }> {
    return this.replayCommittedEvents();
  }

  private async publishCommittedEvent(event: DriverEvent): Promise<boolean> {
    if (!this.publishEvent || this.deliveredIntegrationEventIds.has(event.eventId)) return true;
    try {
      await this.publishEvent(event);
      // A crash between consumer success and this acknowledgement can replay the
      // event; consumers therefore remain idempotent by eventId. The durable
      // acknowledgement prevents routine process restarts from replaying it.
      await this.repository.markEventDelivered(event.eventId);
      this.pendingIntegrationEventIds.delete(event.eventId);
      this.deliveredIntegrationEventIds.add(event.eventId);
      return true;
    } catch (cause) {
      // Keep the durable source event pending; surface the precise consumer
      // failure to native/browser diagnostics so recovery defects are actionable.
      const reason = cause instanceof Error ? cause.message : String(cause);
      console.warn("Committed Work integration delivery failed", event.eventId, reason);
      this.pendingIntegrationEventIds.add(event.eventId);
      return false;
    }
  }

  private async publishById(eventId: string): Promise<boolean> {
    if (!this.publishEvent) return true;
    const event = (await this.repository.listEvents()).find((candidate) => candidate.eventId === eventId);
    if (!event) {
      this.pendingIntegrationEventIds.add(eventId);
      return false;
    }
    const undelivered = await this.repository.listUndeliveredEvents();
    if (!undelivered.some((candidate) => candidate.eventId === eventId)) {
      this.deliveredIntegrationEventIds.add(eventId);
      this.pendingIntegrationEventIds.delete(eventId);
      return true;
    }
    return this.publishCommittedEvent(event);
  }

  async retry(eventId: string): Promise<{
    status: "recorded" | "needs_attention";
    snapshot: DriverStateProjection;
    reason?: string;
    integrationPending?: boolean;
  }> {
    const existing = await this.repository.getIntent(eventId);
    if (!existing) throw new Error("intent_missing");
    if (existing.status !== "recorded") {
      const intent = existing.status === "needs_attention"
        ? await this.repository.reactivateIntent(eventId)
        : existing;
      await this.repository.completeIntent(eventId);
      const evidence = await this.repository.getGpsEvidence(eventId);
      if (evidence?.status === "pending") {
        if (isWithinGpsRecoveryWindow(evidence.transitionAt)) this.startBackgroundCompletion(intent);
        else await this.repository.markGpsEvidenceFailed(eventId, "gps_recovery_window_expired");
      }
    } else {
      const evidence = await this.repository.getGpsEvidence(eventId);
      if (evidence?.status === "failed") {
        if (!isWithinGpsRecoveryWindow(evidence.transitionAt)) {
          return { status: "recorded", snapshot: await this.snapshot(), reason: "gps_recovery_window_expired" };
        }
        await this.repository.reactivateGpsEvidence(eventId);
      }
      if (evidence?.status !== "verified") this.startBackgroundCompletion(existing);
    }
    const integrationPending = !(await this.publishById(eventId));
    return { status: "recorded", snapshot: await this.snapshot(), integrationPending };
  }

  async dispatch(command: DriverTransitionCommand): Promise<{
    status: "pending_location" | "recorded" | "needs_attention";
    snapshot: DriverStateProjection;
    reason?: string;
    integrationPending?: boolean;
  }> {
    const checked = validateDriverCommand(command);
    if (!checked.ok) throw new Error(checked.error);
    const before = await this.repository.getSnapshot();
    if (command.expectedRevision !== before.revision || command.expectedPriorState !== before.state) {
      throw new Error("stale_revision");
    }
    const now = new Date().toISOString();
    const intent: DriverIntent = { command, status: "pending_location", createdAt: now, updatedAt: now };
    const queued = await this.repository.queueIntent(intent);
    if (queued.status === "needs_attention") {
      return { status: "needs_attention", snapshot: await this.snapshot(), reason: queued.reason };
    }
    if (queued.status !== "recorded") {
      try {
        await this.repository.completeIntent(command.eventId);
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : "business_transition_rejected";
        await this.repository.markNeedsAttention(command.eventId, reason);
        this.notifyStatus();
        return { status: "needs_attention", snapshot: await this.snapshot(), reason };
      }
    }
    this.startBackgroundCompletion(queued);
    const integrationPending = !(await this.publishById(command.eventId));
    return { status: "recorded", snapshot: await this.snapshot(), integrationPending };
  }
}
export function createDriverCommand(
  snapshot: DriverStateProjection,
  eventType: DriverTransitionCommand["eventType"],
  originSurface: DriverTransitionCommand["originSurface"],
  id: string,
  now = new Date().toISOString(),
): DriverTransitionCommand {
  return {
    schemaVersion: 1,
    commandId: id,
    eventId: id,
    eventType,
    originSurface,
    transitionAt: now,
    expectedPriorState: snapshot.state,
    expectedRevision: snapshot.revision,
    idempotencyKey: id,
  };
}
/** Versioned command constructor for the distinct pickup/ride lifecycle. */
export function createDriverCommandV2(
 snapshot:DriverStateProjection,eventType:DriverTransitionCommand["eventType"],
 originSurface:DriverTransitionCommand["originSurface"],id:string,now=new Date().toISOString(),
 odometer?:DriverTransitionCommand["odometer"],rotation?:DriverTransitionCommand["rotation"],
):DriverTransitionCommand {
 if(!["shift_start","shift_end","shift_rotate","trip_create","start_ride","end_ride","cancel_ride"].includes(eventType))throw new Error("invalid_lifecycle_v2_event");
 return {schemaVersion:1,workflowVersion:2,commandId:id,eventId:id,eventType,originSurface,transitionAt:now,
  expectedPriorState:snapshot.state,expectedRevision:snapshot.revision,idempotencyKey:id,...(odometer?{odometer}:{}),...(rotation?{rotation}:{})};
}