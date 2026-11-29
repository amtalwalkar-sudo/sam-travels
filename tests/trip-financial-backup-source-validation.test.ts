import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieRecordRepository, exportBrowserSnapshot, restoreBrowserSnapshot } from "../packages/storage-browser/src";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import { TripFinancialCorrectionServiceV1 } from "../packages/application/src/trip-financial-correction-service";
import type { CompletedTripFinancialObligation } from "../packages/application/src/trip-financial-service";

const at = (minute: number) => `2026-11-08T10:${String(minute).padStart(2, "0")}:00.000Z`;
const tripContext = {
  schemaVersion: 1 as const, shiftId: "shift-a", driverId: "driver-a",
  assignmentId: "assignment-a", vehicleId: "feature:vehicle:MH01AB1234",
  operationalDate: "2026-11-08",
};
const gpsAt = (fixAt: string) => ({
  latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
  fixAt, provider: "trip-financial-backup-test",
});
function event(id: string, revision: number, eventType: "trip_create" | "start_ride" | "end_ride" | "cancel_ride") {
  const transitionAt = at(9 + revision);
  return {
    eventId: id,
    command: {
      schemaVersion: 1 as const, workflowVersion: 2 as const,
      commandId: id, eventId: id, eventType, originSurface: "pwa" as const,
      transitionAt, expectedPriorState: eventType === "trip_create" ? "shift_active" as const
        : eventType === "start_ride" ? "going_to_pickup" as const : "trip_active" as const,
      expectedRevision: revision - 1, idempotencyKey: id,
      ...(eventType === "trip_create" ? { tripContext } : {}),
    },
    gps: gpsAt(transitionAt), committedAt: transitionAt, revision,
  };
}

describe("trip financial backup source reconciliation", () => {
  let unregisterVehicle: (() => void) | undefined;
  beforeEach(async () => {
    unregisterVehicle = registerVehicleBrowserBackupParticipant();
    await browserDatabase.delete();
    await browserDatabase.open();
  });
  afterEach(() => { unregisterVehicle?.(); unregisterVehicle = undefined; });

  async function seed(endRideEventId: string) {
    await browserDatabase.driverEvents.bulkPut([
      event("trip-a", 1, "trip_create"),
      event("start-a", 2, "start_ride"),
      event("end-a", 3, "end_ride"),
    ]);
    const createdAt = at(12);
    await browserDatabase.records.put({
      id: "work:trip-financial-obligation:trip-a", schemaVersion: 1,
      createdAt, updatedAt: createdAt, source: "web", revision: 1,
      data: {
        schemaVersion: 1, tripId: "trip-a", kind: "completed_ride_financials",
        status: "pending", endRideEventId, createdAt, tripContext,
      },
    });
  }

  it("accepts a v2 financial obligation linked to its completed trip and terminal event", async () => {
    await seed("end-a");
    const snapshot = await exportBrowserSnapshot("0.1.0");
    expect(snapshot.data.driverEvents).toHaveLength(3);
  });

  it("reconciles separate completed and cancelled trips in one monotonically revisioned event stream", async () => {
    await seed("end-a");
    await browserDatabase.driverEvents.bulkPut([
      event("trip-b", 4, "trip_create"),
      event("cancel-b", 5, "cancel_ride"),
    ]);
    const createdAt = at(15);
    await browserDatabase.records.put({
      id: "work:trip-financial-obligation:trip-b", schemaVersion: 1,
      createdAt, updatedAt: createdAt, source: "web", revision: 1,
      data: {
        schemaVersion: 1, tripId: "trip-b", kind: "cancellation_fee",
        status: "submitted", cancellationEventId: "cancel-b", createdAt, tripContext,
      },
    });

    const snapshot = await exportBrowserSnapshot("0.1.0");
    expect(snapshot.data.driverEvents).toHaveLength(5);
  });

  it("rejects a financial obligation linked to the wrong lifecycle event", async () => {
    await seed("start-a");
    await expect(exportBrowserSnapshot("0.1.0"))
      .rejects.toThrow("backup_trip_financial_source_mismatch:work:trip-financial-obligation:trip-a");
  });

  it("round-trips a submitted trip fact and its append-only correction chain", async () => {
    await seed("end-a");
    const id = "work:trip-financial-obligation:trip-a";
    const pending = await browserDatabase.records.get(id);
    if (!pending) throw new Error("trip_financial_obligation_missing");
    const submittedAt = at(13);
    await browserDatabase.records.put({
      ...pending,
      revision: 2,
      updatedAt: submittedAt,
      createdBy: { personId: "driver-a", role: "driver" },
      data: {
        ...(pending.data as Record<string, unknown>),
        status: "submitted",
        farePaise: 10000,
        tollPaise: 500,
        tollPayer: "driver",
        parkingPaise: 0,
        parkingPayer: "customer",
        operationId: "trip-submit-1",
        submittedAt,
      },
    });

    const records = new DexieRecordRepository();
    const corrections = new TripFinancialCorrectionServiceV1(records, {
      currentActor: async () => ({ role: "driver", actorId: "driver-a" }),
    }, "web", () => at(14));
    await corrections.submit({
      correctionId: "trip-fare-correction-1",
      targetRecordId: id,
      expectedTargetRevision: 2,
      expectedChainRevision: 0,
      fieldPath: "farePaise",
      afterValue: 12500,
      reason: "Verified against the original trip receipt",
      businessEffectiveDate: "2026-11-08",
    });

    const snapshot = await exportBrowserSnapshot("0.1.0");
    await browserDatabase.records.clear();
    await browserDatabase.driverEvents.clear();
    await restoreBrowserSnapshot({
      data: snapshot.data, manifest: snapshot.manifest as never, confirmed: true,
    });

    const restored = await records.get<CompletedTripFinancialObligation>(id);
    if (!restored) throw new Error("restored_trip_financial_obligation_missing");
    const restoredCorrections = new TripFinancialCorrectionServiceV1(records, {
      currentActor: async () => ({ role: "driver", actorId: "driver-a" }),
    });
    const projection = await restoredCorrections.project(restored);
    expect(restored.data).toMatchObject({
      status: "submitted", farePaise: 10000, endRideEventId: "end-a", tripContext,
    });
    expect(projection.data).toMatchObject({ farePaise: 12500, tripContext, endRideEventId: "end-a" });
    expect(projection.correctionChainRevision).toBe(1);
    expect(projection.correctionRefs).toEqual([{
      sourceId: "historical-correction:trip-fare-correction-1", revision: 1, chainRevision: 1,
    }]);
  });
});
