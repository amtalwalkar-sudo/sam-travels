import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import parity from "./fixtures/driver-workflow-parity-v1.json";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { WorkDriverSelectionService } from "../packages/application/src/work-driver-selection-service";
import { createDriverCommandV2, DriverWorkflowService } from "../packages/features/work";
import type { GpsFix } from "../packages/core/src/types";
import { NetworkGateway } from "../packages/core/src/network";

const gpsAt = (fixAt: string): GpsFix => ({
  latitude: 19.076,
  longitude: 72.8777,
  horizontalAccuracyM: 8,
  fixAt,
  provider: "browser-geolocation",
});

describe("shared driver workflow parity and interruption contract", () => {
  beforeEach(async () => {
    await browserDatabase.close();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("recovers a durable v2 ride-start intent after the browser database is reopened", async () => {
    const base = Date.now() - 20_000;
    const timestamp = new Date(base - 60_000).toISOString();
    await browserDatabase.records.bulkPut([
      {
        id: "feature:driver-records:driver:parity-driver", schemaVersion: 1,
        createdAt: timestamp, updatedAt: timestamp, source: "web", revision: 1,
        data: { schemaVersion: 1, driverId: "parity-driver", name: "Parity Driver", lifecycleState: "active" },
      },
      {
        id: "feature:driver-records:assignment:parity-driver", schemaVersion: 1,
        createdAt: timestamp, updatedAt: timestamp, source: "web", revision: 1,
        data: { schemaVersion: 1, driverId: "parity-driver", assignments: [{
          assignmentId: "parity-assignment", vehicleId: "feature:vehicle:MH01CD5678", assignedAt: timestamp,
        }] },
      },
      {
        id: "feature:vehicle:MH01CD5678", schemaVersion: 1,
        createdAt: timestamp, updatedAt: timestamp, source: "web", revision: 1,
        data: { schemaVersion: 1, registrationNumber: "MH01CD5678", make: "Make", model: "Model",
          vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024, ownership: "Owned",
          lifecycleState: "active" },
      },
    ]);

    let repository = new DexieDriverWorkflowRepository();
    const selection = new WorkDriverSelectionService(new DexieRecordRepository(), repository);
    const configuredVehicles = await new DexieRecordRepository().list();
    expect(configuredVehicles.filter(record => record.id.startsWith("feature:vehicle:"))).toHaveLength(1);
    await selection.selectDriver("parity-driver");
    expect(await selection.getSelectedDriver()).toEqual({ schemaVersion: 1, driverId: "parity-driver" });
    expect(configuredVehicles.filter(record => record.id.startsWith("feature:driver-records:driver:"))).toHaveLength(1);
    expect(configuredVehicles.filter(record => record.id.startsWith("feature:driver-records:assignment:"))).toHaveLength(1);
    expect(configuredVehicles.find(record => record.id === "feature:driver-records:assignment:parity-driver")?.data)
      .toMatchObject({ driverId: "parity-driver", assignments: [{ vehicleId: "feature:vehicle:MH01CD5678" }] });

    let service = new DriverWorkflowService(repository, {
      capture: async () => gpsAt(new Date().toISOString()),
    });
    const send = async (type: "shift_start" | "trip_create" | "end_ride" | "shift_end", id: string, offset: number) => {
      const at = new Date(base + offset).toISOString();
      const snapshot = await repository.getSnapshot();
      const odometer = type === "shift_start"
        ? { schemaVersion: 1 as const, readingKm: 1000 }
        : type === "shift_end"
          ? { schemaVersion: 1 as const, readingKm: (snapshot.shiftStartOdometerKm ?? 1000) + 100, businessKm: 100 }
          : undefined;
      const command = createDriverCommandV2(snapshot, type, "pwa", id, at, odometer);
      const result = await service.dispatch(command);
      expect(result.status).toBe("recorded");
      return result.snapshot;
    };

    const states: string[] = [];
    states.push((await send("shift_start", "parity-shift-start", 0)).state);
    states.push((await send("trip_create", "parity-trip-create", 1_000)).state);

    const pendingAt = new Date(base + 2_000).toISOString();
    const pendingCommand = createDriverCommandV2(
      await repository.getSnapshot(), "start_ride", "pwa", parity.interruptedEventId, pendingAt,
    );
    const pendingIntent = {
      command: pendingCommand, status: "pending_location" as const,
      createdAt: new Date(base + 2_000).toISOString(), updatedAt: new Date(base + 2_000).toISOString(),
    };
    await repository.queueIntent(pendingIntent);

    // A close/reopen models the durable boundary used by browser startup recovery.
    await browserDatabase.close();
    await browserDatabase.open();
    repository = new DexieDriverWorkflowRepository();
    const captureRecoveredFix = vi.fn(async (transitionAt: string) => gpsAt(transitionAt));
    service = new DriverWorkflowService(repository, { capture: captureRecoveredFix });
    expect(await repository.getIntent(parity.interruptedEventId)).toMatchObject({ status: "pending_location" });

    // Recovery commits the saved business action even though its original
    // evidence window has expired; it never replays the action or fabricates a fix.
    await service.resumePendingBackground(undefined, Date.parse(pendingAt) + 120_001);
    expect(await repository.getIntent(parity.interruptedEventId)).toMatchObject({ status: "recorded" });
    expect(captureRecoveredFix).not.toHaveBeenCalled();
    expect(await repository.getGpsEvidence(parity.interruptedEventId)).toMatchObject({
      status: "failed", reason: "gps_recovery_window_expired",
    });
    const recovered = await repository.getSnapshot();
    expect(recovered).toMatchObject({ state: "trip_active", revision: 3 });
    expect((await repository.listEvents()).filter(event => event.eventId === parity.interruptedEventId)).toHaveLength(1);
    states.push(recovered.state);

    states.push((await sendAfterRecovery(repository, service, "end_ride", "parity-ride-end", base + 3_000)).snapshot.state);
    states.push((await sendAfterRecovery(repository, service, "shift_end", "parity-shift-end", base + 4_000)).snapshot.state);

    expect(states).toEqual(parity.states);
    expect(await repository.getSnapshot()).toMatchObject({ state: "idle", revision: parity.finalRevision });
    expect(await repository.listEvents()).toHaveLength(parity.eventCount);
    expect(await browserDatabase.driverOutbox.count()).toBe(parity.outboxCount);
    expect(await repository.getIntent(parity.interruptedEventId)).toMatchObject({ status: "recorded" });
  });

  it("commits Work locally while the network provider is unavailable", async () => {
    const records = new DexieRecordRepository();
    const gateway = new NetworkGateway();
    const remoteOperation = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    await expect(gateway.run(remoteOperation)).rejects.toThrow("Failed to fetch");
    expect(remoteOperation).toHaveBeenCalledOnce();

    const repository = new DexieDriverWorkflowRepository();
    const at = new Date().toISOString();
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:offline-driver", schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "offline-driver",
          name: "Offline Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:offline-driver", schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "offline-driver", assignments: [{
          assignmentId: "offline-assignment", vehicleId: "feature:vehicle:MH01XY1234", assignedAt: at,
        }] } },
      { id: "feature:vehicle:MH01XY1234", schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "web", revision: 1, data: { schemaVersion: 1, registrationNumber: "MH01XY1234",
          make: "Make", model: "Model", vehicleType: "Sedan", fuelType: "Petrol",
          yearOfManufacture: 2024, ownership: "Owned", lifecycleState: "active" } },
    ]);
    await new WorkDriverSelectionService(records, repository).selectDriver("offline-driver");
    const command = createDriverCommandV2(
      await repository.getSnapshot(), "shift_start", "pwa", "offline-shift-start", at,
      { schemaVersion: 1, readingKm: 1200 },
    );
    const service = new DriverWorkflowService(repository, { capture: async transitionAt => gpsAt(transitionAt) });
    const result = await service.dispatch(command);

    expect(result.status).toBe("recorded");
    expect(await repository.getSnapshot()).toMatchObject({ state: "shift_active", revision: 1 });
    expect(await repository.listEvents()).toHaveLength(1);
    expect(await browserDatabase.driverOutbox.count()).toBe(1);
  });

  it("allocates the inter-shift odometer gap to personal distance using the shared fixture", async () => {
    const fixture = parity.personalDistance;
    const firstDate = "2026-11-08";
    const secondDate = "2026-11-09";
    const at = (date: string, time: string) => date + "T" + time + ":00.000Z";
    const records = new DexieRecordRepository();
    const repository = new DexieDriverWorkflowRepository();
    const driverId = "personal-distance-driver";
    const vehicleId = "feature:vehicle:MH01PD1234";
    const createdAt = at(firstDate, "00:00");
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:" + driverId, schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId, name: "Distance Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:" + driverId, schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId, assignments: [{
          assignmentId: "personal-distance-assignment", vehicleId, assignedAt: createdAt,
        }] } },
      { id: vehicleId, schemaVersion: 1, createdAt, updatedAt: createdAt, source: "web", revision: 1,
        data: { schemaVersion: 1, registrationNumber: "MH01PD1234", make: "Make", model: "Model",
          vehicleType: "Sedan", fuelType: "CNG", yearOfManufacture: 2024, ownership: "Owned", lifecycleState: "active" } },
    ]);
    await new WorkDriverSelectionService(records, repository).selectDriver(driverId);
    const service = new DriverWorkflowService(repository, { capture: async fixAt => gpsAt(fixAt) });
    const commit = async (type: "shift_start" | "shift_end", id: string, timestamp: string,
      odometer: { schemaVersion: 1; readingKm: number; businessKm?: number; previousConfirmedKm?: number; personalKm?: number }) => {
      const command = createDriverCommandV2(await repository.getSnapshot(), type, "pwa", id, timestamp, odometer);
      const result = await service.dispatch(command);
      expect(result.status).toBe("recorded");
    };

    await commit("shift_start", "personal-first-start", at(firstDate, "10:00"),
      { schemaVersion: 1, readingKm: fixture.firstShiftStartOdometerKm });
    await commit("shift_end", "personal-first-end", at(firstDate, "11:00"),
      { schemaVersion: 1, readingKm: fixture.previousShiftEndOdometerKm, businessKm: fixture.currentShiftBusinessKm });
    await commit("shift_start", "personal-second-start", at(secondDate, "10:00"),
      { schemaVersion: 1, readingKm: fixture.nextShiftStartOdometerKm,
        previousConfirmedKm: fixture.previousShiftEndOdometerKm, personalKm: fixture.personalKm });
    await commit("shift_end", "personal-second-end", at(secondDate, "11:00"),
      { schemaVersion: 1, readingKm: fixture.nextShiftStartOdometerKm, businessKm: fixture.secondShiftBusinessKm });

    const rows = await browserDatabase.records.toArray();
    const first = rows.find(row => row.id === "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + firstDate);
    const second = rows.find(row => row.id === "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + secondDate);
    expect(first?.data).toMatchObject({ totalBusinessKm: fixture.currentShiftBusinessKm, unallocatedBusinessKm: 0 });
    expect(second?.data).toMatchObject({ totalBusinessKm: fixture.secondShiftBusinessKm, unallocatedBusinessKm: 0 });
    const secondEntry = (second?.data as { entries: Array<{ personalKm: number; businessKm: number }> }).entries[0];
    expect(secondEntry).toMatchObject({ personalKm: fixture.personalKm, businessKm: fixture.secondShiftBusinessKm });
    expect(fixture.currentShiftBusinessKm + fixture.secondShiftBusinessKm).toBe(fixture.expectedTotalBusinessKm);
  });

  it("requires 04:00 rotation before new trip creation or manual shift end after restart", async () => {
    const beforeBoundary = "2026-11-08T22:29:59.000Z";
    const atBoundary = "2026-11-08T22:30:00.000Z";
    const timestamp = "2026-11-08T00:00:00.000Z";
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:boundary-driver", schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp, source: "web", revision: 1,
        data: { schemaVersion: 1, driverId: "boundary-driver", name: "Boundary Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:boundary-driver", schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp, source: "web", revision: 1,
        data: { schemaVersion: 1, driverId: "boundary-driver", assignments: [{ assignmentId: "boundary-assignment", vehicleId: "feature:vehicle:MH01EF9012", assignedAt: timestamp }] } },
      { id: "feature:vehicle:MH01EF9012", schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp, source: "web", revision: 1,
        data: { schemaVersion: 1, registrationNumber: "MH01EF9012", make: "Make", model: "Model", vehicleType: "Sedan", fuelType: "Petrol",
          yearOfManufacture: 2024, ownership: "Owned", lifecycleState: "active" } },
    ]);
    let repository = new DexieDriverWorkflowRepository();
    await new WorkDriverSelectionService(new DexieRecordRepository(), repository).selectDriver("boundary-driver");
    const commit = async (
      type: "shift_start" | "shift_rotate" | "trip_create" | "start_ride" | "end_ride" | "shift_end",
      id: string, at: string,
      rotation?: { schemaVersion: 1; outgoingShiftId: string; outgoingShiftStartedAt: string; outgoingStartOdometerKm: number; boundaryAt: string },
    ) => {
      const snapshot = await repository.getSnapshot();
      const odometer = type === "shift_start"
        ? { schemaVersion: 1 as const, readingKm: 1000 }
        : type === "shift_rotate"
          ? { schemaVersion: 1 as const, readingKm: 1100, businessKm: 100 }
          : type === "shift_end"
            ? { schemaVersion: 1 as const, readingKm: (snapshot.shiftStartOdometerKm ?? 1100) + 100, businessKm: 100 }
            : undefined;
      const command = createDriverCommandV2(snapshot, type, "pwa", id, at, odometer, rotation);
      await repository.queueIntent({ command, status: "pending_location", createdAt: at, updatedAt: at });
      return repository.completeIntent(id, type === "shift_rotate" ? undefined : gpsAt(at), at);
    };
    await commit("shift_start", "boundary-shift-start", beforeBoundary);
    await browserDatabase.close();
    await browserDatabase.open();
    repository = new DexieDriverWorkflowRepository();

    const dueSnapshot = await repository.getSnapshot();
    const rotation = {
      schemaVersion: 1 as const,
      outgoingShiftId: dueSnapshot.shiftId!,
      outgoingShiftStartedAt: dueSnapshot.shiftStartedAt!,
      outgoingStartOdometerKm: dueSnapshot.shiftStartOdometerKm!,
      boundaryAt: atBoundary,
    };
    const prematureTrip = createDriverCommandV2(dueSnapshot, "trip_create", "pwa", "boundary-premature-trip", atBoundary);
    await expect(repository.queueIntent({
      command: prematureTrip, status: "pending_location", createdAt: atBoundary, updatedAt: atBoundary,
    })).rejects.toThrow("operational_boundary_confirmation_required");
    const prematureEnd = createDriverCommandV2(dueSnapshot, "shift_end", "pwa", "boundary-premature-end", atBoundary,
      { schemaVersion: 1, readingKm: 1100, businessKm: 100 });
    await expect(repository.queueIntent({
      command: prematureEnd, status: "pending_location", createdAt: atBoundary, updatedAt: atBoundary,
    })).rejects.toThrow("operational_boundary_confirmation_required");
    expect(await repository.listEvents()).toHaveLength(1);
    expect(await repository.getSnapshot()).toMatchObject({ state: "shift_active", revision: 1 });

    await commit("shift_rotate", "boundary-shift-rotate", atBoundary, rotation);
    const trip = await commit("trip_create", "boundary-trip-create", "2026-11-08T22:30:01.000Z");
    expect(trip.tripContext?.operationalDate).toBe("2026-11-09");
    expect(trip.state).toBe("going_to_pickup");
    await commit("start_ride", "boundary-ride-start", "2026-11-08T22:30:02.000Z");
    await commit("end_ride", "boundary-ride-end", "2026-11-08T22:30:03.000Z");
    const ended = await commit("shift_end", "boundary-shift-end", "2026-11-08T22:30:04.000Z");
    expect(ended.state).toBe("idle");
    expect(ended.revision).toBe(6);
    const dailyRows=(await browserDatabase.records.toArray()).filter(row=>row.id.startsWith("work:daily-business-km:"));
    const outgoingDay=dailyRows.find(row=>row.id.endsWith(":2026-11-08"));
    const incomingDay=dailyRows.find(row=>row.id.endsWith(":2026-11-09"));
    expect(outgoingDay?.data).toMatchObject({kind:"daily_business_kilometres",totalBusinessKm:100,unallocatedBusinessKm:0});
    expect((outgoingDay?.data as {entries:Array<{shiftId:string;shiftEndedAt:string;allocationStatus:string}>}).entries[0])
      .toMatchObject({shiftId:"boundary-shift-start",shiftEndedAt:atBoundary,allocationStatus:"allocated"});
    expect(incomingDay?.data).toMatchObject({kind:"daily_business_kilometres",totalBusinessKm:100,unallocatedBusinessKm:0});
    expect((incomingDay?.data as {entries:Array<{shiftId:string;allocationStatus:string}>}).entries[0])
      .toMatchObject({shiftId:"boundary-shift-rotate",allocationStatus:"allocated"});
  });
});

async function sendAfterRecovery(
  repository: DexieDriverWorkflowRepository,
  service: DriverWorkflowService,
  type: "end_ride" | "shift_end",
  id: string,
  atMs: number,
) {
  const at = new Date(atMs).toISOString();
  const snapshot = await repository.getSnapshot();
  const odometer = type === "shift_end"
    ? { schemaVersion: 1 as const, readingKm: (snapshot.shiftStartOdometerKm ?? 1000) + 100, businessKm: 100 }
    : undefined;
  const command = createDriverCommandV2(snapshot, type, "pwa", id, at, odometer);
  return service.dispatch(command);
}
