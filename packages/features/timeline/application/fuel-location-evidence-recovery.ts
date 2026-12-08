import type { GpsFix, RecordEnvelope } from "../../../core/src/types";
import type { RecordRepository } from "../../../core/src/repositories";
import {
  createPendingLocationEvidence, failLocationEvidence, validateLocationEvidence,
  verifyLocationEvidence, type LocationEvidenceRecordV1,
} from "../../../domain/src/location-evidence";
import type { TimelineEnrichmentRecord } from "./timeline-enrichment-record";

const TIMELINE_ENRICHMENT_RECORD_PREFIX = "timeline-enrichment:";
const FUEL_LOCATION_CAPTURE_POLICY_V1 = Object.freeze({ version: "location-evidence.v1" as const, maxFixAgeMs: 30_000 });
function recordId(eventId: string) { return TIMELINE_ENRICHMENT_RECORD_PREFIX + eventId; }
function fuelEvidenceId(eventId: string) { return "location-evidence:fuel_entry:" + eventId; }
function assertFuelEvidenceIdentity(evidence: LocationEvidenceRecordV1, eventId: string, transitionAt: string) {
  if (evidence.subjectType !== "fuel_entry" || evidence.subjectId !== eventId ||
      evidence.transitionAt !== transitionAt) throw new Error("location_evidence_identity_conflict");
}

export async function recoverFuelLocationEvidence(
  records: RecordRepository,
  nowFn: () => number,
  writeNext: (current: RecordEnvelope<TimelineEnrichmentRecord>, data: TimelineEnrichmentRecord, updatedAt: string) => Promise<void>,
  preservePendingForNativeWorker = false,
): Promise<number> {
    const rows = await records.list<TimelineEnrichmentRecord>();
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
      const existingEvidence = await records.get<LocationEvidenceRecordV1>(evidenceId);
      if (existingEvidence) {
        assertFuelEvidenceIdentity(existingEvidence.data, eventId, transitionAt);
        let nextEvidence = existingEvidence.data;
        if (nextEvidence.status === "pending") {
          const validation = gps
            ? validateLocationEvidence(gps, transitionAt, Date.parse(gps.fixAt))
            : undefined;
          nextEvidence = gps && validation?.accepted
            ? verifyLocationEvidence(nextEvidence, gps, gps.fixAt)
            : !preservePendingForNativeWorker
              ? failLocationEvidence(nextEvidence,
                  validation && !validation.accepted ? validation.reason : timelineData?.captureReason ?? "capture_interrupted", now)
              : nextEvidence;
        } else if (nextEvidence.status === "failed" && timelineData?.captureStatus === "pending" &&
            Math.abs(Date.parse(now) - Date.parse(transitionAt)) <= 30_000) {
          // A retry can stop after its timeline marker commits but before the
          // evidence sidecar is reopened. Reconcile that exact interrupted step.
          nextEvidence = { ...nextEvidence, status: "pending", reason: undefined, updatedAt: now };
        }
        if (nextEvidence !== existingEvidence.data) {
          await records.put({ ...existingEvidence, revision: existingEvidence.revision + 1,
            updatedAt: nextEvidence.updatedAt, data: nextEvidence });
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
      await records.put({ id: evidenceId, schemaVersion: 1, createdAt: now,
        updatedAt: evidence.updatedAt, source: "integration", revision: 1, data: evidence });
    };

    // A process can die after the purchase commits but before its separate GPS
    // placeholder is written. Reconcile from authoritative purchases so that
    // this narrow crash window cannot silently erase the required evidence state.
    for (const purchase of fuelPurchases) {
      const eventId = "fuel:" + purchase.id;
      const id = recordId(eventId);
      const existing = enrichmentRows.get(id);
      const existingEvidence = await records.get<LocationEvidenceRecordV1>(fuelEvidenceId(eventId));
      // Live purchases are recorded with source "web" or "android"; imports
      // are explicitly marked "import". The purchase source is the durable
      // intent marker for the crash window before the independent GPS sidecars
      // are created. Never infer a live evidence task for historical imports.
      if (!existing && !existingEvidence && purchase.source === "import") continue;
      const now = new Date(nowFn()).toISOString();
      const transitionAt = (purchase.data as { occurredAt?: string }).occurredAt ?? purchase.createdAt;
      if (existing) {
        let timelineData = existing.data;
        if (!timelineData.transitionAt) {
          timelineData = { ...timelineData, transitionAt,
            capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version };
          await writeNext(existing, timelineData, now);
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
      await records.put({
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
      const updatedAt = new Date(nowFn()).toISOString();
      const data: TimelineEnrichmentRecord = {
        ...row.data,
        status: "capture_unavailable",
        captureStatus: "unavailable",
        captureReason: "capture_interrupted",
        capturePolicyVersion: FUEL_LOCATION_CAPTURE_POLICY_V1.version,
      };
      await writeNext(row, data, updatedAt);
      const evidenceId = fuelEvidenceId(row.data.eventId);
      const evidenceRow = await records.get<LocationEvidenceRecordV1>(evidenceId);
      if (evidenceRow) assertFuelEvidenceIdentity(evidenceRow.data, row.data.eventId, row.data.transitionAt ?? "");
      if (evidenceRow?.data.status === "pending") {
        const failed = failLocationEvidence(evidenceRow.data, "capture_interrupted", updatedAt);
        await records.put({ ...evidenceRow, revision: evidenceRow.revision + 1,
          updatedAt: failed.updatedAt, data: failed });
      }
      recovered += 1;
    }
    return recovered;
  }
