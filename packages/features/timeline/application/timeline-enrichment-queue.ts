import type { NetworkGateway } from "../../../core/src/network";
import type { RecordRepository } from "../../../core/src/repositories";
import type { GpsFix, RecordEnvelope } from "../../../core/src/types";
import type { DriverEvent } from "../../../domain/src/driver-workflow";
import { createPendingLocationEvidence, failLocationEvidence, validateLocationEvidence, verifyLocationEvidence, type LocationEvidenceRecordV1 } from "../../../domain/src/location-evidence";
import type { ReverseGeocoderAdapter, TimelineLocationEnrichment, TimelineLocationMap } from "./timeline-reverse-geocoding";
import type { TimelineEnrichmentRecord } from "./timeline-enrichment-record";
import { monotonicTimelineEnvelopeUpdatedAt, reconcileTimelineEnrichment } from "./timeline-enrichment-reconciliation";
export const TIMELINE_ENRICHMENT_RECORD_PREFIX = "timeline-enrichment:";
export const FUEL_LOCATION_CAPTURE_POLICY_V1 = Object.freeze({
  version: "location-evidence.v1" as const,
  maxFixAgeMs: 30_000,
  maxAccuracyMeters: 50,
});
const MAX_BATCH_SIZE = 5;
const SUCCESS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 60 * 60 * 1000;

const eligibleEvents = new Set([
  "shift_start", "shift_end", "shift_rotate", "trip_create", "start_ride", "end_ride",
  "cancel_ride", "trip_start", "trip_end", "ride_cancel", "trip_completed",
]);
function recordId(eventId: string) {
  return TIMELINE_ENRICHMENT_RECORD_PREFIX + eventId;
}
function fuelEvidenceId(eventId: string) {
  return "location-evidence:fuel_entry:" + eventId;
}
/**
 * Durable, separately-owned derived data. Source DriverEvent rows are only read;
 * every status/result is stored in a platform RecordRepository record of its own.
 */
export class TimelineEnrichmentQueue {
  constructor(
    private readonly records: RecordRepository,
    private readonly gateway: Pick<NetworkGateway, "run">,
    private readonly adapter: ReverseGeocoderAdapter,
    private readonly now: () => number = Date.now,
  ) {}
  private draining = false;
  async enqueue(events: readonly DriverEvent[]): Promise<number> {
    const nowMs = this.now();
    const now = new Date(nowMs).toISOString();
    const resolvedCoordinates = new Map<string, TimelineEnrichmentRecord>();
    const existing = (await this.records.list<TimelineEnrichmentRecord>())
      .filter(row => row.id.startsWith(TIMELINE_ENRICHMENT_RECORD_PREFIX));
    for (const row of existing) {
      const data = row.data;
      if ((data.status !== "resolved" && data.status !== "not_found") || !data.lookedUpAt ||
          typeof data.latitude !== "number" || typeof data.longitude !== "number") continue;
      const age = nowMs - Date.parse(data.lookedUpAt);
      const ttl = data.status === "resolved" ? SUCCESS_CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS;
      if (!Number.isFinite(age) || age < 0 || age > ttl) continue;
      resolvedCoordinates.set(this.coordinateKey(data.latitude, data.longitude), data);
    }
    let enqueued = 0;
    for (const event of events) {
      const evidence = event.gps ? undefined :
        await this.records.get<LocationEvidenceRecordV1>("location-evidence:driver_event:" + event.eventId);
      const gps = event.gps ?? (evidence?.data.status === "verified" ? evidence.data.gps : undefined);
      if (!eligibleEvents.has(event.command.eventType) || !gps ||
          !Number.isFinite(gps.latitude) || !Number.isFinite(gps.longitude) ||
          gps.latitude < -90 || gps.latitude > 90 || gps.longitude < -180 || gps.longitude > 180) continue;
      const id = recordId(event.eventId);
      const createdAt = Number.isFinite(Date.parse(event.committedAt)) ? event.committedAt : now;
      const current = await this.records.get<TimelineEnrichmentRecord>(id);
      if (current) {
        if (await reconcileTimelineEnrichment(this.records, current, event, now, createdAt)) enqueued += 1;
        continue;
      }
      const next: RecordEnvelope<TimelineEnrichmentRecord> = {
        id, schemaVersion: 1, createdAt: now, updatedAt: now, source: "integration", revision: 1,
        data: (() => {
          const cached = resolvedCoordinates.get(this.coordinateKey(gps.latitude, gps.longitude));
          return {
            eventId: event.eventId, latitude: gps.latitude, longitude: gps.longitude,
            accuracyMeters: gps.horizontalAccuracyM, fixAt: gps.fixAt, gpsProvider: gps.provider,
            captureStatus: "captured" as const,
            status: cached?.status ?? "pending", provider: "geoapify" as const,
            createdAt, attempts: 0,
            ...(cached?.label ? { label: cached.label } : {}),
            ...(cached?.lookedUpAt ? { lookedUpAt: cached.lookedUpAt } : {}),
          };
        })(),
      };
      await this.records.put(next);
      enqueued += 1;
    }
    return enqueued;
  }
  /**
   * Persist the capture intent immediately after the Fuel purchase commits.
   * This placeholder survives WebView/process recreation while the asynchronous
   * device GPS callback is still outstanding.
   */
  async beginFuelLocationCapture(eventId: string): Promise<void> {
    if (!eventId.startsWith("fuel:feature:business-expenses:fuel:")) {
      throw new Error("fuel_location_event_identity_invalid");
    }
    const id = recordId(eventId);
    const existing = await this.records.get<TimelineEnrichmentRecord>(id);
    const now = new Date(this.now()).toISOString();
    const purchase = await this.records.get<RecordEnvelope<{ occurredAt?: string }>>(eventId.slice("fuel:".length));
    const transitionAt = existing?.data.transitionAt ?? purchase?.data.occurredAt ?? now;
    const evidenceId = fuelEvidenceId(eventId);
    const existingEvidence = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
    if (!existingEvidence) {
      const pendingEvidence = createPendingLocationEvidence("fuel_entry", eventId, transitionAt, now);
      await this.records.put({
        id: evidenceId, schemaVersion: 1, createdAt: now, updatedAt: now,
        source: "integration", revision: 1, data: pendingEvidence,
      });
    }
    if (existing) {
      if (!existing.data.transitionAt) {
        await this.writeNext(existing, { ...existing.data, transitionAt,
          capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version }, now);
      }
      return;
    }
    const data: TimelineEnrichmentRecord = {
      eventId, status: "capture_pending", provider: "geoapify",
      createdAt: now, transitionAt, attempts: 0, captureStatus: "pending",
      capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
    };
    await this.records.put({
      id, schemaVersion: 1, createdAt: now, updatedAt: now,
      source: "integration", revision: 1, data,
    });
  }
  /**
   * Browser callbacks cannot survive WebView destruction; native WorkManager jobs can.
   */
  async recoverInterruptedFuelLocationCaptures(preservePendingForNativeWorker = false): Promise<number> {
    const rows = await this.records.list<TimelineEnrichmentRecord>();
    const fuelPurchases = rows.filter(row =>
      row.id.startsWith("feature:business-expenses:fuel:"),
    );
    const enrichmentRows = new Map(rows
      .filter(row => row.id.startsWith(TIMELINE_ENRICHMENT_RECORD_PREFIX + "fuel:"))
      .map(row => [row.id, row] as const));
    let recovered = 0;
    const ensureFuelEvidence = async (
      eventId: string,
      transitionAt: string,
      now: string,
      timelineData?: TimelineEnrichmentRecord,
    ) => {
      const evidenceId = fuelEvidenceId(eventId);
      const gps: GpsFix | undefined = timelineData?.captureStatus === "captured" &&
        typeof timelineData.latitude === "number" && typeof timelineData.longitude === "number" &&
        typeof timelineData.accuracyMeters === "number" && typeof timelineData.fixAt === "string"
        ? { latitude: timelineData.latitude, longitude: timelineData.longitude,
            horizontalAccuracyM: timelineData.accuracyMeters, fixAt: timelineData.fixAt,
            provider: timelineData.gpsProvider ?? "device" }
        : undefined;
      const existingEvidence = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
      if (existingEvidence) {
        if (existingEvidence.data.status === "pending") {
          const validation = gps
            ? validateLocationEvidence(gps, transitionAt, Date.parse(gps.fixAt))
            : undefined;
          const nextEvidence = gps && validation?.accepted
            ? verifyLocationEvidence(existingEvidence.data, gps, gps.fixAt)
            : !preservePendingForNativeWorker
              ? failLocationEvidence(existingEvidence.data,
                  validation && !validation.accepted ? validation.reason : timelineData?.captureReason ?? "capture_interrupted", now)
              : existingEvidence.data;
          if (nextEvidence !== existingEvidence.data) {
            await this.records.put({ ...existingEvidence, revision: existingEvidence.revision + 1,
              updatedAt: nextEvidence.updatedAt, data: nextEvidence });
          }
        }
        return;
      }
      let evidence = createPendingLocationEvidence("fuel_entry", eventId, transitionAt, now);
      if (gps) {
        const validation = validateLocationEvidence(gps, transitionAt, Date.parse(gps.fixAt));
        evidence = validation.accepted
          ? verifyLocationEvidence(evidence, gps, gps.fixAt)
          : failLocationEvidence(evidence, validation.reason, now);
      } else if (!preservePendingForNativeWorker) {
        evidence = failLocationEvidence(evidence,
          timelineData?.captureReason ?? "capture_interrupted", now);
      }
      await this.records.put({ id: evidenceId, schemaVersion: 1, createdAt: now,
        updatedAt: evidence.updatedAt, source: "integration", revision: 1, data: evidence });
    };

    // A process can die after the purchase commits but before its separate GPS
    // placeholder is written. Reconcile from authoritative purchases so that
    // this narrow crash window cannot silently erase the required evidence state.
    for (const purchase of fuelPurchases) {
      const eventId = "fuel:" + purchase.id;
      const id = recordId(eventId);
      const existing = enrichmentRows.get(id);
      const now = new Date(this.now()).toISOString();
      const transitionAt = (purchase.data as { occurredAt?: string }).occurredAt ?? purchase.createdAt;
      if (existing) {
        let timelineData = existing.data;
        if (!timelineData.transitionAt) {
          timelineData = { ...timelineData, transitionAt,
            capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version };
          await this.writeNext(existing, timelineData, now);
          enrichmentRows.set(id, { ...existing, revision: existing.revision + 1, updatedAt: now, data: timelineData });
          recovered += 1;
        }
        await ensureFuelEvidence(eventId, transitionAt, now, timelineData);
        continue;
      }
      const data: TimelineEnrichmentRecord = {
        eventId, status: preservePendingForNativeWorker ? "capture_pending" : "capture_unavailable",
        provider: "geoapify", createdAt: purchase.createdAt, attempts: 0,
        captureStatus: preservePendingForNativeWorker ? "pending" : "unavailable",
        transitionAt,
        ...(preservePendingForNativeWorker ? {} : { captureReason: "capture_interrupted_before_placeholder" }),
        capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
      };
      await this.records.put({
        id, schemaVersion: 1, createdAt: now, updatedAt: now,
        source: "integration", revision: 1, data,
      });
      enrichmentRows.set(id, {
        id, schemaVersion: 1, createdAt: now, updatedAt: now,
        source: "integration", revision: 1, data,
      } as RecordEnvelope<TimelineEnrichmentRecord>);
      await ensureFuelEvidence(eventId, transitionAt, now, data);
      recovered += 1;
    }

    // Browser callbacks die with their WebView. Native WorkManager requests do
    // not: retain their durable pending marker so the worker can finish or resume.
    for (const row of enrichmentRows.values()) {
      if (row.data.captureStatus !== "pending" || preservePendingForNativeWorker) continue;
      const updatedAt = new Date(this.now()).toISOString();
      const data: TimelineEnrichmentRecord = {
        ...row.data,
        status: "capture_unavailable",
        captureStatus: "unavailable",
        captureReason: "capture_interrupted",
        capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
      };
      await this.writeNext(row, data, updatedAt);
      recovered += 1;
    }
    return recovered;
  }
  // Read capture status from the separate evidence record.
  async fuelLocationCaptureStatus(eventId: string): Promise<"pending" | "captured" | "permission_denied" | "timeout" | "unavailable" | "missing"> {
    if (!eventId.startsWith("fuel:feature:business-expenses:fuel:")) {
      throw new Error("fuel_location_event_identity_invalid");
    }
    const row = await this.records.get<TimelineEnrichmentRecord>(recordId(eventId));
    return row?.data.captureStatus ?? "missing";
  }

  /** Re-open a failed GPS evidence capture without mutating its purchase. */
  async prepareFuelLocationCaptureRetry(eventId: string): Promise<boolean> {
    if (!eventId.startsWith("fuel:feature:business-expenses:fuel:")) {
      throw new Error("fuel_location_event_identity_invalid");
    }
    const id = recordId(eventId);
    const current = await this.records.get<TimelineEnrichmentRecord>(id);
    if (!current || !["permission_denied", "timeout", "unavailable"].includes(current.data.captureStatus ?? "") ||
        (current.data.captureRetryCount ?? 0) >= 5) {
      return false;
    }
    const now = new Date(this.now()).toISOString();
    const transitionAt = current.data.transitionAt;
    const transitionMs = transitionAt ? Date.parse(transitionAt) : Number.NaN;
    if (!Number.isFinite(transitionMs) || Math.abs(this.now() - transitionMs) > FUEL_LOCATION_CAPTURE_POLICY_V1.maxFixAgeMs) return false;
    const data: TimelineEnrichmentRecord = {
      eventId,
      transitionAt,
      status: "capture_pending",
      provider: "geoapify",
      createdAt: current.data.createdAt,
      attempts: current.data.attempts,
      captureStatus: "pending",
      capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
      captureRetryCount: (current.data.captureRetryCount ?? 0) + 1,
      previousCaptureStatus: current.data.captureStatus as "permission_denied" | "timeout" | "unavailable",
      ...(current.data.captureReason ? { previousCaptureReason: current.data.captureReason } : {}),
    };
    try {
      await this.writeNext(current, data, now);
      const evidenceId = fuelEvidenceId(eventId);
      const evidenceRow = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
      if (evidenceRow?.data.status === "failed") {
        const pendingEvidence: LocationEvidenceRecordV1 = {
          ...evidenceRow.data, status: "pending", reason: undefined, updatedAt: now,
        };
        await this.records.put({ ...evidenceRow, revision: evidenceRow.revision + 1, updatedAt: now, data: pendingEvidence });
      }
      return true;
    } catch (cause) {
      // A second tap can race the first before React disables the button. If
      // another request already reopened this exact evidence row, treat the
      // loser as an idempotent no-op rather than surfacing a retry failure.
      const latest = await this.records.get<TimelineEnrichmentRecord>(id);
      if (latest && latest.revision > current.revision &&
          (latest.data.captureStatus === "pending" || latest.data.captureStatus === "captured")) {
        return false;
      }
      throw cause;
    }
  }

  /**
   * Persist the GPS result for a Fuel Entry submission under its stable fuel-event
   * identity. The purchase itself is already committed; this evidence/enrichment
   * record is separate and can never delay or roll back that purchase.
   */
  async recordFuelLocationCapture(input: Readonly<{
    eventId: string;
    outcome:
      | Readonly<{ status: "captured"; latitude: number; longitude: number; accuracyMeters: number; fixAt: string; gpsProvider: "device" }>
      | Readonly<{ status: "permission_denied" | "timeout" | "unavailable"; reason: string }>;
    captureTiming: "submission_event" | "late";
  }>): Promise<void> {
    if (!input.eventId.startsWith("fuel:feature:business-expenses:fuel:")) {
      throw new Error("fuel_location_event_identity_invalid");
    }
    const id = recordId(input.eventId);
    const current = await this.records.get<TimelineEnrichmentRecord>(id);
    if (current && current.data.captureStatus !== "pending") return;
    const now = new Date(this.now()).toISOString();
    const transitionAt = current?.data.transitionAt ?? now;
    const captured = input.outcome.status === "captured";
    const validation = captured ? validateLocationEvidence({
      latitude: input.outcome.latitude, longitude: input.outcome.longitude,
      horizontalAccuracyM: input.outcome.accuracyMeters, fixAt: input.outcome.fixAt,
      provider: input.outcome.gpsProvider,
    }, transitionAt, this.now()) : undefined;
    const accepted = captured && validation?.accepted === true;
    const captureReason = captured && !accepted ? validation?.reason ?? "fuel_location_evidence_invalid" : undefined;
    const data: TimelineEnrichmentRecord = {
      eventId: input.eventId,
      transitionAt,
      status: accepted ? "pending" : "capture_unavailable",
      provider: "geoapify",
      createdAt: current?.data.createdAt ?? now,
      attempts: current?.data.attempts ?? 0,
      captureStatus: accepted ? "captured" : captured ? "unavailable" : input.outcome.status,
      captureTiming: accepted ? "submission_event" : captured ? "late" : input.captureTiming,
      capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
      ...(captureReason ? { captureReason } : {}),
      ...(current?.data.captureRetryCount !== undefined
        ? { captureRetryCount: current.data.captureRetryCount } : {}),
      ...(current?.data.previousCaptureStatus
        ? { previousCaptureStatus: current.data.previousCaptureStatus } : {}),
      ...(current?.data.previousCaptureReason
        ? { previousCaptureReason: current.data.previousCaptureReason } : {}),
      ...(accepted && input.outcome.status === "captured" ? {
        latitude: input.outcome.latitude,
        longitude: input.outcome.longitude,
        accuracyMeters: input.outcome.accuracyMeters,
        fixAt: input.outcome.fixAt,
        gpsProvider: input.outcome.gpsProvider,
      } : { ...(input.outcome.status !== "captured" ? { captureReason: input.outcome.reason } : {}) }),
    };
    if (current) {
      await this.writeNext(current, data, now);
    } else {
      await this.records.put({
        id, schemaVersion: 1, createdAt: now, updatedAt: now, source: "integration", revision: 1, data,
      });
    }
    // Write the timeline capture first. If the process stops before the shared
    // evidence sidecar update, startup reconciliation can rebuild it from this
    // event-bound record without losing a verified fix.
    const evidenceId = fuelEvidenceId(input.eventId);
    const evidenceRow = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
    const pendingEvidence = evidenceRow?.data ??
      createPendingLocationEvidence("fuel_entry", input.eventId, transitionAt, now);
    if (pendingEvidence.status === "pending") {
      const evidenceData = accepted && input.outcome.status === "captured"
        ? verifyLocationEvidence(pendingEvidence, {
            latitude: input.outcome.latitude, longitude: input.outcome.longitude,
            horizontalAccuracyM: input.outcome.accuracyMeters, fixAt: input.outcome.fixAt,
            provider: input.outcome.gpsProvider,
          } satisfies GpsFix, now)
        : failLocationEvidence(pendingEvidence,
            captureReason ?? (input.outcome.status === "captured" ? "fuel_location_evidence_invalid" : input.outcome.reason), now);
      await this.records.put({
        id: evidenceId, schemaVersion: 1, createdAt: evidenceRow?.createdAt ?? now,
        updatedAt: now, source: "integration", revision: (evidenceRow?.revision ?? 0) + 1,
        data: evidenceData,
      });
    }
  }

  async drain(limit = MAX_BATCH_SIZE, signal?: AbortSignal): Promise<TimelineLocationMap> {
    if (this.draining) return Object.freeze({});
    this.draining = true;
    try {
    const nowMs = this.now();
    const legacyRows = (await this.records.list<TimelineEnrichmentRecord>())
      .filter(row => row.id.startsWith(TIMELINE_ENRICHMENT_RECORD_PREFIX) && (row.data.status as string) === "network_disabled");
    for (const row of legacyRows) await this.writeNext(row,
      { ...row.data, status: "pending", nextAttemptAt: undefined, lastFailure: undefined },
      new Date(nowMs).toISOString());
    const all = (await this.records.list<TimelineEnrichmentRecord>())
      .filter(row => row.id.startsWith(TIMELINE_ENRICHMENT_RECORD_PREFIX))
      .filter(row => typeof row.data.latitude === "number" && typeof row.data.longitude === "number")
      .filter(row => row.data.status === "pending" ||
        (row.data.status === "retry_wait" && (!row.data.nextAttemptAt || Date.parse(row.data.nextAttemptAt) <= nowMs)))
      .sort((a, b) => a.data.createdAt.localeCompare(b.data.createdAt) || a.createdAt.localeCompare(b.createdAt))
      .slice(0, Math.max(1, Math.min(limit, MAX_BATCH_SIZE)));
    const result: Record<string, TimelineLocationEnrichment> = {};
    for (const row of all) {
      if (signal?.aborted) break;
      try {
        const latitude = row.data.latitude;
        const longitude = row.data.longitude;
        if (typeof latitude !== "number" || typeof longitude !== "number") continue;
        const label = await this.gateway.run(() =>
          this.adapter.reverse(latitude, longitude, signal));
        const lookedUpAt = new Date(this.now()).toISOString();
        const resolved = !!label;
        const data: TimelineEnrichmentRecord = {
          ...row.data, status: resolved ? "resolved" : "not_found",
          label, lookedUpAt, attempts: row.data.attempts + 1,
          nextAttemptAt: undefined, lastFailure: undefined,
        };
        await this.writeNext(row, data, lookedUpAt);
        result[row.data.eventId] = resolved
          ? { status: "resolved", label, provider: "geoapify", lookedUpAt }
          : { status: "not_found", provider: "geoapify", lookedUpAt };
      } catch (cause) {
        if (signal?.aborted || (cause instanceof Error && cause.name === "AbortError")) break;
        const attempts = row.data.attempts + 1;
        const delayMs = Math.min(6 * 60 * 60 * 1000, 30_000 * (2 ** Math.min(attempts - 1, 10)));
        const data: TimelineEnrichmentRecord = {
          ...row.data, status: "retry_wait",
          attempts, lastFailure: cause instanceof TypeError ? "network_unavailable" : "provider_unavailable",
          nextAttemptAt: new Date(this.now() + delayMs).toISOString(),
        };
        await this.writeNext(row, data, new Date(this.now()).toISOString());
        result[row.data.eventId] = { status: "unavailable", provider: "geoapify" };
      }
    }
    return Object.freeze(result);
    } finally {
      this.draining = false;
    }
  }

  async locations(eventIds: readonly string[]): Promise<TimelineLocationMap> {
    const result: Record<string, TimelineLocationEnrichment> = {};
    for (const eventId of eventIds) {
      const row = await this.records.get<TimelineEnrichmentRecord>(recordId(eventId));
      if (!row) continue;
      const data = row.data;
      const status: string = data.status;
      result[eventId] = {
        status: status === "resolved" || status === "not_found" || status === "pending" ? status : "unavailable",
        ...(data.label ? { label: data.label } : {}),
        provider: data.provider,
        ...(data.lookedUpAt ? { lookedUpAt: data.lookedUpAt } : {}),
      };
    }
    return Object.freeze(result);
  }

  /** Earliest persisted wake-up time for one-shot PWA scheduling; undefined means no work. */
  async nextWakeAt(): Promise<number | undefined> {
    const rows = (await this.records.list<TimelineEnrichmentRecord>())
      .filter(row => row.id.startsWith(TIMELINE_ENRICHMENT_RECORD_PREFIX))
      .filter(row => row.data.status === "pending" || row.data.status === "retry_wait");
    if (!rows.length) return undefined;
    const times = rows.map(row => row.data.status === "retry_wait" && row.data.nextAttemptAt
      ? Date.parse(row.data.nextAttemptAt) : this.now());
    const valid = times.filter(Number.isFinite);
    return valid.length ? Math.min(...valid) : this.now();
  }

  async drainDueRetries(limit = MAX_BATCH_SIZE, signal?: AbortSignal) {
    return this.drain(limit, signal);
  }

  private coordinateKey(latitude: number, longitude: number) {
    return latitude.toFixed(4) + "," + longitude.toFixed(4);
  }

  private async writeNext(
    current: RecordEnvelope<TimelineEnrichmentRecord>,
    data: TimelineEnrichmentRecord,
    updatedAt: string,
  ) {
    const next: RecordEnvelope<TimelineEnrichmentRecord> = {
      ...current, updatedAt: monotonicTimelineEnvelopeUpdatedAt(current.createdAt, updatedAt),
      revision: current.revision + 1, data,
    };
    const repository = this.records as RecordRepository & {
      compareAndSet?: (id: string, expectedRevision: number | null, next: RecordEnvelope<unknown>) => Promise<boolean>;
    };
    if (repository.compareAndSet) {
      const committed = await repository.compareAndSet(current.id, current.revision, next);
      if (!committed) throw new Error("timeline_enrichment_revision_conflict");
    } else {
      await this.records.put(next);
    }
  }
}
