import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import { exportBrowserSnapshot, restoreBrowserSnapshot } from "../packages/storage-browser/src";

describe("GPS evidence backup and restore", () => {
  let unregisterVehicle: (() => void) | undefined;
  beforeEach(async () => {
    unregisterVehicle = registerVehicleBrowserBackupParticipant();
    await browserDatabase.delete();
    await browserDatabase.open();
  });
  afterEach(() => { unregisterVehicle?.(); unregisterVehicle = undefined; });

  it("preserves pending driver and Fuel GPS evidence across backup and restore", async () => {
    const timestamp = "2026-12-08T10:00:00.000Z";
    await browserDatabase.records.bulkPut([
      {
        id: "location-evidence:driver_event:driver-event-1", schemaVersion: 1,
        createdAt: timestamp, updatedAt: timestamp, source: "integration", revision: 1,
        data: { schemaVersion: 1, subjectType: "driver_event", subjectId: "driver-event-1",
          transitionAt: timestamp, status: "pending", policyVersion: "gps-event-fix-v2", attemptCount: 7,
          createdAt: timestamp, updatedAt: timestamp },
      },
      {
        id: "location-evidence:fuel_entry:fuel:feature:business-expenses:fuel:fuel-event-1", schemaVersion: 1,
        createdAt: timestamp, updatedAt: timestamp, source: "integration", revision: 1,
        data: { schemaVersion: 1, subjectType: "fuel_entry",
          subjectId: "fuel:feature:business-expenses:fuel:fuel-event-1", transitionAt: timestamp,
          status: "pending", policyVersion: "location-evidence.v1",
          createdAt: timestamp, updatedAt: timestamp },
      },
      {
        id: "timeline-enrichment:fuel:feature:business-expenses:fuel:fuel-event-1", schemaVersion: 1,
        createdAt: timestamp, updatedAt: timestamp, source: "integration", revision: 1,
        data: { eventId: "fuel:feature:business-expenses:fuel:fuel-event-1", status: "capture_pending",
          transitionAt: timestamp, captureStatus: "pending", capturePolicyVersion: "location-evidence.v1" },
      },
    ]);
    const snapshot = await exportBrowserSnapshot("0.1.0");
    await browserDatabase.records.clear();
    await restoreBrowserSnapshot({ data: snapshot.data, manifest: snapshot.manifest, confirmed: true });
    expect((await browserDatabase.records.get("location-evidence:driver_event:driver-event-1"))?.data)
      .toMatchObject({ status: "pending", subjectId: "driver-event-1", policyVersion: "gps-event-fix-v2", attemptCount: 7 });
    expect((await browserDatabase.records.get("timeline-enrichment:fuel:feature:business-expenses:fuel:fuel-event-1"))?.data)
      .toMatchObject({ status: "capture_pending", captureStatus: "pending", transitionAt: timestamp });
    const restoredFuelEvidence = (await browserDatabase.records.get("location-evidence:fuel_entry:fuel:feature:business-expenses:fuel:fuel-event-1"))?.data;
    expect(restoredFuelEvidence)
      .toMatchObject({ subjectType: "fuel_entry", status: "pending", transitionAt: timestamp, policyVersion: "location-evidence.v1" });
    expect(restoredFuelEvidence).not.toHaveProperty("attemptCount");
  });

});
