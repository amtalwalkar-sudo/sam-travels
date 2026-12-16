import type { GpsFix } from "../../core/src/types";

export type LocationEvidenceSubjectType = "driver_event" | "fuel_entry";
export type LocationEvidenceStatus = "pending" | "verified" | "failed";

export type LocationEvidenceRecordV1 = Readonly<{
  schemaVersion: 1;
  subjectType: LocationEvidenceSubjectType;
  subjectId: string;
  transitionAt: string;
  status: LocationEvidenceStatus;
  policyVersion: "location-evidence.v1" | "gps-event-fix-v2";
  createdAt: string;
  updatedAt: string;
  /** Durable Driver-event provider acquisition budget; absent only in legacy snapshots. */
  attemptCount?: number;
  reason?: string;
  gps?: GpsFix;
}>;

export type LocationEvidenceValidation =
  | Readonly<{ accepted: true }>
  | Readonly<{ accepted: false; reason: "invalid_coordinates" | "invalid_accuracy" | "accuracy_exceeds_50m" | "invalid_provider" | "invalid_fix_timestamp" | "fix_from_future" | "fix_outside_30s_window" | "fix_outside_120s_window" }>;

export const LOCATION_EVIDENCE_POLICY_V1 = Object.freeze({
  version: "location-evidence.v1" as const,
  maxAccuracyMeters: 50,
  maxTimestampDeltaMs: 30_000,
});

/** New Driver-event evidence policy; Fuel purchase evidence remains on v1/30 seconds. */
export const DRIVER_GPS_MAX_ATTEMPTS = 12;
export const DRIVER_GPS_ATTEMPT_INTERVAL_MS = 10_000;
export const DRIVER_GPS_ATTEMPT_TIMEOUT_MS = 8_000;

export const DRIVER_EVENT_LOCATION_EVIDENCE_POLICY_V2 = Object.freeze({
  version: "gps-event-fix-v2" as const,
  maxAccuracyMeters: 50,
  maxTimestampDeltaMs: 120_000,
});

export function validateLocationEvidence(
  fix: GpsFix,
  transitionAt: string,
  nowMs = Date.now(),
  subjectType: LocationEvidenceSubjectType = "driver_event",
): LocationEvidenceValidation {
  if (!Number.isFinite(fix.latitude) || fix.latitude < -90 || fix.latitude > 90 ||
      !Number.isFinite(fix.longitude) || fix.longitude < -180 || fix.longitude > 180) {
    return { accepted: false, reason: "invalid_coordinates" };
  }
  if (!Number.isFinite(fix.horizontalAccuracyM) || fix.horizontalAccuracyM <= 0) {
    return { accepted: false, reason: "invalid_accuracy" };
  }
  const policy = subjectType === "driver_event"
    ? DRIVER_EVENT_LOCATION_EVIDENCE_POLICY_V2
    : LOCATION_EVIDENCE_POLICY_V1;
  if (fix.horizontalAccuracyM > policy.maxAccuracyMeters) {
    return { accepted: false, reason: "accuracy_exceeds_50m" };
  }
  if (typeof fix.provider !== "string" || !fix.provider.trim()) {
    return { accepted: false, reason: "invalid_provider" };
  }
  const transitionMs = Date.parse(transitionAt);
  const fixMs = Date.parse(fix.fixAt);
  if (!Number.isFinite(transitionMs) || !Number.isFinite(fixMs)) {
    return { accepted: false, reason: "invalid_fix_timestamp" };
  }
  if (fixMs > nowMs) return { accepted: false, reason: "fix_from_future" };
  if (Math.abs(nowMs - transitionMs) > policy.maxTimestampDeltaMs ||
      Math.abs(fixMs - transitionMs) > policy.maxTimestampDeltaMs) {
    return { accepted: false, reason: subjectType === "driver_event"
      ? "fix_outside_120s_window"
      : "fix_outside_30s_window" };
  }
  return { accepted: true };
}

export function createPendingLocationEvidence(
  subjectType: LocationEvidenceSubjectType,
  subjectId: string,
  transitionAt: string,
  now = new Date().toISOString(),
): LocationEvidenceRecordV1 {
  if (!subjectId.trim() || !Number.isFinite(Date.parse(transitionAt)) || !Number.isFinite(Date.parse(now))) {
    throw new Error("location_evidence_identity_invalid");
  }
  return {
    schemaVersion: 1,
    subjectType,
    subjectId,
    transitionAt,
    status: "pending",
    policyVersion: subjectType === "driver_event"
      ? DRIVER_EVENT_LOCATION_EVIDENCE_POLICY_V2.version
      : LOCATION_EVIDENCE_POLICY_V1.version,
    createdAt: now,
    updatedAt: now,
    ...(subjectType === "driver_event" ? { attemptCount: 0 } : {}),
  };
}

export function verifyLocationEvidence(
  pending: LocationEvidenceRecordV1,
  gps: GpsFix,
  now = new Date().toISOString(),
): LocationEvidenceRecordV1 {
  if (pending.status !== "pending") throw new Error("location_evidence_not_pending");
  const validation = validateLocationEvidence(gps, pending.transitionAt, Date.parse(now), pending.subjectType);
  if (!validation.accepted) throw new Error(validation.reason);
  return { ...pending, status: "verified", gps, updatedAt: now };
}

export function failLocationEvidence(
  pending: LocationEvidenceRecordV1,
  reason: string,
  now = new Date().toISOString(),
): LocationEvidenceRecordV1 {
  if (pending.status !== "pending") throw new Error("location_evidence_not_pending");
  if (!reason.trim() || !Number.isFinite(Date.parse(now))) throw new Error("location_evidence_failure_invalid");
  return { ...pending, status: "failed", reason, updatedAt: now };
}
