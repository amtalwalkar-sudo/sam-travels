import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { exportBrowserSnapshot } from "../packages/storage-browser/src";
import { toCanonicalBackupSnapshotV1 } from "../packages/storage-browser/src/canonical-backup-snapshot";
import { createEncryptedBackup } from "../packages/features/backup";
import { restoreBackupForCurrentRuntime } from "../apps/web/src/backup-runtime";
import fixture from "../fixtures/semantic-backup-lifecycle-v1.json";
import { registerBusinessSettingsBrowserBackupParticipant } from "../apps/web/src/business-settings-backup";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import { registerDriverRecordsBrowserBackupParticipant } from "../apps/web/src/driver-records-backup";
import { registerFinanceBrowserBackupParticipant } from "../apps/web/src/finance-backup";
import { registerComplianceBrowserBackupParticipant } from "../apps/web/src/compliance-backup";
import { registerMaintenanceBrowserBackupParticipant } from "../apps/web/src/maintenance-backup";
import { registerBusinessExpensesBrowserBackupParticipant } from "../apps/web/src/business-expenses-backup";
import { registerPerformanceBrowserBackupParticipant } from "../apps/web/src/performance-backup";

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

describe("authenticated invalid-reference encrypted restore", () => {
  let unregister: Array<() => void> = [];

  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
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
  });

  afterEach(async () => {
    unregister.reverse().forEach(dispose => dispose());
    unregister = [];
    browserDatabase.close();
    await browserDatabase.delete();
  });

  it("rejects a validly encrypted dangling Driver→Vehicle reference before checkpoint or replacement", async () => {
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
    const exported = await exportBrowserSnapshot("0.1.0");
    const canonical = toCanonicalBackupSnapshotV1(exported.data, exported.manifest as never);
    const invalid = JSON.parse(JSON.stringify(canonical)) as typeof canonical;
    const assignment = invalid.records.find(
      row => row.id === fixture.operatingConfiguration.currentPairing.assignmentHistoryRecordId,
    )!;
    const envelope = JSON.parse(assignment.json) as {
      data: { assignments: Array<{ vehicleId: string }> };
    };
    envelope.data.assignments[0].vehicleId = "feature:vehicle:MISSING";
    assignment.json = JSON.stringify(envelope);

    const recoveryKey = "AQIDBAUGBwgJCgsMDQ4PEBESExMUFRYXGBkaGxwdHh8=";
    const encrypted = await createEncryptedBackup({
      plaintext: new TextEncoder().encode(JSON.stringify(invalid)),
      manifest: {
        ...exported.manifest,
        recordCounts: { records: canonical.records.length },
      },
      mode: "recovery-key-only",
      recoveryKey,
    });
    await browserDatabase.records.put({
      id: "destination-only-sentinel",
      schemaVersion: 1,
      createdAt: exported.manifest.createdAt,
      updatedAt: exported.manifest.createdAt,
      source: "integration",
      revision: 1,
      data: { value: "must-survive-rejection" },
    });

    await expect(restoreBackupForCurrentRuntime({
      backup: encrypted.backup,
      secret: { recoveryKey },
      confirmed: true,
    })).rejects.toBeDefined();
    expect((await browserDatabase.records.get("destination-only-sentinel"))?.data)
      .toEqual({ value: "must-survive-rejection" });
    expect(await browserDatabase.table("backupCheckpoints").count()).toBe(0);

    const futureFormat = JSON.parse(JSON.stringify(canonical)) as typeof canonical;
    futureFormat.format = "sam-travels-canonical-snapshot-v99" as typeof canonical.format;
    const futureFormatPackage = await createEncryptedBackup({
      plaintext: new TextEncoder().encode(JSON.stringify(futureFormat)),
      manifest: { ...exported.manifest, recordCounts: { records: canonical.records.length } },
      mode: "recovery-key-only",
      recoveryKey,
    });
    await expect(restoreBackupForCurrentRuntime({
      backup: futureFormatPackage.backup, secret: { recoveryKey }, confirmed: true,
    })).rejects.toBeDefined();

    const futureSchema = JSON.parse(JSON.stringify(canonical)) as typeof canonical;
    futureSchema.schemaVersion = 2;
    const futureSchemaPackage = await createEncryptedBackup({
      plaintext: new TextEncoder().encode(JSON.stringify(futureSchema)),
      manifest: {
        ...exported.manifest,
        schemaVersion: 2,
        recordCounts: { records: canonical.records.length },
      },
      mode: "recovery-key-only",
      recoveryKey,
    });
    await expect(restoreBackupForCurrentRuntime({
      backup: futureSchemaPackage.backup, secret: { recoveryKey }, confirmed: true,
    })).rejects.toBeDefined();
    expect((await browserDatabase.records.get("destination-only-sentinel"))?.data)
      .toEqual({ value: "must-survive-rejection" });
    expect(await browserDatabase.table("backupCheckpoints").count()).toBe(0);
  });
});
