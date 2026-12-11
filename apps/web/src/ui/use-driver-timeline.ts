import { useCallback, useMemo } from "react";
import { NetworkGateway, type AtomicRecordRepository, type RecordRepository } from "../../../../packages/core/src";
import { DriverWorkflowService } from "../../../../packages/features/work";
import { TimelineProjectionService, TimelineEnrichmentQueue, GeoapifyProxyReverseGeocoder } from "../../../../packages/features/timeline";
import { isNativeTimelineEnrichmentPlatform, scheduleNativeTimelineEnrichment } from "../timeline-enrichment-native";

type DriverTimelineEvents = Awaited<ReturnType<DriverWorkflowService["events"]>>;

export function useDriverTimeline(
  repository: RecordRepository & AtomicRecordRepository,
  workflow: DriverWorkflowService | null,
) {
  const gateway = useMemo(() => new NetworkGateway(), []);
  const enrichmentQueue = useMemo(
    () => new TimelineEnrichmentQueue(repository, gateway, new GeoapifyProxyReverseGeocoder()),
    [repository, gateway],
  );

  const enqueueEvents = useCallback(async (events: DriverTimelineEvents): Promise<number> => {
    const enqueued = await enrichmentQueue.enqueue(events);
    if (enqueued > 0) {
      window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
      window.dispatchEvent(new Event("timeline-enrichment-updated"));
    }
    return enqueued;
  }, [enrichmentQueue]);

  const loadTimeline = useCallback(async (fromDate: string, toDate: string, _signal?: AbortSignal) => {
    if (!workflow) throw new Error("Work history is still loading");
    const readModel = await new TimelineProjectionService({ listEvents: () => workflow.events() })
      .read(new Date().toISOString());
    const visibleEventIds = new Set(readModel.projection.calendarDays
      .filter(day => day.date >= fromDate && day.date <= toDate)
      .flatMap(day => day.eventIds));
    const visibleEvents = readModel.events.filter(event => visibleEventIds.has(event.eventId));
    const locations = (async () => {
      const enqueued = await enrichmentQueue.enqueue(visibleEvents);
      if (isNativeTimelineEnrichmentPlatform() && enqueued > 0) {
        await scheduleNativeTimelineEnrichment(true).catch(() => undefined);
      } else if (enqueued > 0) {
        window.dispatchEvent(new Event("timeline-enrichment-queue-updated"));
      }
      return enrichmentQueue.locations(visibleEvents.map(event => event.eventId));
    })();
    return { model: readModel, locations };
  }, [workflow, enrichmentQueue]);

  return { enqueueEvents, loadTimeline };
}
