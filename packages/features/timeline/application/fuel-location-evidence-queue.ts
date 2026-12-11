import type { GpsFix, RecordEnvelope } from "../../../core/src/types";
import type { RecordRepository } from "../../../core/src/repositories";
import {
  createPendingLocationEvidence, failLocationEvidence, validateLocationEvidence,
  verifyLocationEvidence, type LocationEvidenceRecordV1,
} from "../../../domain/src/location-evidence";
import type { TimelineEnrichmentRecord } from "./timeline-enrichment-record";
import { monotonicTimelineEnvelopeUpdatedAt } from "./timeline-enrichment-reconciliation";
import { recoverFuelLocationEvidence } from "./fuel-location-evidence-recovery";

export const FUEL_LOCATION_CAPTURE_POLICY_V1 = Object.freeze({
  version: "location-evidence.v1" as const,
  maxFixAgeMs: 30_000,
  maxAccuracyMeters: 50,
});
const TIMELINE_ENRICHMENT_RECORD_PREFIX = "timeline-enrichment:";
function recordId(eventId: string) { return TIMELINE_ENRICHMENT_RECORD_PREFIX + eventId; }
function fuelEvidenceId(eventId: string) { return "location-evidence:fuel_entry:" + eventId; }
function assertFuelEvidenceIdentity(
  evidence: LocationEvidenceRecordV1,
  eventId: string,
  transitionAt?: string,
) {
  if (evidence.subjectType !== "fuel_entry" || evidence.subjectId !== eventId ||
      (transitionAt !== undefined && evidence.transitionAt !== transitionAt)) {
    throw new Error("location_evidence_identity_conflict");
  }
}

/** Fuel's event-scoped GPS evidence lifecycle, separate from the authoritative purchase. */
export class FuelLocationEvidenceQueue {
  constructor(
    private readonly records: RecordRepository,
    private readonly now: () => number = Date.now,
  ) {}

  async beginFuelLocationCapture(eventId: string): Promise<void> {
    if (!eventId.startsWith("fuel:feature:business-expenses:fuel:")) {
      throw new Error("fuel_location_event_identity_invalid");
    }
    const id = recordId(eventId);
    const existing = await this.records.get<TimelineEnrichmentRecord>(id);
    const now = new Date(this.now()).toISOString();
    const purchase = await this.records.get<{ occurredAt?: string }>(eventId.slice("fuel:".length));
    const purchaseData = purchase?.data as { occurredAt?: string } | undefined;
    const transitionAt = existing?.data.transitionAt ?? purchaseData?.occurredAt ?? now;
    const evidenceId = fuelEvidenceId(eventId);
    const existingEvidence = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
    if (existingEvidence) assertFuelEvidenceIdentity(existingEvidence.data, eventId, transitionAt);
    const pendingEvidence = existingEvidence?.data ??
      createPendingLocationEvidence("fuel_entry", eventId, transitionAt, now);
    if (existing) {
      if (!existing.data.transitionAt) {
        await this.writeNext(existing, { ...existing.data, transitionAt,
          capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version }, now);
      }
      if (!existingEvidence) {
        const evidenceEnvelope: RecordEnvelope<LocationEvidenceRecordV1> = {
          id: evidenceId, schemaVersion: 1, createdAt: now, updatedAt: now,
          source: "integration", revision: 1, data: pendingEvidence,
        };
        const batch = this.records as RecordRepository & {
          compareAndSetMany?: (mutations: readonly { id: string; expectedRevision: number | null; next: RecordEnvelope<unknown> }[]) => Promise<boolean>;
        };
        if (!batch.compareAndSetMany || !await batch.compareAndSetMany([
          { id: evidenceId, expectedRevision: null, next: evidenceEnvelope },
        ])) throw new Error("fuel_location_evidence_revision_conflict");
      }
      return;
    }
    const data: TimelineEnrichmentRecord = {
      eventId, status: "capture_pending", provider: "geoapify",
      createdAt: now, transitionAt, attempts: 0, captureStatus: "pending",
      capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
    };
    const timelineEnvelope: RecordEnvelope<TimelineEnrichmentRecord> = {
      id, schemaVersion: 1, createdAt: now, updatedAt: now,
      source: "integration", revision: 1, data,
    };
    const mutations: { id: string; expectedRevision: number | null; next: RecordEnvelope<unknown> }[] = [
      { id, expectedRevision: null, next: timelineEnvelope },
    ];
    if (!existingEvidence) mutations.push({
      id: evidenceId, expectedRevision: null,
      next: { id: evidenceId, schemaVersion: 1, createdAt: now, updatedAt: now,
        source: "integration", revision: 1, data: pendingEvidence },
    });
    const batch = this.records as RecordRepository & {
      compareAndSetMany?: (mutations: readonly { id: string; expectedRevision: number | null; next: RecordEnvelope<unknown> }[]) => Promise<boolean>;
    };
    if (!batch.compareAndSetMany) throw new Error("fuel_location_evidence_requires_atomic_batch");
    if (!await batch.compareAndSetMany(mutations)) {
      const latest = await this.records.get<TimelineEnrichmentRecord>(id);
      if (!latest) throw new Error("fuel_location_evidence_revision_conflict");
    }
  }
  /**
   * Browser callbacks cannot survive WebView destruction; native WorkManager jobs can.
   */
  recoverInterruptedFuelLocationCaptures(preservePendingForNativeWorker = false): Promise<number> {
    return recoverFuelLocationEvidence(
      this.records, this.now, (current, data, updatedAt) => this.writeNext(current, data, updatedAt),
      preservePendingForNativeWorker,
    );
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
      const evidenceId = fuelEvidenceId(eventId);
      const evidenceRow = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
      if (evidenceRow) assertFuelEvidenceIdentity(evidenceRow.data, eventId, transitionAt);
      const pendingEvidence = evidenceRow?.data.status === "failed"
        ? { ...evidenceRow.data, status: "pending" as const, reason: undefined, updatedAt: now }
        : evidenceRow?.data ?? createPendingLocationEvidence("fuel_entry", eventId, transitionAt!, now);
      if (pendingEvidence.status !== "pending") return false;
      const timelineNext: RecordEnvelope<TimelineEnrichmentRecord> = {
        ...current, updatedAt: monotonicTimelineEnvelopeUpdatedAt(current.createdAt, now),
        revision: current.revision + 1, data,
      };
      const evidenceNext: RecordEnvelope<LocationEvidenceRecordV1> = {
        ...(evidenceRow ?? {
          id: evidenceId, schemaVersion: 1, createdAt: now, updatedAt: now,
          source: "integration" as const, revision: 0,
        }),
        updatedAt: now, revision: (evidenceRow?.revision ?? 0) + 1, data: pendingEvidence,
      };
      const batch = this.records as RecordRepository & {
        compareAndSetMany?: (mutations: readonly { id: string; expectedRevision: number | null; next: RecordEnvelope<unknown> }[]) => Promise<boolean>;
      };
      if (!batch.compareAndSetMany) throw new Error("fuel_location_evidence_requires_atomic_batch");
      if (!await batch.compareAndSetMany([
        { id, expectedRevision: current.revision, next: timelineNext },
        { id: evidenceId, expectedRevision: evidenceRow?.revision ?? null, next: evidenceNext },
      ])) return false;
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
    const evidenceId = fuelEvidenceId(input.eventId);
    const evidenceRow = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
    const transitionAt = current?.data.transitionAt ?? evidenceRow?.data.transitionAt ?? now;
    if (evidenceRow) assertFuelEvidenceIdentity(evidenceRow.data, input.eventId, transitionAt);
    const captured = input.outcome.status === "captured";
    const validation = captured ? validateLocationEvidence({
      latitude: input.outcome.latitude, longitude: input.outcome.longitude,
      horizontalAccuracyM: input.outcome.accuracyMeters, fixAt: input.outcome.fixAt,
      provider: input.outcome.gpsProvider,
    }, transitionAt, this.now(), "fuel_entry") : undefined;
    const accepted = captured && validation?.accepted === true;
    const captureReason = captured && validation && !validation.accepted ? validation.reason : undefined;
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
    let pendingEvidence = evidenceRow?.data ??
      createPendingLocationEvidence("fuel_entry", input.eventId, transitionAt, now);
    // A retry may have committed its pending timeline marker just before a
    // process stop, leaving only the evidence sidecar to reopen. Reconcile that
    // exact subject while its original capture window is still live.
    if (pendingEvidence.status === "failed" &&
        Math.abs(this.now() - Date.parse(transitionAt)) <= FUEL_LOCATION_CAPTURE_POLICY_V1.maxFixAgeMs &&
        current?.data.captureStatus === "pending") {
      pendingEvidence = { ...pendingEvidence, status: "pending", reason: undefined, updatedAt: now };
    }
    if (pendingEvidence.status !== "pending") return;
    const evidenceData = accepted && input.outcome.status === "captured"
      ? verifyLocationEvidence(pendingEvidence, {
          latitude: input.outcome.latitude, longitude: input.outcome.longitude,
          horizontalAccuracyM: input.outcome.accuracyMeters, fixAt: input.outcome.fixAt,
          provider: input.outcome.gpsProvider,
        } satisfies GpsFix, now)
      : failLocationEvidence(pendingEvidence,
          captureReason ?? (input.outcome.status === "captured" ? "fuel_location_evidence_invalid" : input.outcome.reason), now);
    const timelineNext: RecordEnvelope<TimelineEnrichmentRecord> = {
      ...(current ?? {
        id, schemaVersion: 1, createdAt: now, updatedAt: now,
        source: "integration" as const, revision: 0,
      }),
      updatedAt: current ? monotonicTimelineEnvelopeUpdatedAt(current.createdAt, now) : now,
      revision: (current?.revision ?? 0) + 1,
      data,
    };
    const evidenceNext: RecordEnvelope<LocationEvidenceRecordV1> = {
      ...(evidenceRow ?? {
        id: evidenceId, schemaVersion: 1, createdAt: now, updatedAt: now,
        source: "integration" as const, revision: 0,
      }),
      updatedAt: now, revision: (evidenceRow?.revision ?? 0) + 1, data: evidenceData,
    };
    const batch = this.records as RecordRepository & {
      compareAndSetMany?: (mutations: readonly {
        id: string; expectedRevision: number | null; next: RecordEnvelope<unknown>;
      }[]) => Promise<boolean>;
    };
    if (!batch.compareAndSetMany) throw new Error("fuel_location_evidence_requires_atomic_batch");
    const committed = await batch.compareAndSetMany([
      { id, expectedRevision: current?.revision ?? null, next: timelineNext },
      { id: evidenceId, expectedRevision: evidenceRow?.revision ?? null, next: evidenceNext },
    ]);
    if (!committed) {
      const latestEvidence = await this.records.get<LocationEvidenceRecordV1>(evidenceId);
      if (latestEvidence?.data.status === "verified" || latestEvidence?.data.status === "failed") return;
      throw new Error("fuel_location_evidence_revision_conflict");
    }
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
