import type { AtomicRecordRepository } from "../../../core/src/repositories";
import type { RuntimeRegistry } from "../../../core/src/runtime-registry";
import type { FeatureRecordSource } from "../../../application/src/feature-record-service";
import type { MaintenanceService } from "../../../application/src/maintenance-service";
import type { DriverEvent } from "../../../domain/src/driver-workflow";
import {
  DriverWorkflowService,
  type DriverWorkflowRepository,
  type EventLocationProvider,
} from "../../../application/src/driver-workflow-service";
import { accrueMaintenanceForCompletedWorkDay, consumeDriverEventOnce, dispatchCommittedFeatureEvent } from "../../../application/src";
import { LOGBOOK_WORK_EVENT_INTEGRATION, rebuildTripHistoryProjection } from "../../logbook";
import type { TimelineEnrichmentQueue } from "../../timeline";

/** Dependencies for Work's durable cross-feature event and recovery orchestration. */
export type WorkApplicationCoordinatorDependenciesV1 = Readonly<{
  runtime: RuntimeRegistry;
  records: Pick<AtomicRecordRepository, "get" | "compareAndSet" | "list">;
  maintenance: Pick<MaintenanceService, "accrueDailyBusinessKilometres">;
  source: FeatureRecordSource;
  timelineEnrichment?: Pick<TimelineEnrichmentQueue, "enqueue">;
}>;

/**
 * Work application boundary: owns committed-event delivery, Maintenance
 * accrual, Log Book projection refresh, and startup outbox recovery.
 */
export class WorkApplicationCoordinatorV1 {
  constructor(private readonly dependencies: WorkApplicationCoordinatorDependenciesV1) {}

  createWorkflow(repository: DriverWorkflowRepository, location: EventLocationProvider): DriverWorkflowService {
    return new DriverWorkflowService(
      repository,
      location,
      (event: DriverEvent) => this.publishCommittedEvent(event, repository),
      async (eventId, gps) => {
        if (!this.dependencies.timelineEnrichment) return;
        const event = (await repository.listEvents()).find(candidate => candidate.eventId === eventId);
        if (!event) throw new Error("gps_evidence_source_event_missing");
        await this.dependencies.timelineEnrichment.enqueue([{ ...event, gps }]);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
        }
      },
    );
  }

  /** Repair the crash window between sidecar verification and derived queue delivery. */
  private async enqueueVerifiedTimelineEvidence(service: DriverWorkflowService): Promise<void> {
    if (!this.dependencies.timelineEnrichment) return;
    const [events, evidence] = await Promise.all([service.events(), service.evidence()]);
    const evidenceByEventId = new Map(
      evidence.filter(item => item.subjectType === "driver_event" && item.status === "verified" && item.gps)
        .map(item => [item.subjectId, item.gps!] as const),
    );
    const enriched = events.flatMap(event => {
      const gps = evidenceByEventId.get(event.eventId);
      return gps ? [{ ...event, gps }] : [];
    });
    if (enriched.length === 0) return;
    await this.dependencies.timelineEnrichment.enqueue(enriched);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
    }
  }

  async initialize(service: DriverWorkflowService): Promise<Readonly<{
    snapshot: Awaited<ReturnType<DriverWorkflowService["snapshot"]>>;
    pending: Awaited<ReturnType<DriverWorkflowService["resumePendingBackground"]>>;
  }>> {
    rebuildTripHistoryProjection(await service.events());
    await service.replayCommittedEvents();
    await service.reconcilePending();
    const pending = await service.resumePendingBackground();
    await this.enqueueVerifiedTimelineEvidence(service);
    return Object.freeze({ snapshot: await service.snapshot(), pending });
  }

  async resume(service: DriverWorkflowService): Promise<Readonly<{
    snapshot: Awaited<ReturnType<DriverWorkflowService["snapshot"]>>;
    pending: Awaited<ReturnType<DriverWorkflowService["reconcilePending"]>>;
  }>> {
    await service.replayCommittedEvents();
    const snapshot = await service.snapshot();
    const pending = await service.reconcilePending();
    await this.enqueueVerifiedTimelineEvidence(service);
    return Object.freeze({ snapshot, pending });
  }

  private async publishCommittedEvent(event: DriverEvent, repository: DriverWorkflowRepository): Promise<void> {
    // GPS evidence is authoritative on the committed Work event. Persist its
    // separate Timeline enrichment row before acknowledging the Work outbox;
    // retries are idempotent by eventId if a later consumer fails.
    if (this.dependencies.timelineEnrichment) {
      await this.dependencies.timelineEnrichment.enqueue([event]);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
      }
    }
    await consumeDriverEventOnce({
      records: this.dependencies.records,
      integrationId: LOGBOOK_WORK_EVENT_INTEGRATION.id,
      consumerFeatureId: LOGBOOK_WORK_EVENT_INTEGRATION.consumerFeatureId,
      event,
      consume: async () => {
        await accrueMaintenanceForCompletedWorkDay({
          event,
          records: this.dependencies.records,
          maintenance: this.dependencies.maintenance,
          source: this.dependencies.source,
        });
        await dispatchCommittedFeatureEvent(
          this.dependencies.runtime,
          LOGBOOK_WORK_EVENT_INTEGRATION,
          event,
          async () => {
            rebuildTripHistoryProjection(await repository.listEvents());
          },
        );
      },
    });
  }
}
