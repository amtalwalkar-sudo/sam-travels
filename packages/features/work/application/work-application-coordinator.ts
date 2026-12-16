import type { AtomicRecordRepository } from "../../../core/src/repositories";
import type { RuntimeRegistry } from "../../../core/src/runtime-registry";
import type { FeatureRecordSource } from "../../../application/src/feature-record-service";
import type { MaintenanceService } from "../../../application/src/maintenance-service";
import type { DriverEvent } from "../domain/driver-workflow";
import {
  DriverWorkflowService,
  type DriverWorkflowRepository,
  type EventLocationProvider,
} from "./driver-workflow-service";
import { accrueMaintenanceForCompletedWorkDay } from "./maintenance-daily-accrual-integration";
import { consumeDriverEventOnce } from "./work-event-consumer-receipt";
import { dispatchCommittedFeatureEvent } from "../../../application/src";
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
    return new DriverWorkflowService(repository, location, (event: DriverEvent) =>
      this.publishCommittedEvent(event, repository));
  }

  async initialize(service: DriverWorkflowService): Promise<Readonly<{
    snapshot: Awaited<ReturnType<DriverWorkflowService["snapshot"]>>;
    pending: Awaited<ReturnType<DriverWorkflowService["resumePendingBackground"]>>;
  }>> {
    rebuildTripHistoryProjection(await service.events());
    await service.replayCommittedEvents();
    await service.reconcilePending();
    const pending = await service.resumePendingBackground();
    return Object.freeze({ snapshot: await service.snapshot(), pending });
  }

  async resume(service: DriverWorkflowService): Promise<Readonly<{
    snapshot: Awaited<ReturnType<DriverWorkflowService["snapshot"]>>;
    pending: Awaited<ReturnType<DriverWorkflowService["reconcilePending"]>>;
  }>> {
    await service.replayCommittedEvents();
    const snapshot = await service.snapshot();
    const pending = await service.reconcilePending();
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
