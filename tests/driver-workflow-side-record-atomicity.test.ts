import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { WorkDriverSelectionService } from "../packages/application/src/work-driver-selection-service";
import { createDriverCommandV2 } from "../packages/features/work";
import { createTripFinancialContinuationV1 } from "../packages/domain/src/trip-financial-continuation";
import type { GpsFix } from "../packages/core/src/types";

const at = "2026-11-10T10:00:00.000Z";
const gps: GpsFix = {
  latitude: 19.076,
  longitude: 72.8777,
  horizontalAccuracyM: 8,
  fixAt: at,
  provider: "browser-atomic-side-record-test",
};
const vehicleId = "feature:vehicle:MH01AB1234";
const driverId = "side-record-driver";
const assignmentId = "side-record-assignment";
const shiftId = "side-record-shift";
const tripContext = {
  schemaVersion: 1 as const,
  shiftId,
  driverId,
  assignmentId,
  vehicleId,
  operationalDate: "2026-11-10",
};
const shiftContextSnapshot = {
  schemaVersion: 1 as const,
  driverId,
  assignmentId,
  vehicleId,
  selectionRevision: 1,
  driverRevision: 1,
  vehicleRevision: 1,
  assignmentRevision: 1,
};

async function seedSelectedDriver(lockedShiftId?: string) {
  await browserDatabase.records.bulkPut([
    {
      id: "feature:driver-records:driver:" + driverId,
      schemaVersion: 1, createdAt: at, updatedAt: at, source: "web", revision: 1,
      data: { schemaVersion: 1, driverId, name: "Atomicity Driver", lifecycleState: "active" },
    },
    {
      id: "feature:driver-records:assignment:" + driverId,
      schemaVersion: 1, createdAt: at, updatedAt: at, source: "web", revision: 1,
      data: { schemaVersion: 1, driverId, assignments: [{ assignmentId, vehicleId, assignedAt: at }] },
    },
    {
      id: vehicleId,
      schemaVersion: 1, createdAt: at, updatedAt: at, source: "web", revision: 1,
      data: {
        schemaVersion: 1, registrationNumber: "MH01AB1234", make: "Make", model: "Model",
        vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024,
        ownership: "Owned", lifecycleState: "active",
      },
    },
  ]);
  const repository = new DexieDriverWorkflowRepository();
  await new WorkDriverSelectionService(new DexieRecordRepository(), repository).selectDriver(driverId);
  if (lockedShiftId) {
    const selected = await browserDatabase.records.get("work:selected-driver");
    if (!selected) throw new Error("selected_driver_missing");
    await browserDatabase.records.put({
      ...selected,
      revision: selected.revision + 1,
      data: { ...(selected.data as Record<string, unknown>), lockedShiftId },
    });
  }
  return repository;
}

async function assertFailedCommitSurvivesReopen(input: {
  eventId: string;
  sideRecordId: string;
  snapshot: Record<string, unknown>;
  sideRecordBefore?: unknown;
}) {
  const repository = new DexieDriverWorkflowRepository();
  expect(await repository.getSnapshot()).toMatchObject(input.snapshot);
  expect(await repository.listEvents()).toHaveLength(0);
  expect(await repository.getIntent(input.eventId)).toMatchObject({ status: "pending_location" });
  expect(await browserDatabase.driverOutbox.count()).toBe(0);
  if (input.sideRecordBefore !== undefined) {
    expect(await browserDatabase.records.get(input.sideRecordId)).toEqual(input.sideRecordBefore);
  } else {
    expect(await browserDatabase.records.get(input.sideRecordId)).toBeUndefined();
  }

  await browserDatabase.close();
  await browserDatabase.open();
  const reopened = new DexieDriverWorkflowRepository();
  expect(await reopened.getSnapshot()).toMatchObject(input.snapshot);
  expect(await reopened.listEvents()).toHaveLength(0);
  expect(await reopened.getIntent(input.eventId)).toMatchObject({ status: "pending_location" });
  expect(await browserDatabase.driverOutbox.count()).toBe(0);
  if (input.sideRecordBefore !== undefined) {
    expect(await browserDatabase.records.get(input.sideRecordId)).toEqual(input.sideRecordBefore);
  } else {
    expect(await browserDatabase.records.get(input.sideRecordId)).toBeUndefined();
  }
}

async function injectRecordPutFailure<T>(id: string, operation: () => Promise<T>) {
  const table = browserDatabase.records as unknown as {
    put: (...args: unknown[]) => Promise<unknown>;
  };
  const original = table.put;
  table.put = async (value: unknown) => {
    if ((value as { id?: string })?.id === id) throw new Error("injected_side_record_write_failure:" + id);
    return original.apply(table, [value]);
  };
  try {
    await expect(operation()).rejects.toThrow("injected_side_record_write_failure:" + id);
  } finally {
    table.put = original;
  }
}

describe("browser feature side-record transaction boundaries", () => {
  beforeEach(async () => {
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("rolls back the selected-driver lock when shift-start side-record persistence fails", async () => {
    const repository = await seedSelectedDriver();
    const eventId = "side-failure-shift-start";
    const command = createDriverCommandV2(
      await repository.getSnapshot(), "shift_start", "pwa", eventId, at,
      { schemaVersion: 1, readingKm: 45000 },
    );
    await repository.queueIntent({ command, status: "pending_location", createdAt: at, updatedAt: at });
    const selectedBefore = await browserDatabase.records.get("work:selected-driver");

    await injectRecordPutFailure("work:selected-driver", () =>
      repository.completeIntent(eventId, gps, "2026-11-10T10:00:01.000Z"),
    );

    await assertFailedCommitSurvivesReopen({
      eventId, sideRecordId: "work:selected-driver",
      snapshot: { state: "idle", revision: 0 },
      sideRecordBefore: selectedBefore,
    });
  });

  it("rolls back the completed-ride obligation when end-ride side-record persistence fails", async () => {
    const snapshot = {
      schemaVersion: 1 as const, revision: 4, state: "trip_active" as const,
      shiftId, shiftStartedAt: "2026-11-10T08:00:00.000Z",
      shiftStartOdometerKm: 45000, lastConfirmedOdometerKm: 45000,
      shiftContext: shiftContextSnapshot, activeTripId: "side-failure-completed-trip",
      tripContext,
    };
    await browserDatabase.driverState.put({ id: "driver-state", value: snapshot });
    const repository = new DexieDriverWorkflowRepository();
    const eventId = "side-failure-end-ride";
    const command = createDriverCommandV2(snapshot, "end_ride", "pwa", eventId, at);
    await repository.queueIntent({ command, status: "pending_location", createdAt: at, updatedAt: at });
    const obligationId = "work:trip-financial-obligation:side-failure-completed-trip";

    await injectRecordPutFailure(obligationId, () =>
      repository.completeIntent(eventId, gps, "2026-11-10T10:00:01.000Z"),
    );

    await assertFailedCommitSurvivesReopen({
      eventId, sideRecordId: obligationId,
      snapshot: { state: "trip_active", revision: 4, activeTripId: "side-failure-completed-trip" },
    });
  });

  it("rolls back the cancellation-fee obligation when cancel-ride side-record persistence fails", async () => {
    const snapshot = {
      schemaVersion: 1 as const, revision: 5, state: "going_to_pickup" as const,
      shiftId, shiftStartedAt: "2026-11-10T08:00:00.000Z",
      shiftStartOdometerKm: 45000, lastConfirmedOdometerKm: 45000,
      shiftContext: shiftContextSnapshot, activeTripId: "side-failure-cancelled-trip",
      tripContext,
    };
    await browserDatabase.driverState.put({ id: "driver-state", value: snapshot });
    const repository = new DexieDriverWorkflowRepository();
    const eventId = "side-failure-cancel-ride";
    const command = createDriverCommandV2(snapshot, "cancel_ride", "pwa", eventId, at);
    await repository.queueIntent({ command, status: "pending_location", createdAt: at, updatedAt: at });
    const obligationId = "work:trip-financial-obligation:side-failure-cancelled-trip";

    await injectRecordPutFailure(obligationId, () =>
      repository.completeIntent(eventId, gps, "2026-11-10T10:00:01.000Z"),
    );

    await assertFailedCommitSurvivesReopen({
      eventId, sideRecordId: obligationId,
      snapshot: { state: "going_to_pickup", revision: 5, activeTripId: "side-failure-cancelled-trip" },
    });
  });


  it("rolls back the trip-financial continuation claim when durable intent insertion fails", async () => {
    const snapshot = {
      schemaVersion: 1 as const, revision: 7, state: "shift_active" as const,
      shiftId, shiftStartedAt: "2026-11-10T08:00:00.000Z",
      shiftStartOdometerKm: 45000, lastConfirmedOdometerKm: 45000,
      shiftContext: shiftContextSnapshot,
    };
    await browserDatabase.driverState.put({ id: "driver-state", value: snapshot });
    const tripId = "continuation-claim-trip";
    const obligationId = "work:trip-financial-obligation:" + tripId;
    const continuationId = "work:trip-financial-continuation:" + tripId;
    await browserDatabase.records.bulkPut([
      {
        id: obligationId, schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "integration", revision: 1,
        data: { schemaVersion: 1, tripId, kind: "completed_ride_financials",
          status: "submitted", endRideEventId: "source-end-event" },
      },
      {
        id: continuationId, schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "integration", revision: 1,
        data: createTripFinancialContinuationV1({
          tripId, sourceKind: "completed_ride_financials", sourceEventId: "source-end-event", now: at,
        }),
      },
    ]);
    const repository = new DexieDriverWorkflowRepository();
    const eventId = "continuation-claim-attempt";
    const command = createDriverCommandV2(snapshot, "trip_create", "pwa", eventId, at);
    const nativeAdd = IDBObjectStore.prototype.add;
    let injected = false;
    IDBObjectStore.prototype.add = function(this: IDBObjectStore, value: any, key?: IDBValidKey) {
      if (!injected && this.name === "driverIntents" &&
          value?.command?.eventId === eventId) {
        injected = true;
        this.transaction.abort();
        throw new Error("injected_intent_insert_failure");
      }
      return nativeAdd.call(this, value, key);
    } as typeof IDBObjectStore.prototype.add;
    try {
      await expect(repository.queueIntent({
        command, status: "pending_location", createdAt: at, updatedAt: at,
      }, continuationId)).rejects.toThrow();
    } finally {
      IDBObjectStore.prototype.add = nativeAdd;
    }
    expect(injected).toBe(true);

    expect(await repository.getIntent(eventId)).toBeUndefined();
    expect(await browserDatabase.records.get(continuationId)).toMatchObject({
      revision: 1,
      data: { status: "pending" },
    });
    await browserDatabase.close();
    await browserDatabase.open();
    expect(await new DexieDriverWorkflowRepository().getIntent(eventId)).toBeUndefined();
    expect(await browserDatabase.records.get(continuationId)).toMatchObject({
      revision: 1,
      data: { status: "pending" },
    });
  });

  it("rolls back trip creation when continuation completion persistence fails", async () => {
    const snapshot = {
      schemaVersion: 1 as const, revision: 8, state: "shift_active" as const,
      shiftId, shiftStartedAt: "2026-11-10T08:00:00.000Z",
      shiftStartOdometerKm: 45000, lastConfirmedOdometerKm: 45000,
      shiftContext: shiftContextSnapshot,
    };
    await browserDatabase.driverState.put({ id: "driver-state", value: snapshot });
    const tripId = "continuation-completion-trip";
    const obligationId = "work:trip-financial-obligation:" + tripId;
    const continuationId = "work:trip-financial-continuation:" + tripId;
    await browserDatabase.records.bulkPut([
      {
        id: obligationId, schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "integration", revision: 1,
        data: { schemaVersion: 1, tripId, kind: "completed_ride_financials",
          status: "submitted", endRideEventId: "source-end-event-2" },
      },
      {
        id: continuationId, schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "integration", revision: 1,
        data: createTripFinancialContinuationV1({
          tripId, sourceKind: "completed_ride_financials", sourceEventId: "source-end-event-2", now: at,
        }),
      },
    ]);
    const repository = new DexieDriverWorkflowRepository();
    const eventId = "continuation-completion-attempt";
    const command = createDriverCommandV2(snapshot, "trip_create", "pwa", eventId, at);
    await repository.queueIntent({
      command, status: "pending_location", createdAt: at, updatedAt: at,
    }, continuationId);

    await injectRecordPutFailure(continuationId, () =>
      repository.completeIntent(eventId, gps, "2026-11-10T10:00:01.000Z"),
    );

    expect(await repository.getSnapshot()).toMatchObject({ state: "shift_active", revision: 8 });
    expect(await repository.listEvents()).toHaveLength(0);
    expect(await repository.getIntent(eventId)).toMatchObject({ status: "pending_location" });
    expect(await browserDatabase.driverOutbox.count()).toBe(0);
    expect(await browserDatabase.records.get(continuationId)).toMatchObject({
      revision: 2,
      data: { status: "attempting", attemptEventId: eventId },
    });
    await browserDatabase.close();
    await browserDatabase.open();
    const reopened = new DexieDriverWorkflowRepository();
    expect(await reopened.getSnapshot()).toMatchObject({ state: "shift_active", revision: 8 });
    expect(await reopened.listEvents()).toHaveLength(0);
    expect(await reopened.getIntent(eventId)).toMatchObject({ status: "pending_location" });
    expect(await browserDatabase.driverOutbox.count()).toBe(0);
    expect(await browserDatabase.records.get(continuationId)).toMatchObject({
      revision: 2,
      data: { status: "attempting", attemptEventId: eventId },
    });
  });

  it("rolls back the daily-distance projection when shift-end side-record persistence fails", async () => {
    const snapshot = {
      schemaVersion: 1 as const, revision: 6, state: "shift_active" as const,
      shiftId, shiftStartedAt: "2026-11-10T08:00:00.000Z",
      shiftStartOdometerKm: 45000, lastConfirmedOdometerKm: 45000,
      shiftContext: shiftContextSnapshot,
    };
    const repository = await seedSelectedDriver(shiftId);
    await browserDatabase.driverState.put({ id: "driver-state", value: snapshot });
    const eventId = "side-failure-shift-end";
    const command = createDriverCommandV2(
      snapshot, "shift_end", "pwa", eventId, at,
      { schemaVersion: 1, readingKm: 45100, businessKm: 100 },
    );
    await repository.queueIntent({ command, status: "pending_location", createdAt: at, updatedAt: at });
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":2026-11-10";

    await injectRecordPutFailure(dailyId, () =>
      repository.completeIntent(eventId, gps, "2026-11-10T10:00:01.000Z"),
    );

    await assertFailedCommitSurvivesReopen({
      eventId, sideRecordId: dailyId,
      snapshot: { state: "shift_active", revision: 6, shiftId },
    });
  });
});
