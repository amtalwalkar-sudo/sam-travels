import type { NetworkGateway } from "../../../core/src/network";
import type { RecordRepository } from "../../../core/src/repositories";
import type { RecordEnvelope } from "../../../core/src/types";
import type { DriverEvent } from "../../../domain/src/driver-workflow";
import type { ReverseGeocoderAdapter, TimelineLocationEnrichment, TimelineLocationMap } from "./timeline-reverse-geocoding";
export const TIMELINE_ENRICHMENT_RECORD_PREFIX = "timeline-enrichment:";
export const FUEL_LOCATION_CAPTURE_POLICY_V1 = Object.freeze({
  version: "fuel-submit-fix-v1" as const,
  maxFixAgeMs: 30_000,
  maxAccuracyMeters: 50,
});
const MAX_BATCH_SIZE = 5;
const SUCCESS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 60 * 60 * 1000;
export type TimelineEnrichmentRecord = Readonly<{
  eventId: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  fixAt?: string;
  gpsProvider?: string;
  captureStatus?: "pending" | "captured" | "permission_denied" | "timeout" | "unavailable";
  captureTiming?: "submission_event" | "late";
  captureReason?: string;
  capturePolicyVersion?: typeof FUEL_LOCATION_CAPTURE_POLICY_V1.version;
  captureRetryCount?: number;
  previousCaptureStatus?: "permission_denied" | "timeout" | "unavailable";
  previousCaptureReason?: string;
  status: "capture_pending" | "pending" | "retry_wait" | "resolved" | "not_found" | "capture_unavailable";
  label?: string;
  provider: "geoapify";
  lookedUpAt?: string;
  createdAt: string;
  attempts: number;
  nextAttemptAt?: string;
  lastFailure?: string;
}>;
const eligibleEvents = new Set([
  "shift_start", "shift_end", "shift_rotate", "trip_create", "start_ride", "end_ride",
  "cancel_ride", "trip_start", "trip_end", "ride_cancel", "trip_completed",
]);
function recordId(eventId: string) {
  return TIMELINE_ENRICHMENT_RECORD_PREFIX + eventId;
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
      const gps = event.gps;
      if (!eligibleEvents.has(event.command.eventType) || !gps ||
          !Number.isFinite(gps.latitude) || !Number.isFinite(gps.longitude) ||
          gps.latitude < -90 || gps.latitude > 90 || gps.longitude < -180 || gps.longitude > 180) continue;
      const id = recordId(event.eventId);
      const createdAt = Number.isFinite(Date.parse(event.committedAt)) ? event.committedAt : now;
      const current = await this.records.get<TimelineEnrichmentRecord>(id);
      if (current) {
        const prior = current.data;
        const sourceIsCurrent = prior.eventId === event.eventId &&
          prior.latitude === gps.latitude && prior.longitude === gps.longitude &&
          prior.fixAt === gps.fixAt && prior.createdAt === createdAt;
        if (sourceIsCurrent) continue;

        // A previous session may have persisted the enrichment identity before
        // all source-event fields were available. Reconcile that durable row
        // from the authoritative committed event instead of treating its
        // existence as proof that GPS/timestamp evidence is complete.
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
        await this.writeNext(current, repaired, now);
        enqueued += 1;
        continue;
      }
      const next: RecordEnvelope<TimelineEnrichmentRecord> = {
        id, schemaVersion: 1, createdAt, updatedAt: createdAt, source: "integration", revision: 1,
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
    if (await this.records.get<TimelineEnrichmentRecord>(id)) return;
    const now = new Date(this.now()).toISOString();
    const data: TimelineEnrichmentRecord = {
      eventId, status: "capture_pending", provider: "geoapify",
      createdAt: now, attempts: 0, captureStatus: "pending",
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

    // A process can die after the purchase commits but before its separate GPS
    // placeholder is written. Reconcile from authoritative purchases so that
    // this narrow crash window cannot silently erase the required evidence state.
    for (const purchase of fuelPurchases) {
      const eventId = "fuel:" + purchase.id;
      const id = recordId(eventId);
      if (enrichmentRows.has(id)) continue;
      const now = new Date(this.now()).toISOString();
      const data: TimelineEnrichmentRecord = {
        eventId, status: preservePendingForNativeWorker ? "capture_pending" : "capture_unavailable",
        provider: "geoapify", createdAt: purchase.createdAt, attempts: 0,
        captureStatus: preservePendingForNativeWorker ? "pending" : "unavailable",
        ...(preservePendingForNativeWorker ? {} : { captureReason: "capture_interrupted_before_placeholder" }),
        capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
      };
      await this.records.put({
        id, schemaVersion: 1, createdAt: purchase.createdAt, updatedAt: now,
        source: "integration", revision: 1, data,
      });
      enrichmentRows.set(id, {
        id, schemaVersion: 1, createdAt: purchase.createdAt, updatedAt: now,
        source: "integration", revision: 1, data,
      } as RecordEnvelope<TimelineEnrichmentRecord>);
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
    const data: TimelineEnrichmentRecord = {
      eventId,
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
    const captured = input.outcome.status === "captured";
    if (captured && (!Number.isFinite(input.outcome.latitude) || input.outcome.latitude < -90 ||
        input.outcome.latitude > 90 || !Number.isFinite(input.outcome.longitude) ||
        input.outcome.longitude < -180 || input.outcome.longitude > 180 ||
        !Number.isFinite(input.outcome.accuracyMeters) || input.outcome.accuracyMeters <= 0 ||
        input.outcome.accuracyMeters > FUEL_LOCATION_CAPTURE_POLICY_V1.maxAccuracyMeters ||
        !Number.isFinite(Date.parse(input.outcome.fixAt)))) {
      throw new Error("fuel_location_evidence_invalid");
    }
    const data: TimelineEnrichmentRecord = {
      eventId: input.eventId,
      status: captured ? "pending" : "capture_unavailable",
      provider: "geoapify",
      createdAt: current?.data.createdAt ?? now,
      attempts: current?.data.attempts ?? 0,
      captureStatus: input.outcome.status,
      captureTiming: input.captureTiming,
      capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
      ...(current?.data.captureRetryCount !== undefined
        ? { captureRetryCount: current.data.captureRetryCount } : {}),
      ...(current?.data.previousCaptureStatus
        ? { previousCaptureStatus: current.data.previousCaptureStatus } : {}),
      ...(current?.data.previousCaptureReason
        ? { previousCaptureReason: current.data.previousCaptureReason } : {}),
      ...(captured ? {
        latitude: input.outcome.latitude,
        longitude: input.outcome.longitude,
        accuracyMeters: input.outcome.accuracyMeters,
        fixAt: input.outcome.fixAt,
        gpsProvider: input.outcome.gpsProvider,
      } : { captureReason: input.outcome.reason }),
    };
    if (current) {
      await this.writeNext(current, data, now);
    } else {
      await this.records.put({
        id, schemaVersion: 1, createdAt: now, updatedAt: now, source: "integration", revision: 1, data,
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
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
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
      ...current, updatedAt, revision: current.revision + 1, data,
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
