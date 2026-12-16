import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { WorkDriverSelectionService } from "../packages/application/src/work-driver-selection-service";
import { createDriverCommandV2, DriverWorkflowService } from "../packages/features/work";
import { nextOperationalBoundaryAt } from "../packages/domain/src/driver-workflow";
import { submitCompletedTripFinancials } from "../packages/application/src/trip-financial-service";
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
      await repository.queueIntent({ command, status: "pending_location", createdAt: transitionAt, updatedAt: transitionAt });
      await repository.markNeedsAttention(item.id, "location_unavailable");
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "needs_attention", reason: "location_unavailable" });
      expect(await repository.listEvents()).toHaveLength(before.revision);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision);

      await browserDatabase.close();
      await browserDatabase.open();
      repository = new DexieDriverWorkflowRepository();
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "needs_attention", reason: "location_unavailable" });
      const failedRetry = await new DriverWorkflowService(repository, {
        capture: async () => { throw new Error("gps_permission_denied"); },
      }).retry(item.id);
      expect(failedRetry.status).toBe("recorded");
      expect(failedRetry.snapshot.revision).toBe(before.revision + 1);
      await vi.waitFor(async()=>{
        expect(await repository.getIntent(item.id)).toMatchObject({ status: "recorded" });
        expect(await repository.getGpsEvidence(item.id)).toMatchObject({ status: "failed", reason: "gps_permission_denied" });
      });
      expect(await repository.listEvents()).toHaveLength(before.revision + 1);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision + 1);
      await browserDatabase.close();
      await browserDatabase.open();
      repository = new DexieDriverWorkflowRepository();
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "recorded" });
      const service = new DriverWorkflowService(repository, { capture: async (at) => gpsAt(at) });
      const retried = await service.retry(item.id);
      expect(retried.status, item.id).toBe("recorded");
      expect(retried.snapshot.revision, item.id).toBe(before.revision + 1);
      await vi.waitFor(async()=>expect(await repository.getGpsEvidence(item.id)).toMatchObject({status:"verified"}));
      const event = (await repository.listEvents()).find(row => row.eventId === item.id);
      expect(event, item.id).toBeDefined();
      expect(event?.revision, item.id).toBe(before.revision + 1);
      expect(event?.command.eventType, item.id).toBe(item.type);
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "recorded" });
      expect(await repository.listEvents()).toHaveLength(before.revision + 1);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision + 1);
      if (item.type === "end_ride") {
        await submitCompletedTripFinancials(new DexieRecordRepository(), "web", "v2-retry-trip-create", { farePaise: 0 }, "v2-retry-fare");
      }
      expect(await browserDatabase.driverOutbox.get("driver-state:" + (before.revision + 1))).toMatchObject({
        eventId: item.id, revision: before.revision + 1, delivered: false,
        integrationId: "logbook.work-driver-events.v1", eventName: "work.driver-event-committed",
      });
    }

    expect(await repository.getSnapshot()).toMatchObject({ state: "idle", revision: 5 });
    expect(await repository.listEvents()).toHaveLength(5);
    expect(await browserDatabase.driverOutbox.count()).toBe(5);
  });

  it("reopens and retries V2 cancellation after trip creation without losing its financial obligation", async () => {
    const base = Date.now() - 8_000;
    const createdAt = new Date(base - 60_000).toISOString();
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:v2-cancel-retry-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-cancel-retry-driver", name: "Cancel Retry Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:v2-cancel-retry-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-cancel-retry-driver", assignments: [
          { assignmentId: "v2-cancel-retry-assignment", vehicleId: "feature:vehicle:MH01ZZ2345", assignedAt: createdAt },
        ] } },
      { id: "feature:vehicle:MH01ZZ2345", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, registrationNumber: "MH01ZZ2345", make: "Make",
          model: "Model", vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024, ownership: "Owned", lifecycleState: "active" } },
    ]);

    let repository = new DexieDriverWorkflowRepository();
    await new WorkDriverSelectionService(new DexieRecordRepository(), repository).selectDriver("v2-cancel-retry-driver");
    for (const [index, type] of (["shift_start", "trip_create", "cancel_ride"] as const).entries()) {
      const at = new Date(base + index * 1_000).toISOString();
      const before = await repository.getSnapshot();
      const odometer = type === "shift_start" ? { schemaVersion: 1 as const, readingKm: 2_000 } : undefined;
      const command = createDriverCommandV2(before, type, "pwa", "v2-cancel-retry-" + type, at, odometer);
      await repository.queueIntent({ command, status: "pending_location", createdAt: at, updatedAt: at });
      await repository.markNeedsAttention(command.eventId, "location_unavailable");
      expect(await repository.listEvents()).toHaveLength(before.revision);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision);

      await browserDatabase.close();
      await browserDatabase.open();
      repository = new DexieDriverWorkflowRepository();
      expect(await repository.getIntent(command.eventId)).toMatchObject({ status: "needs_attention", reason: "location_unavailable" });
      const failedRetry = await new DriverWorkflowService(repository, {
        capture: async () => { throw new Error("gps_permission_denied"); },
      }).retry(command.eventId);
      expect(failedRetry.status).toBe("recorded");
      expect(failedRetry.snapshot.revision).toBe(before.revision + 1);
      await vi.waitFor(async()=>{
        expect(await repository.getIntent(command.eventId)).toMatchObject({ status: "recorded" });
        expect(await repository.getGpsEvidence(command.eventId)).toMatchObject({ status: "failed", reason: "gps_permission_denied" });
      });
      expect(await repository.listEvents()).toHaveLength(before.revision + 1);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision + 1);
      await browserDatabase.close();
      await browserDatabase.open();
      repository = new DexieDriverWorkflowRepository();
      expect(await repository.getIntent(command.eventId)).toMatchObject({ status: "recorded" });
      const service = new DriverWorkflowService(repository, { capture: async (fixAt) => gpsAt(fixAt) });
      const retried = await service.retry(command.eventId);
      expect(retried.status, type).toBe("recorded");
      expect(retried.snapshot.revision, type).toBe(before.revision + 1);
      await vi.waitFor(async()=>expect(await repository.getGpsEvidence(command.eventId)).toMatchObject({status:"verified"}));
      expect(await repository.listEvents()).toHaveLength(before.revision + 1);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision + 1);
      const event = (await repository.listEvents()).find(row => row.eventId === command.eventId);
      expect(event?.command.eventType, type).toBe(type);
      expect(event?.revision, type).toBe(before.revision + 1);
      expect(await repository.getIntent(command.eventId)).toMatchObject({ status: "recorded" });
      expect(await browserDatabase.driverOutbox.get("driver-state:" + (before.revision + 1))).toMatchObject({
        eventId: command.eventId, revision: before.revision + 1, delivered: false,
        integrationId: "logbook.work-driver-events.v1", eventName: "work.driver-event-committed",
      });
    }

    expect(await repository.getSnapshot()).toMatchObject({ state: "shift_active", revision: 3 });
    const obligation = await browserDatabase.records.get("work:trip-financial-obligation:v2-cancel-retry-trip_create");
    expect(obligation?.data).toMatchObject({
      schemaVersion: 1, tripId: "v2-cancel-retry-trip_create", kind: "cancellation_fee",
      status: "pending", cancellationEventId: "v2-cancel-retry-cancel_ride",
    });
    expect(obligation?.data).toHaveProperty("tripContext");
  });

  it("reopens and retries V2 shift rotation with its distance projection and selected-driver lock", async () => {
    const createdAt = new Date(Date.now() - 120_000).toISOString();
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:v2-rotate-retry-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-rotate-retry-driver", name: "Rotate Retry Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:v2-rotate-retry-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-rotate-retry-driver", assignments: [
          { assignmentId: "v2-rotate-retry-assignment", vehicleId: "feature:vehicle:MH01ZZ3456", assignedAt: createdAt },
        ] } },
      { id: "feature:vehicle:MH01ZZ3456", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, registrationNumber: "MH01ZZ3456", make: "Make",
          model: "Model", vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024, ownership: "Owned", lifecycleState: "active" } },
    ]);
    let repository = new DexieDriverWorkflowRepository();
    const recordsRepository = new DexieRecordRepository();
    await new WorkDriverSelectionService(recordsRepository, repository).selectDriver("v2-rotate-retry-driver");
    const selected = await browserDatabase.records.get("work:selected-driver");
    expect(selected).toBeDefined();

    const transitionAt = new Date(Date.now() - 3_000).toISOString();
    const shiftStartedAt = new Date(Date.parse(transitionAt) - 24 * 60 * 60 * 1_000).toISOString();
    const boundaryAt = nextOperationalBoundaryAt(shiftStartedAt);
    const outgoingShiftId = "v2-rotate-retry-outgoing";
    await browserDatabase.records.put({
      ...selected!, revision: selected!.revision + 1, updatedAt: transitionAt,
      data: { ...(selected!.data as Record<string, unknown>), lockedShiftId: outgoingShiftId },
    });
    const snapshot = {
      schemaVersion: 1 as const, revision: 7, state: "shift_active" as const, shiftId: outgoingShiftId,
      shiftStartedAt: shiftStartedAt, shiftStartOdometerKm: 1_000, shiftStartPersonalKm: 0,
      lastConfirmedOdometerKm: 1_000,
      shiftContext: { schemaVersion: 1 as const, driverId: "v2-rotate-retry-driver", assignmentId: "v2-rotate-retry-assignment",
        vehicleId: "feature:vehicle:MH01ZZ3456", selectionRevision: 1, driverRevision: 1, vehicleRevision: 1, assignmentRevision: 1 },
    };
    await browserDatabase.driverState.put({ id: "driver-state", value: snapshot });
    const rotation = { schemaVersion: 1 as const, outgoingShiftId, outgoingShiftStartedAt: shiftStartedAt,
      outgoingStartOdometerKm: 1_000, boundaryAt };
    const command = createDriverCommandV2(snapshot, "shift_rotate", "pwa", "v2-rotate-retry-event", transitionAt,
      { schemaVersion: 1, readingKm: 1_100, businessKm: 100 }, rotation);
    await repository.queueIntent({ command, status: "pending_location", createdAt: transitionAt, updatedAt: transitionAt });
    await repository.markNeedsAttention(command.eventId, "location_unavailable");
    expect(await repository.listEvents()).toHaveLength(0);
    expect(await browserDatabase.driverOutbox.count()).toBe(0);

    await browserDatabase.close();
    await browserDatabase.open();
    repository = new DexieDriverWorkflowRepository();
    expect(await repository.getIntent(command.eventId)).toMatchObject({ status: "needs_attention", reason: "location_unavailable" });
    const failedRetry = await new DriverWorkflowService(repository, {
      capture: async () => { throw new Error("gps_permission_denied"); },
    }).retry(command.eventId);
    expect(failedRetry.status).toBe("recorded");
    expect(failedRetry.snapshot.revision).toBe(8);
    expect(await repository.getIntent(command.eventId)).toMatchObject({ status: "recorded" });
    expect(await repository.listEvents()).toHaveLength(1);
    expect(await browserDatabase.driverOutbox.count()).toBe(1);
    expect(await repository.getGpsEvidence(command.eventId)).toBeUndefined();
    await browserDatabase.close();
    await browserDatabase.open();
    repository = new DexieDriverWorkflowRepository();
    expect(await repository.getIntent(command.eventId)).toMatchObject({ status: "recorded" });
    const service = new DriverWorkflowService(repository, { capture: async (fixAt) => gpsAt(fixAt) });
    const retried = await service.retry(command.eventId);
    expect(retried.status).toBe("recorded");
    expect(retried.snapshot).toMatchObject({
      state: "shift_active", revision: 8, shiftId: command.eventId,
      shiftStartedAt: boundaryAt, shiftStartOdometerKm: 1_100, lastConfirmedOdometerKm: 1_100,
    });
    const event = (await repository.listEvents()).find(row => row.eventId === command.eventId);
    expect(event?.revision).toBe(8);
    expect(event?.command.eventType).toBe("shift_rotate");
    expect(await repository.getGpsEvidence(command.eventId)).toBeUndefined();
    expect(await repository.listEvents()).toHaveLength(1);
    expect(await browserDatabase.driverOutbox.count()).toBe(1);
    expect(await browserDatabase.driverOutbox.get("driver-state:8")).toMatchObject({
      eventId: command.eventId, revision: 8, delivered: false,
      integrationId: "logbook.work-driver-events.v1", eventName: "work.driver-event-committed",
    });
    const dailyId = "work:daily-business-km:" + encodeURIComponent("feature:vehicle:MH01ZZ3456") + ":" + new Date(Date.parse(shiftStartedAt) + 330 * 60_000 - 4 * 60 * 60_000).toISOString().slice(0, 10);
    const daily = await browserDatabase.records.get(dailyId);
    expect(daily?.data).toMatchObject({
      kind: "daily_business_kilometres", vehicleId: "feature:vehicle:MH01ZZ3456",
      entries: [{ shiftId: outgoingShiftId, shiftEndEventId: command.eventId, endOdometerKm: 1_100, businessKm: 100, allocationStatus: "allocated" }],
      totalBusinessKm: 100, unallocatedBusinessKm: 0,
    });
    const locked = await browserDatabase.records.get("work:selected-driver");
    expect(locked?.data).toMatchObject({ driverId: "v2-rotate-retry-driver", lockedShiftId: command.eventId });
  });


  it("resumes persisted core V2 commands after an IndexedDB restart", async () => {
    const base = Date.now() - 5_000;
    const createdAt = new Date(base - 60_000).toISOString();
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:v2-startup-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-startup-driver", name: "Startup Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:v2-startup-driver", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "v2-startup-driver", assignments: [
          { assignmentId: "v2-startup-assignment", vehicleId: "feature:vehicle:MH01ZZ4567", assignedAt: createdAt },
        ] } },
      { id: "feature:vehicle:MH01ZZ4567", schemaVersion: 1, createdAt, updatedAt: createdAt,
        source: "web", revision: 1, data: { schemaVersion: 1, registrationNumber: "MH01ZZ4567", make: "Make",
          model: "Model", vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024, ownership: "Owned", lifecycleState: "active" } },
    ]);

    let repository = new DexieDriverWorkflowRepository();
    await new WorkDriverSelectionService(new DexieRecordRepository(), repository).selectDriver("v2-startup-driver");
    const commands = [
      { type: "shift_start" as const, id: "v2-startup-shift-start", odometer: { schemaVersion: 1 as const, readingKm: 1000 } },
      { type: "trip_create" as const, id: "v2-startup-trip-create", odometer: undefined },
      { type: "start_ride" as const, id: "v2-startup-ride-start", odometer: undefined },
      { type: "end_ride" as const, id: "v2-startup-ride-end", odometer: undefined },
      { type: "shift_end" as const, id: "v2-startup-shift-end", odometer: { schemaVersion: 1 as const, readingKm: 1100, businessKm: 100 } },
    ];

    for (const [index, item] of commands.entries()) {
      const transitionAt = new Date(base + index * 1_000).toISOString();
      const before = await repository.getSnapshot();
      const command = createDriverCommandV2(before, item.type, "pwa", item.id, transitionAt, item.odometer);
      await repository.queueIntent({ command, status: "pending_location", createdAt: transitionAt, updatedAt: transitionAt });
      expect(await repository.getIntent(item.id)).toMatchObject({ status: "pending_location" });
      expect(await repository.listEvents()).toHaveLength(before.revision);
      expect(await browserDatabase.driverOutbox.count()).toBe(before.revision);

      // A new service instance and reopened IndexedDB model a PWA restart.
      await browserDatabase.close();
      await browserDatabase.open();
      repository = new DexieDriverWorkflowRepository();
      const resumedService = new DriverWorkflowService(repository, {
        capture: async (at) => gpsAt(at),
      });
      await resumedService.resumePendingBackground(item.id);
      await vi.waitFor(async()=>expect(await repository.getGpsEvidence(item.id)).toMatchObject({status:"verified"}));

      let recovered = await repository.getIntent(item.id);
      for (let attempt = 0; attempt < 100 && recovered?.status !== "recorded"; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 10));
        recovered = await repository.getIntent(item.id);
      }
      expect(recovered, item.id).toMatchObject({ status: "recorded" });
      const after = await repository.getSnapshot();
      expect(after.revision, item.id).toBe(before.revision + 1);
      expect(await repository.listEvents()).toHaveLength(before.revision + 1);
      expect((await repository.listEvents()).find(event => event.eventId === item.id)).toMatchObject({
        revision: before.revision + 1,
        command: { eventType: item.type },
      });
      if (item.type === "end_ride") {
        await submitCompletedTripFinancials(new DexieRecordRepository(), "web", "v2-startup-trip-create", { farePaise: 0 }, "v2-startup-fare");
      }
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