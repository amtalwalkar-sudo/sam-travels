import type { GpsFix } from "../../core/src/types";
import type { DriverEvent } from "../../domain/src/driver-workflow";
import { assertDriverEventContract } from "../../domain/src/driver-workflow";
import { locationEvidenceWindowMs, verifyLocationEvidence, type LocationEvidenceRecordV1 } from "../../domain/src/location-evidence";
import { browserDatabase } from "./database";

const evidenceId = (eventId: string) => "location-evidence:driver_event:" + eventId;
function assertEvidenceIdentity(evidence: LocationEvidenceRecordV1, eventId: string, transitionAt?: string) {
  if (evidence.subjectType !== "driver_event" || evidence.subjectId !== eventId ||
      (transitionAt !== undefined && evidence.transitionAt !== transitionAt)) {
    throw new Error("location_evidence_identity_conflict");
  }
}

export class DexieDriverWorkflowEvidenceStore {
  async get(eventId: string): Promise<LocationEvidenceRecordV1 | undefined> {
    const row = await browserDatabase.records.get(evidenceId(eventId));
    if (!row) return undefined;
    const evidence = row.data as LocationEvidenceRecordV1;
    assertEvidenceIdentity(evidence, eventId);
    return evidence;
  }

  async listPending(): Promise<LocationEvidenceRecordV1[]> {
    const rows = await browserDatabase.records.where("id")
      .startsWith("location-evidence:driver_event:").toArray();
    return rows.map(row => row.data as LocationEvidenceRecordV1).filter(row => row.status === "pending");
  }

  async list(): Promise<LocationEvidenceRecordV1[]> {
    const rows = await browserDatabase.records.where("id")
      .startsWith("location-evidence:driver_event:").toArray();
    return rows.map(row => row.data as LocationEvidenceRecordV1);
  }

  async record(eventId: string, gps: GpsFix, now: string): Promise<void> {
    await browserDatabase.transaction("rw", browserDatabase.records, browserDatabase.driverEvents, async () => {
      const event = await browserDatabase.driverEvents.get(eventId) as DriverEvent | undefined;
      if (!event) throw new Error("driver_event_missing");
      assertDriverEventContract(event);
      const id = evidenceId(eventId);
      const row = await browserDatabase.records.get(id);
      if (!row) throw new Error("location_evidence_missing");
      const current = row.data as LocationEvidenceRecordV1;
      assertEvidenceIdentity(current, eventId, event.command.transitionAt);
      if (current.status !== "pending") return;
      const verified = verifyLocationEvidence(current, gps, now);
      await browserDatabase.records.put({ ...row, revision: row.revision + 1, updatedAt: now, data: verified });
    });
  }

  async fail(eventId: string, reason: string, now: string): Promise<void> {
    await browserDatabase.transaction("rw", browserDatabase.records, async () => {
      const id = evidenceId(eventId);
      const row = await browserDatabase.records.get(id);
      if (!row) throw new Error("location_evidence_missing");
      const current = row.data as LocationEvidenceRecordV1;
      assertEvidenceIdentity(current, eventId);
      if (current.status !== "pending") return;
      const failed = { ...current, status: "failed" as const, reason, updatedAt: now };
      await browserDatabase.records.put({ ...row, revision: row.revision + 1, updatedAt: now, data: failed });
    });
  }

  /** Atomically reserve one durable Driver-event acquisition before calling the location provider. */
  async claimAttempt(eventId: string, now = new Date().toISOString()): Promise<number | null> {
    return browserDatabase.transaction("rw", browserDatabase.records, async () => {
      const id = evidenceId(eventId);
      const row = await browserDatabase.records.get(id);
      if (!row) return null;
      const current = row.data as LocationEvidenceRecordV1;
      assertEvidenceIdentity(current, eventId);
      if (current.status !== "pending") return null;
      const nowMs = Date.parse(now), transitionMs = Date.parse(current.transitionAt);
      if (!Number.isFinite(nowMs) || !Number.isFinite(transitionMs) || Math.abs(nowMs - transitionMs) > locationEvidenceWindowMs(current.policyVersion)) {
        throw new Error("gps_recovery_window_expired");
      }
      const attempts = current.attemptCount ?? (current.policyVersion === "location-evidence.v1" ? 3 : 0);
      if (!Number.isSafeInteger(attempts) || attempts < 0) throw new Error("gps_acquisition_attempt_count_invalid");
      if (attempts >= 12) throw new Error("gps_acquisition_attempt_limit_reached");
      const next = { ...current, attemptCount: attempts + 1, updatedAt: now };
      await browserDatabase.records.put({ ...row, revision: row.revision + 1, updatedAt: now, data: next });
      return attempts + 1;
    });
  }

  async reactivate(eventId: string, now: string): Promise<LocationEvidenceRecordV1> {
    return browserDatabase.transaction("rw", browserDatabase.records, async () => {
      const id = evidenceId(eventId);
      const row = await browserDatabase.records.get(id);
      if (!row) throw new Error("location_evidence_missing");
      const current = row.data as LocationEvidenceRecordV1;
      assertEvidenceIdentity(current, eventId);
      if (current.status !== "failed") throw new Error("location_evidence_not_recoverable");
      const attempts = current.attemptCount ?? (current.policyVersion === "location-evidence.v1" ? 3 : 0);
      if (attempts >= 12) throw new Error("gps_acquisition_attempt_limit_reached");
      const nowMs = Date.parse(now), transitionMs = Date.parse(current.transitionAt);
      if (!Number.isFinite(nowMs) || !Number.isFinite(transitionMs) || Math.abs(nowMs - transitionMs) > locationEvidenceWindowMs(current.policyVersion)) {
        throw new Error("gps_recovery_window_expired");
      }
      const pending: LocationEvidenceRecordV1 = { ...current, status: "pending", reason: undefined, updatedAt: now };
      await browserDatabase.records.put({ ...row, revision: row.revision + 1, updatedAt: now, data: pending });
      return pending;
    });
  }
}
