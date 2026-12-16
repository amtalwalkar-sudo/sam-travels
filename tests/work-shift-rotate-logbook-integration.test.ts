import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";
import { createApplicationRuntimeRegistry } from "../packages/application/src/runtime-registry";
import { LOGBOOK_FEATURE_EXTENSION } from "../packages/features/logbook";
import { createDriverCommandV2, WorkApplicationCoordinatorV1 } from "../packages/features/work";
import { submitCompletedTripFinancials } from "../packages/application/src/trip-financial-service";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { WorkDriverSelectionService } from "../packages/application/src/work-driver-selection-service";
import { OperatingConfigurationServiceV1 } from "../packages/application/src/operating-configuration-service";
import { MaintenanceService } from "../packages/application/src/maintenance-service";
import { VehicleService } from "../packages/application/src/vehicle-service";
import {
  assertMaintenanceRecordV1,
  calculateMaintenanceVisitTotal,
  maintenanceBusinessDateFromInstant,
} from "../packages/features/maintenance";
import { assertVehicleRecordV1 } from "../packages/features/vehicle";

const at = "2026-11-10T04:05:00.000Z";
const event: DriverEvent = {
  eventId: "rotate-1",
  revision: 3,
  committedAt: "2026-11-10T04:05:01.000Z",
  command: {
    schemaVersion: 1,
    workflowVersion: 2,
    commandId: "rotate-1",
    eventId: "rotate-1",
    eventType: "shift_rotate",
    originSurface: "native_overlay",
    transitionAt: at,
    expectedPriorState: "shift_active",
    expectedRevision: 2,
    idempotencyKey: "rotate-1",
    rotation: {
      schemaVersion: 1,
      outgoingShiftId: "shift-1",
      outgoingShiftStartedAt: "2026-11-09T20:00:00.000Z",
      outgoingStartOdometerKm: 45000,
      boundaryAt: "2026-11-10T04:00:00.000Z",
    },
  },
};

const dailyDistance: RecordEnvelope<unknown> = {
  id: "work:daily-business-km:2026-11-10",
  schemaVersion: 1,
  createdAt: at,
  updatedAt: at,
  revision: 2,
  source: "integration",
  data: {
    schemaVersion: 1,
    kind: "daily_business_kilometres",
    vehicleId: "feature:vehicle:MH01AB1234",
    operationalDate: "2026-11-10",
    entries: [{
      shiftId: "shift-1",
      shiftEndEventId: "rotate-1",
      businessKm: 200,
      allocationStatus: "allocated",
    }],
    totalBusinessKm: 200,
    unallocatedBusinessKm: 0,
  },
};

describe("production Work shift-rotation integration", () => {


  it("replays the real Dexie outbox through Maintenance and Log Book once after an acknowledgement loss", async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
    const vehicleId = "feature:vehicle:MH01AB1234";
    const driverId = "dexie-coordinator-driver";
    const assignmentId = "dexie-coordinator-assignment";
    const shiftId = "dexie-coordinator-shift";
    const rotationEventId = "dexie-coordinator-shift-rotate";
    const startedAt = "2026-11-08T20:00:00.000Z";
    const boundaryAt = "2026-11-08T22:30:00.000Z";
    const sourceCreatedAt = "2026-11-08T19:00:00.000Z";
    const operationalDate = "2026-11-08";
    const encodedVehicleId = encodeURIComponent(vehicleId);

    try {
      await browserDatabase.records.bulkPut([
        {
          id: `feature:driver-records:driver:${driverId}`, schemaVersion: 1,
          createdAt: sourceCreatedAt, updatedAt: sourceCreatedAt, source: "web", revision: 1,
          data: { schemaVersion: 1, driverId, name: "Coordinator Driver", lifecycleState: "active" },
        },
        {
          id: `feature:driver-records:assignment:${driverId}`, schemaVersion: 1,
          createdAt: sourceCreatedAt, updatedAt: sourceCreatedAt, source: "web", revision: 1,
          data: { schemaVersion: 1, driverId, assignments: [{ assignmentId, vehicleId, assignedAt: sourceCreatedAt }] },
        },
        {
          id: vehicleId, schemaVersion: 1, createdAt: sourceCreatedAt, updatedAt: sourceCreatedAt,
          source: "web", revision: 1,
          data: {
            schemaVersion: 1, registrationNumber: "MH01AB1234", make: "Make", model: "Model",
            vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024,
            ownership: "Owned", lifecycleState: "active",
          },
        },
      ]);
      const records = new DexieRecordRepository();
      const baseRepository = new DexieDriverWorkflowRepository();
      await new WorkDriverSelectionService(records, baseRepository, () => sourceCreatedAt).selectDriver(driverId);
      const selected = await records.get<Record<string, unknown>>("work:selected-driver");
      expect(selected).toBeDefined();
      await records.put({
        ...selected!,
        revision: selected!.revision + 1,
        updatedAt: sourceCreatedAt,
        data: { ...(selected!.data as Record<string, unknown>), lockedShiftId: shiftId },
      });
      await browserDatabase.driverState.put({
        id: "driver-state",
        value: {
          schemaVersion: 1, revision: 0, state: "shift_active", shiftId, shiftStartedAt: startedAt,
          shiftStartOdometerKm: 45_000, lastConfirmedOdometerKm: 45_000, shiftStartPersonalKm: 0,
          shiftContext: {
            schemaVersion: 1, driverId, assignmentId, vehicleId,
            selectionRevision: selected!.revision + 1, driverRevision: 1, vehicleRevision: 1, assignmentRevision: 1,
          },
        },
      });

      let failFirstRotationAcknowledgement = true;
      let rotationAcknowledgementAttempted = false;
      const repository = new Proxy(baseRepository, {
        get(target, property) {
          if (property === "markEventDelivered") {
            return async (eventId: string) => {
              if (eventId === rotationEventId) {
                rotationAcknowledgementAttempted = true;
                if (failFirstRotationAcknowledgement) {
                  failFirstRotationAcknowledgement = false;
                  throw new Error("simulated_process_interruption_before_outbox_ack");
                }
              }
              return target.markEventDelivered(eventId);
            };
          }
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }) as DexieDriverWorkflowRepository;

      const vehicles = new VehicleService(records, assertVehicleRecordV1);
      const operatingConfiguration = new OperatingConfigurationServiceV1(records);
      const maintenanceService = new MaintenanceService(
        records, assertMaintenanceRecordV1, vehicles,
        calculateMaintenanceVisitTotal, maintenanceBusinessDateFromInstant,
        undefined, operatingConfiguration,
      );
      let maintenanceCalls = 0;
      const maintenance = {
        accrueDailyBusinessKilometres: async (input: Parameters<MaintenanceService["accrueDailyBusinessKilometres"]>[0]) => {
          maintenanceCalls += 1;
          return maintenanceService.accrueDailyBusinessKilometres(input);
        },
      };
      const runtime = createApplicationRuntimeRegistry({ extensions: [LOGBOOK_FEATURE_EXTENSION] });
      const coordinator = new WorkApplicationCoordinatorV1({ runtime, records, maintenance, source: "web" });
      const at = (seconds: number) => new Date(Date.parse(boundaryAt) + seconds * 1_000).toISOString();
      const gpsAt = (fixAt: string) => ({
        latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt, provider: "dexie-coordinator-test",
      });
      const commit = async (
        eventType: "trip_create" | "start_ride" | "end_ride" | "shift_rotate",
        eventId: string,
        transitionAt: string,
        odometer?: { schemaVersion: 1; readingKm: number; businessKm?: number },
        rotation?: { schemaVersion: 1; outgoingShiftId: string; outgoingShiftStartedAt: string; outgoingStartOdometerKm: number; boundaryAt: string },
      ) => {
        const snapshot = await baseRepository.getSnapshot();
        const command = createDriverCommandV2(snapshot, eventType, "pwa", eventId, transitionAt, odometer, rotation);
        await baseRepository.queueIntent({
          command, status: "pending_location", createdAt: transitionAt, updatedAt: transitionAt,
        });
        await baseRepository.completeIntent(
          eventId, eventType === "shift_rotate" ? undefined : gpsAt(transitionAt),
          new Date(Date.parse(transitionAt) + 1_000).toISOString(),
        );
      };

      await commit("trip_create", "dexie-trip-create", at(60));
      await commit("start_ride", "dexie-ride-start", at(90));
      const active = await baseRepository.getSnapshot();
      const blockedRotation = createDriverCommandV2(
        active, "shift_rotate", "pwa", "dexie-rotation-blocked", at(120),
        { schemaVersion: 1, readingKm: 45_100, businessKm: 100 },
        { schemaVersion: 1, outgoingShiftId: shiftId, outgoingShiftStartedAt: startedAt,
          outgoingStartOdometerKm: 45_000, boundaryAt },
      );
      await expect(baseRepository.queueIntent({
        command: blockedRotation, status: "pending_location", createdAt: at(120), updatedAt: at(120),
      })).rejects.toThrow("shift_rotation_during_active_trip");
      expect(await baseRepository.getIntent("dexie-rotation-blocked")).toBeUndefined();

      await commit("end_ride", "dexie-ride-end", at(150));
      await submitCompletedTripFinancials(records, "web", "dexie-trip-create", { farePaise: 0 }, "dexie-trip-fare");
      await commit(
        "shift_rotate", rotationEventId, at(180),
        { schemaVersion: 1, readingKm: 45_100, businessKm: 100 },
        { schemaVersion: 1, outgoingShiftId: shiftId, outgoingShiftStartedAt: startedAt,
          outgoingStartOdometerKm: 45_000, boundaryAt },
      );

      expect(await baseRepository.getGpsEvidence(rotationEventId)).toBeUndefined();
      expect(await baseRepository.getGpsEvidence(rotationEventId)).toBeUndefined();
      const dailyId = `work:daily-business-km:${encodedVehicleId}:${operationalDate}`;
      const dailyBeforeReplay = await records.get<Record<string, unknown>>(dailyId);
      expect(dailyBeforeReplay?.data).toMatchObject({
        kind: "daily_business_kilometres", sourceEventContractVersion: 1, vehicleId, operationalDate,
        totalBusinessKm: 100, unallocatedBusinessKm: 0,
        entries: [expect.objectContaining({
          shiftId, shiftEndEventId: rotationEventId, shiftStartedAt: startedAt, shiftEndedAt: boundaryAt,
          startOdometerKm: 45_000, endOdometerKm: 45_100, businessKm: 100, personalKm: 0, allocationStatus: "allocated",
        })],
      });
      const committedEvents = await baseRepository.listEvents();
      expect(committedEvents.map(event => [event.eventId, event.command.workflowVersion, event.command.eventType]))
        .toEqual([
          ["dexie-trip-create", 2, "trip_create"],
          ["dexie-ride-start", 2, "start_ride"],
          ["dexie-ride-end", 2, "end_ride"],
          [rotationEventId, 2, "shift_rotate"],
        ]);
      const service = coordinator.createWorkflow(repository, { capture: async () => gpsAt(at(181)) });
      const undeliveredBeforeReplay = await baseRepository.listUndeliveredEvents();
      expect(undeliveredBeforeReplay.map(item => [item.eventId, item.command.workflowVersion, item.command.eventType]))
        .toEqual([
          ["dexie-trip-create", 2, "trip_create"],
          ["dexie-ride-start", 2, "start_ride"],
          ["dexie-ride-end", 2, "end_ride"],
          [rotationEventId, 2, "shift_rotate"],
        ]);
      expect(await records.get(`integration-receipt:logbook.work-driver-events.v1:${rotationEventId}`)).toBeUndefined();
      expect(await service.replayCommittedEvents()).toEqual({ delivered: 3, pending: 1 });
      expect((await baseRepository.getSnapshot()).state).toBe("shift_active");
      expect(rotationAcknowledgementAttempted).toBe(true);
      expect(maintenanceCalls).toBe(1);
      const accrualId = `feature:maintenance:daily-accrual:${encodedVehicleId}:${operationalDate}`;
      const receiptId = `integration-receipt:logbook.work-driver-events.v1:${rotationEventId}`;
      const firstAccrual = await records.get<Record<string, unknown>>(accrualId);
      const firstReceipt = await records.get<Record<string, unknown>>(receiptId);
      expect(firstAccrual?.data).toMatchObject({
        kind: "daily_accrual", businessKm: 100, personalKm: 0,
        ratePaisePerKm: 250, amountPaise: 25_000, dailyBusinessKmRecordId: dailyId,
      });
      expect(firstReceipt).toBeDefined();
      expect((await browserDatabase.driverOutbox.get("driver-state:4"))?.delivered).toBe(false);

      // Simulate the producer acknowledgement being lost after the durable consumer
      // receipt and both consumer effects have committed.
      expect(await service.replayCommittedEvents()).toEqual({ delivered: 1, pending: 0 });
      expect(maintenanceCalls).toBe(1);
      expect((await records.get<Record<string, unknown>>(accrualId))?.revision).toBe(firstAccrual?.revision);
      expect((await records.get<Record<string, unknown>>(receiptId))?.revision).toBe(firstReceipt?.revision);
      expect((await browserDatabase.driverOutbox.get("driver-state:4"))?.delivered).toBe(true);
    } finally {
      await browserDatabase.delete();
    }
  });

  it("accrues Maintenance once, dispatches Log Book, and recovers a lost outbox acknowledgement", async () => {
    const receipts = new Map<string, RecordEnvelope<unknown>>();
    const records = {
      get: async <T>(id: string) => receipts.get(id) as RecordEnvelope<T> | undefined,
      compareAndSet: async <T>(id: string, expected: number | null, next: RecordEnvelope<T>) => {
        const current = receipts.get(id);
        if ((current?.revision ?? null) !== expected) return false;
        receipts.set(id, next as RecordEnvelope<unknown>);
        return true;
      },
      list: async <T>() => [dailyDistance, ...receipts.values()] as RecordEnvelope<T>[],
    };

    let acknowledged = false;
    let failFirstAcknowledgement = true;
    let logBookProjectionRefreshes = 0;
    const repository = {
      listEvents: async () => {
        logBookProjectionRefreshes += 1;
        return [event];
      },
      listUndeliveredEvents: async () => acknowledged ? [] : [event],
      markEventDelivered: async () => {
        if (failFirstAcknowledgement) {
          failFirstAcknowledgement = false;
          throw new Error("simulated_process_interruption_before_outbox_ack");
        }
        acknowledged = true;
      },
    };

    const maintenanceCalls: Array<{ vehicleId: string; operationalDate: string; source: string }> = [];
    const runtime = createApplicationRuntimeRegistry({ extensions: [LOGBOOK_FEATURE_EXTENSION] });
    const coordinator = new WorkApplicationCoordinatorV1({
      runtime,
      records: records as never,
      maintenance: {
        accrueDailyBusinessKilometres: async (input: { vehicleId: string; operationalDate: string; source: string }) => {
          maintenanceCalls.push(input);
          return {} as never;
        },
      } as never,
      source: "web",
    });
    const service = coordinator.createWorkflow(repository as never, {} as never);

    expect(await service.replayCommittedEvents()).toEqual({ delivered: 0, pending: 1 });
    expect(maintenanceCalls).toEqual([{
      vehicleId: "feature:vehicle:MH01AB1234",
      operationalDate: "2026-11-10",
      source: "web",
    }]);
    expect(logBookProjectionRefreshes).toBe(1);
    expect(acknowledged).toBe(false);

    // The consumer receipt is durable even though the producer could not ack.
    // Replaying the same event must finish the ack without repeating either effect.
    expect(await service.replayCommittedEvents()).toEqual({ delivered: 1, pending: 0 });
    expect(maintenanceCalls).toHaveLength(1);
    expect(logBookProjectionRefreshes).toBe(1);
    expect(acknowledged).toBe(true);
  });

  it("serializes simultaneous production outbox replays before Maintenance and Log Book effects", async () => {
    const values = new Map<string, RecordEnvelope<unknown>>();
    let acknowledged = false;
    let acknowledgementCalls = 0;
    let maintenanceCalls = 0;
    let logBookProjectionRefreshes = 0;
    const records = {
      get: async <T>(id: string) => values.get(id) as RecordEnvelope<T> | undefined,
      compareAndSet: async <T>(id: string, expected: number | null, next: RecordEnvelope<T>) => {
        const current = values.get(id);
        if ((current?.revision ?? null) !== expected) return false;
        values.set(id, next as RecordEnvelope<unknown>);
        return true;
      },
      list: async <T>() => [dailyDistance, ...values.values()] as RecordEnvelope<T>[],
    };
    const repository = {
      listEvents: async () => {
        logBookProjectionRefreshes += 1;
        return [event];
      },
      listUndeliveredEvents: async () => acknowledged ? [] : [event],
      markEventDelivered: async () => {
        acknowledgementCalls += 1;
        acknowledged = true;
      },
    };
    const runtime = createApplicationRuntimeRegistry({ extensions: [LOGBOOK_FEATURE_EXTENSION] });
    const coordinator = new WorkApplicationCoordinatorV1({
      runtime,
      records: records as never,
      maintenance: {
        accrueDailyBusinessKilometres: async () => {
          maintenanceCalls += 1;
          return {} as never;
        },
      } as never,
      source: "web",
    });
    const service = coordinator.createWorkflow(repository as never, {} as never);

    await Promise.all([
      service.replayCommittedEvents(),
      service.replayCommittedEvents(),
    ]);

    expect(maintenanceCalls).toBe(1);
    expect(logBookProjectionRefreshes).toBe(1);
    expect(acknowledgementCalls).toBe(1);
    expect(acknowledged).toBe(true);
    expect([...values.values()].map(value => value.data)).toContainEqual(
      expect.objectContaining({ status: "completed", eventId: event.eventId }),
    );
  });

});