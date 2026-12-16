import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import fixture from "../android/app/src/androidTest/assets/timeline-parity-events-v1.json";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import { exportBrowserSnapshot, restoreBrowserSnapshot, markBrowserRestoreVerified } from "../packages/storage-browser/src";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { TimelineProjectionService } from "../packages/features/timeline";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";
import { buildTimelineProjection } from "../packages/domain/src/timeline";

const events = fixture as unknown as DriverEvent[];

describe("PWA and Android Timeline application-boundary parity", () => {
  let unregisterVehicle: (() => void) | undefined;
  beforeEach(async () => {
    unregisterVehicle = registerVehicleBrowserBackupParticipant();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  afterEach(() => { unregisterVehicle?.(); unregisterVehicle = undefined; });

  it("projects business output from events persisted and read back through Dexie", async () => {
    // Repeated delivery uses the stable event identity and must not create another stored event.
    await browserDatabase.table("driverEvents").bulkPut([...events, events[0]]);
    const repository = new DexieDriverWorkflowRepository();
    const persisted = await repository.listEvents();
    expect(persisted).toHaveLength(events.length);
    const pwaResult = await new TimelineProjectionService(repository).project();
    expect(pwaResult.logicalShifts.map(shift => shift.anchorDate)).toEqual(["2026-11-04", "2026-11-05"]);
    expect(pwaResult.logicalShifts.map(shift => shift.metrics.passenger_trip_time)).toEqual([
      { status: "available", value: 10, unit: "minutes" },
      { status: "available", value: 20, unit: "minutes" },
    ]);
    expect(pwaResult.logicalShifts[0].metrics.completed_ride_count).toEqual({
      status: "available", value: 1, unit: "count",
    });
  });

  it("joins verified GPS sidecars into Timeline reads without mutating the immutable Work event", async () => {
    const source = { ...events[0] } as DriverEvent & { gps?: DriverEvent["gps"] };
    const gps = source.gps;
    delete source.gps;
    source.evidenceStatus = "pending";
    await browserDatabase.driverEvents.put(source);
    await browserDatabase.records.put({
      id: "location-evidence:driver_event:" + source.eventId,
      schemaVersion: 1,
      createdAt: source.committedAt,
      updatedAt: source.committedAt,
      source: "integration",
      revision: 2,
      data: {
        schemaVersion: 1,
        subjectType: "driver_event",
        subjectId: source.eventId,
        transitionAt: source.command.transitionAt,
        status: "verified",
        policyVersion: "gps-event-fix-v2",
        createdAt: source.committedAt,
        updatedAt: source.committedAt,
        attemptCount: 1,
        gps: gps ?? {
          latitude: 19.076,
          longitude: 72.8777,
          horizontalAccuracyM: 8,
          fixAt: source.command.transitionAt,
          provider: "browser-geolocation",
        },
      },
    });
    const repository = new DexieDriverWorkflowRepository();
    const result = await new TimelineProjectionService(repository).read();
    expect(result.events[0]).toMatchObject({
      eventId: source.eventId,
      evidenceStatus: "verified",
      gps: {
        latitude: 19.076,
        longitude: 72.8777,
        provider: "browser-geolocation",
      },
    });
    expect((await repository.listEvents()).find(event => event.eventId === source.eventId)?.gps).toBeUndefined();
  });

  it("preserves explicit unavailable states for Finance and Vehicle evidence after a real Dexie read", async () => {
    await browserDatabase.table("driverEvents").bulkPut(events);
    const result = await new TimelineProjectionService(new DexieDriverWorkflowRepository()).project();
    for (const shift of result.logicalShifts) {
      expect(shift.metrics.total_fare.status).toBe("unavailable");
      expect(shift.metrics.business_km.status).toBe("unavailable");
    }
  });
  it("rebuilds the same Timeline projection after snapshot restore and database restart", async () => {
    await browserDatabase.table("driverEvents").bulkPut(events);
    const beforeRestore = await new TimelineProjectionService(
      new DexieDriverWorkflowRepository(),
    ).project();

    const backup = await exportBrowserSnapshot("0.1.0");
    await browserDatabase.table("driverEvents").clear();
    expect(await browserDatabase.table("driverEvents").count()).toBe(0);

    const restored = await restoreBrowserSnapshot({
      data: backup.data,
      manifest: backup.manifest,
      confirmed: true,
    });

    browserDatabase.close();
    await browserDatabase.open();
    const afterRestoreAndRestart = await new TimelineProjectionService(
      new DexieDriverWorkflowRepository(),
    ).project();

    expect(afterRestoreAndRestart).toEqual(beforeRestore);
    expect(afterRestoreAndRestart.logicalShifts.map(shift => shift.id)).toEqual(
      beforeRestore.logicalShifts.map(shift => shift.id),
    );
    expect(afterRestoreAndRestart.logicalShifts.map(shift => shift.metrics)).toEqual(
      beforeRestore.logicalShifts.map(shift => shift.metrics),
    );

    await markBrowserRestoreVerified(restored.checkpointId);
  });


  it("emits the complete deterministic parity oracle from IndexedDB-backed ordinary, edge, and migrated legacy datasets", async () => {
    const repository = new DexieDriverWorkflowRepository();
    await browserDatabase.table("driverEvents").bulkPut(events);
    const normal = await new TimelineProjectionService(repository).project();
    await browserDatabase.table("driverEvents").clear();
    await browserDatabase.table("driverEvents").bulkPut(events.slice(0, 2));
    const edge = await new TimelineProjectionService(repository).project();
    await browserDatabase.table("driverEvents").clear();
    const legacy = [{ eventId: "event-legacy", kind: "trip_completed", committedAt: "2026-11-04T10:01:00Z", revision: 1 }];
    await browserDatabase.table("driverEvents").bulkPut(legacy as unknown as DriverEvent[]);
    const migratedLegacyRows = await browserDatabase.table("driverEvents").toArray();
    const migratedLegacy = buildTimelineProjection({ events: migratedLegacyRows as unknown as DriverEvent[] });

    const outputDirectory = join(process.cwd(), "android/app/src/androidTest/assets/generated");
    mkdirSync(outputDirectory, { recursive: true });
    writeFileSync(join(outputDirectory, "timeline-projection-parity-oracle-v1.json"), JSON.stringify({
      normal: JSON.stringify(normal),
      edge: JSON.stringify(edge),
      migratedLegacy: JSON.stringify(migratedLegacy),
    }));
    expect(normal.logicalShifts).toHaveLength(2);
    expect(edge.logicalShifts[0].metrics.shift_duration.status).toBe("pending");
    expect(edge.logicalShifts[0].metrics.passenger_trip_time.status).toBe("pending");
    expect(migratedLegacy.integrityIssues.map(issue => issue.code)).toContain("invalid_event");
  });

  it("rejects malformed persisted events before Timeline business projection", async () => {
    await browserDatabase.table("driverEvents").put({
      eventId: "malformed-event",
      command: {},
      committedAt: "not-an-instant",
      revision: 1,
    } as unknown as DriverEvent);
    await expect(new DexieDriverWorkflowRepository().listEvents()).rejects.toThrow();
  });
});
