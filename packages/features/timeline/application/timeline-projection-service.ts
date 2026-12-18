import {
  buildTimelineProjection,
  type TimelineFinancialRecord,
  type TimelineOdometerReading,
  type TimelinePickupInterval,
  type TimelineProjection,
  type TimelineSourceSnapshot,
} from "../../../domain/src/timeline";
import type { DriverEvent } from "../../../domain/src/driver-workflow";
import type { LocationEvidenceRecordV1 } from "../../../domain/src/location-evidence";

export type TimelineReadModel = Readonly<{
  events: DriverEvent[];
  projection: TimelineProjection;
}>;

/** Public application read port; platform adapters must return the owning event log. */
export interface TimelineEventSource {
  listEvents(): Promise<DriverEvent[]>;
  /** Verified event-scoped GPS is owned by the Work evidence sidecar, not the immutable event row. */
  listGpsEvidence?(): Promise<LocationEvidenceRecordV1[]>;
}

/** Optional source-owned evidence ports. No adapter means an explicit unavailable metric. */
export interface TimelineEvidenceSource {
  listPickupIntervals?(): Promise<TimelineSourceSnapshot<TimelinePickupInterval>>;
  listFinancialRecords?(): Promise<TimelineSourceSnapshot<TimelineFinancialRecord>>;
  listOdometerReadings?(): Promise<TimelineSourceSnapshot<TimelineOdometerReading>>;
}

/**
 * Rebuild the same headless projection from whichever platform event source is
 * injected (PWA/IndexedDB or Android/Room). Projection state is never persisted.
 */
export class TimelineProjectionService {
  constructor(
    private readonly events: TimelineEventSource,
    private readonly evidence?: TimelineEvidenceSource,
  ) {}

  async read(asOf?: string): Promise<TimelineReadModel> {
    const readOptional = async <T>(
      sourceId: string,
      reader?: () => Promise<TimelineSourceSnapshot<T>>,
    ): Promise<TimelineSourceSnapshot<T> | undefined> => {
      if (!reader) return undefined;
      try {
        return await reader();
      } catch {
        // Optional evidence failure must degrade only its own metrics. The
        // authoritative event query remains required and is allowed to fail.
        return { status: "unavailable", reason: sourceId + "_read_failed" };
      }
    };
    const gpsEvidenceRead = this.events.listGpsEvidence
      ? this.events.listGpsEvidence().catch(() => [])
      : Promise.resolve([]);
    const [sourceEvents, gpsEvidence, pickupIntervals, financial, odometer] = await Promise.all([
      this.events.listEvents(),
      gpsEvidenceRead,
      readOptional("pickup_source", this.evidence?.listPickupIntervals?.bind(this.evidence)),
      readOptional("finance_source", this.evidence?.listFinancialRecords?.bind(this.evidence)),
      readOptional("odometer_source", this.evidence?.listOdometerReadings?.bind(this.evidence)),
    ]);
    // Join only verified sidecars into the read model. The immutable Work event
    // log remains untouched and business-event delivery never waits for GPS.
    const gpsByEvent = new Map(gpsEvidence
      .filter(item => item.subjectType === "driver_event" && item.status === "verified" && item.gps)
      .map(item => [item.subjectId, item.gps!] as const));
    const events = sourceEvents.map(event => {
      if (event.gps) return event; // preserve legacy events with embedded evidence
      const gps = gpsByEvent.get(event.eventId);
      return gps ? { ...event, gps, evidenceStatus: "verified" as const } : event;
    });
    return {
      events,
      projection: buildTimelineProjection({ events, asOf, pickupIntervals, financial, odometer }),
    };
  }

  async project(asOf?: string): Promise<TimelineProjection> {
    return (await this.read(asOf)).projection;
  }
}
