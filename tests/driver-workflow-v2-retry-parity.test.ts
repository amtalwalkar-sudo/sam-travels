import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { WorkDriverSelectionService } from "../packages/application/src/work-driver-selection-service";
import { createDriverCommandV2, DriverWorkflowService } from "../packages/features/work";
import type { GpsFix } from "../packages/core/src/types";

const gpsAt = (fixAt: string): GpsFix => ({
  latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt, provider: "browser-geolocation",
});

describe("V2 durable needs-attention retry parity", () => {
  beforeEach(async () => {
    await browserDatabase.close();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("reopens and retries each core V2 lifecycle command without partial commits", async () => {
    const base = Date.now() - 5_000;
    const createdAt = new Date(base - 60_000).toISOString();
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:v2-retry-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-retry-driver", name: "Retry Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:v2-retry-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-retry-driver", assignments: [
          { assignmentId: "v2-retry-assignment", vehicleId: "feature:vehicle:MH01ZZ1234", assignedAt: createdAt },
        ] } },
      { id: "feature:vehicle:MH01ZZ1234", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, registrationNumber: "MH01ZZ1234", make: "Make",
          model: "Model", vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024, ownership: "Owned", lifecycleState: "active" } },
    ]);

    let repository = new DexieDriverWorkflowRepository();
    await new WorkDriverSelectionService(new DexieRecordRepository(), repository).selectDriver("v2-retry-driver");
    let service = new DriverWorkflowService(repository, {
      capture: async () => { throw new Error("location_unavailable"); },
    });
    const commands = [
      { type: "shift_start" as const, id: "v2-retry-shift-start", offset: 0, odometer: { schemaVersion: 1 as const, readingKm: 1000 } },
      { type: "trip_create" as const, id: "v2-retry-trip-create", offset: 1_000, odometer: undefined },
      { type: "start_ride" as const, id: "v2-retry-ride-start", offset: 2_000, odometer: undefined },
      { type: "end_ride" as const, id: "v2-retry-ride-end", offset: 3_000, odometer: undefined },
      { type: "shift_end" as const, id: "v2-retry-shift-end", offset: 4_000, odometer: { schemaVersion: 1 as const, readingKm: 1100, businessKm: 100 } },
    ];

    for (const item of commands) {
      const transitionAt = new Date(base + item.offset).toISOString();
      const before = await repository.getSnapshot();
      const command = createDriverCommandV2(before, item.type, "pwa", item.id, transitionAt, item.odometer);
      const failed = await service.dispatch(command);
      expect(failed.status, item.id).toBe("needs_attention");
      expect(failed.reason, item.id).toBe("location_unavailable");
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "needs_attention", reason: "location_unavailable" });
      expect(await repository.listEvents()).toHaveLength(before.revision);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision);

      await browserDatabase.close();
      await browserDatabase.open();
      repository = new DexieDriverWorkflowRepository();
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "needs_attention", reason: "location_unavailable" });
      service = new DriverWorkflowService(repository, { capture: async (at) => gpsAt(at) });
      const retried = await service.retry(item.id);
      expect(retried.status, item.id).toBe("recorded");
      expect(retried.snapshot.revision, item.id).toBe(before.revision + 1);
      const event = (await repository.listEvents()).find(row => row.eventId === item.id);
      expect(event, item.id).toBeDefined();
      expect(event?.revision, item.id).toBe(before.revision + 1);
      expect(event?.command.eventType, item.id).toBe(item.type);
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "recorded" });
      expect(await browserDatabase.driverOutbox.get("driver-state:" + (before.revision + 1))).toMatchObject({
        eventId: item.id, revision: before.revision + 1, delivered: false,
        integrationId: "logbook.work-driver-events.v1", eventName: "work.driver-event-committed",
      });
    }

    expect(await repository.getSnapshot()).toMatchObject({ state: "idle", revision: 5 });
    expect(await repository.listEvents()).toHaveLength(5);
    expect(await browserDatabase.driverOutbox.count()).toBe(5);
  });
});
