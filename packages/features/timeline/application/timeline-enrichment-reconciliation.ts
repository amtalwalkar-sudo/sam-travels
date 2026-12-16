import type { RecordRepository } from "../../../core/src/repositories";
import type { RecordEnvelope } from "../../../core/src/types";
import type { OperationalEventV1 as DriverEvent } from "../../../core/src/operational-event";
import type { TimelineEnrichmentRecord } from "./timeline-enrichment-record";

export function monotonicTimelineEnvelopeUpdatedAt(createdAt: string, updatedAt: string): string {
  const created = Date.parse(createdAt);
  const updated = Date.parse(updatedAt);
  return Number.isFinite(created) && Number.isFinite(updated) && updated < created ? createdAt : updatedAt;
}

export async function reconcileTimelineEnrichment(
  records: RecordRepository,
  current: RecordEnvelope<TimelineEnrichmentRecord>,
  event: DriverEvent,
  updatedAt: string,
  createdAt: string,
): Promise<boolean> {
  const gps = event.gps!;
  const prior = current.data;
  const envelopeIsCurrent = Date.parse(current.updatedAt) >= Date.parse(current.createdAt);
  const sourceIsCurrent = envelopeIsCurrent && prior.eventId === event.eventId &&
    prior.latitude === gps.latitude && prior.longitude === gps.longitude &&
    prior.accuracyMeters === gps.horizontalAccuracyM && prior.fixAt === gps.fixAt &&
    prior.gpsProvider === gps.provider && prior.captureStatus === "captured" &&
    prior.createdAt === createdAt && prior.provider === "geoapify";
  if (sourceIsCurrent) return false;

  const sameCoordinates = prior.latitude === gps.latitude && prior.longitude === gps.longitude;
  const repaired: TimelineEnrichmentRecord = {
    ...prior,
    eventId: event.eventId,
    latitude: gps.latitude,
    longitude: gps.longitude,
    accuracyMeters: gps.horizontalAccuracyM,
    fixAt: gps.fixAt,
    gpsProvider: gps.provider,
    captureStatus: "captured",
    createdAt,
    provider: "geoapify",
    attempts: Number.isSafeInteger(prior.attempts) ? prior.attempts : 0,
    status: sameCoordinates && (prior.status === "resolved" || prior.status === "not_found")
      ? prior.status : "pending",
    ...(sameCoordinates ? {} : { label: undefined, lookedUpAt: undefined }),
  };
  const next: RecordEnvelope<TimelineEnrichmentRecord> = {
    ...current, updatedAt: monotonicTimelineEnvelopeUpdatedAt(current.createdAt, updatedAt),
    revision: current.revision + 1, data: repaired,
  };
  const repository = records as RecordRepository & {
    compareAndSet?: (id: string, expectedRevision: number | null, next: RecordEnvelope<unknown>) => Promise<boolean>;
  };
  if (repository.compareAndSet) {
    if (!await repository.compareAndSet(current.id, current.revision, next)) {
      throw new Error("timeline_enrichment_revision_conflict");
    }
  } else {
    await records.put(next);
  }
  return true;
}
