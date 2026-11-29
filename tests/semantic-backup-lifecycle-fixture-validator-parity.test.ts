import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { exportBrowserSnapshot } from "../packages/storage-browser/src";
import { toCanonicalBackupSnapshotV1, fromCanonicalBackupSnapshotV1 } from "../packages/storage-browser/src/canonical-backup-snapshot";
import { registerBusinessSettingsBrowserBackupParticipant } from "../apps/web/src/business-settings-backup";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import { registerDriverRecordsBrowserBackupParticipant } from "../apps/web/src/driver-records-backup";
import { registerFinanceBrowserBackupParticipant } from "../apps/web/src/finance-backup";
import { registerComplianceBrowserBackupParticipant } from "../apps/web/src/compliance-backup";
import { registerMaintenanceBrowserBackupParticipant } from "../apps/web/src/maintenance-backup";
import { registerBusinessExpensesBrowserBackupParticipant } from "../apps/web/src/business-expenses-backup";
import { registerPerformanceBrowserBackupParticipant } from "../apps/web/src/performance-backup";

const fixture = JSON.parse(readFileSync(
  new URL("../fixtures/semantic-backup-lifecycle-v1.json", import.meta.url), "utf8",
)) as any;

type SemanticWorkTransition = {
  id: string; type: string; at: string; workflowVersion?: number;
  tripContext?: Record<string, unknown>; driverContext?: Record<string, unknown>;
  odometer?: Record<string, unknown>;
};
function semanticWorkEventRecords(transitions: SemanticWorkTransition[]) {
  return transitions.map((transition, index) => ({
    eventId: transition.id,
    command: {
      schemaVersion: 1 as const,
      ...(transition.workflowVersion === 2 ? { workflowVersion: 2 as const } : {}),
      commandId: transition.id, eventId: transition.id, eventType: transition.type,
      originSurface: "pwa" as const, transitionAt: transition.at,
      expectedPriorState: transition.type === "shift_start" ? "idle" as const
        : transition.type === "trip_create" || transition.type === "trip_start" ? "shift_active" as const
        : transition.type === "start_ride" ? "going_to_pickup" as const : "trip_active" as const,
      expectedRevision: index, idempotencyKey: transition.id,
      ...(transition.tripContext ? { tripContext: transition.tripContext } : {}),
      ...(transition.driverContext ? { driverContext: transition.driverContext } : {}),
      ...(transition.odometer ? { odometer: transition.odometer } : {}),
    },
    gps: {
      latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
      fixAt: transition.at, provider: "semantic-backup-fixture",
    },
    committedAt: transition.at, revision: index + 1,
  }));
}

describe("shared semantic backup validator parity matrix", () => {
  let unregister: Array<() => void> = [];
  let exported: Awaited<ReturnType<typeof exportBrowserSnapshot>>;
  let canonical: ReturnType<typeof toCanonicalBackupSnapshotV1>;

  beforeEach(async () => {
    unregister = [
      registerBusinessSettingsBrowserBackupParticipant(),
      registerVehicleBrowserBackupParticipant(),
      registerDriverRecordsBrowserBackupParticipant(),
      registerFinanceBrowserBackupParticipant(),
      registerComplianceBrowserBackupParticipant(),
      registerMaintenanceBrowserBackupParticipant(),
      registerBusinessExpensesBrowserBackupParticipant(),
      registerPerformanceBrowserBackupParticipant(),
    ];
    await browserDatabase.delete();
    await browserDatabase.open();
    await browserDatabase.records.bulkPut(fixture.populatedGraph.records as never);
    const work = fixture.populatedGraph.work;
    await browserDatabase.driverEvents.bulkPut(semanticWorkEventRecords(work.committedTransitions) as never);
    const financial = work.tripFinancial;
    const endRide = work.committedTransitions.find((item: any) => item.type === "end_ride")!;
    const tripCreate = work.committedTransitions.find((item: any) => item.type === "trip_create")!;
    await browserDatabase.records.put({
      id: financial.recordId, schemaVersion: 1, createdAt: endRide.at, updatedAt: financial.submittedAt,
      source: "integration", revision: 2, createdBy: financial.author,
      data: { schemaVersion: 1, tripId: financial.tripId, kind: "completed_ride_financials", status: "submitted",
        endRideEventId: endRide.id, createdAt: endRide.at, tripContext: tripCreate.tripContext,
        ...financial.values, operationId: financial.operationId, submittedAt: financial.submittedAt },
    } as never);
    exported = await exportBrowserSnapshot("0.1.0");
    canonical = toCanonicalBackupSnapshotV1(exported.data, exported.manifest as never);
  });

  afterEach(async () => {
    unregister.reverse().forEach(dispose => dispose());
    unregister = [];
    await browserDatabase.delete();
  });

  it("accepts the shared populated graph before evaluating its negative cases", () => {
    expect(fromCanonicalBackupSnapshotV1(canonical, {
      applicationVersion: exported.manifest.applicationVersion,
      createdAt: exported.manifest.createdAt,
      businessTimezone: exported.manifest.businessTimezone,
    }).data.records.length).toBe(fixture.populatedGraph.recordCount + 1);
  });

  it("rejects every shared malformed, dangling, wrongly-owned and broken-lineage case", () => {
    const validateMutatedCanonical = (caseId: string, expectedError: string) => {
      const scenario = fixture.validatorMatrix.negativeCases.find((item: any) => item.id === caseId)!;
      const candidate = JSON.parse(JSON.stringify(canonical)) as typeof canonical;
      const target = candidate.records.find(item => item.id === scenario.recordId)!;
      if (scenario.mutation === "set_data_amountPaise_zero") {
        const payload = JSON.parse(target.json); payload.data.amountPaise = 0; target.json = JSON.stringify(payload);
      } else if (scenario.mutation === "set_data_vehicleId_missing") {
        const payload = JSON.parse(target.json); payload.data.vehicleId = "feature:vehicle:MISSINGVEHICLE001"; target.json = JSON.stringify(payload);
      } else if (scenario.mutation === "set_data_tripFinancialSourceId_missing") {
        const payload = JSON.parse(target.json); payload.data.tripFinancialSourceId = "work:trip-financial-obligation:MISSINGTRIP001"; target.json = JSON.stringify(payload);
      } else if (scenario.mutation === "set_participant_maintenance_records") {
        target.participantId = "maintenance-records";
      } else if (scenario.mutation === "set_headCorrectionId_missing") {
        const payload = JSON.parse(target.json); payload.data.headCorrectionId = "missing-correction"; target.json = JSON.stringify(payload);
      } else if (scenario.mutation === "set_record_revision_zero") {
        const payload = JSON.parse(target.json); payload.revision = 0; target.json = JSON.stringify(payload);
      } else if (scenario.mutation === "duplicate_record_identity") {
        candidate.records.push({ ...target });
      }
      expect(() => fromCanonicalBackupSnapshotV1(candidate, {
        applicationVersion: exported.manifest.applicationVersion,
        createdAt: exported.manifest.createdAt,
        businessTimezone: exported.manifest.businessTimezone,
      })).toThrow(expectedError);
    };
    validateMutatedCanonical("malformed-fuel-purchase", "fuel_purchase_invalid");
    validateMutatedCanonical("dangling-business-expense-vehicle", "business_expense_vehicle_not_found");
    validateMutatedCanonical("dangling-trip-financial-source", "business_expense_trip_financial_link_invalid");
    validateMutatedCanonical("wrong-feature-participant-owner", "backup_canonical_record_owner_mismatch");
    validateMutatedCanonical("invalid-maintenance-correction-head", "maintenance_correction_backup_head_invalid");
    validateMutatedCanonical("malformed-record-revision", "record_invalid_revision");
    validateMutatedCanonical("duplicate-record-identity", "backup_canonical_record_invalid");
  });
});
