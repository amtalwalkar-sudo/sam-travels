import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { createDriverCommandV2 } from "../packages/application/src/driver-workflow-service";
import { isOperationalBoundaryPending, nextOperationalBoundaryAt } from "../packages/domain/src/driver-workflow";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";

describe("04:00 operational boundary resume and confirmation", () => {
  afterEach(async () => {
    await browserDatabase.delete();
  });

  it("retains the old shift across downtime, then commits one confirmed rotation after reopen", async () => {
    await browserDatabase.delete();
    await browserDatabase.open();

    const shiftId = "resume-boundary-shift";
    const eventId = "resume-boundary-confirmed-rotation";
    const driverId = "resume-boundary-driver";
    const assignmentId = "resume-boundary-assignment";
    const vehicleId = "feature:vehicle:MH01AB1234";
    const shiftStartedAt = "2026-11-08T20:00:00.000Z";
    const boundaryAt = "2026-11-08T22:30:00.000Z";
    const resumedAt = "2026-11-08T22:45:00.000Z";

    await browserDatabase.records.put({
      id: "work:selected-driver",
      schemaVersion: 1,
      createdAt: shiftStartedAt,
      updatedAt: shiftStartedAt,
      source: "integration",
      revision: 2,
      data: { schemaVersion: 1, driverId, lockedShiftId: shiftId },
    });
    await browserDatabase.driverState.put({
      id: "driver-state",
      value: {
        schemaVersion: 1,
        revision: 7,
        state: "shift_active",
        shiftId,
        shiftStartedAt,
        shiftStartOdometerKm: 45_000,
        shiftStartPersonalKm: 0,
        lastConfirmedOdometerKm: 45_000,
        shiftContext: {
          schemaVersion: 1,
          driverId,
          assignmentId,
          vehicleId,
          selectionRevision: 2,
          driverRevision: 1,
          vehicleRevision: 1,
          assignmentRevision: 1,
        },
      },
    });

    const repository = new DexieDriverWorkflowRepository();
    const beforeDowntime = await repository.getSnapshot();
    expect(nextOperationalBoundaryAt(shiftStartedAt)).toBe(boundaryAt);
    expect(isOperationalBoundaryPending(shiftStartedAt, Date.parse(resumedAt))).toBe(true);

    // Closing and reopening IndexedDB models an app being unavailable across 04:00.
    // Boundary detection is read-only: no event, revision, or shift identity changes.
    await browserDatabase.close();
    await browserDatabase.open();
    const resumed = await repository.getSnapshot();
    expect(resumed).toEqual(beforeDowntime);
    expect(resumed.shiftId).toBe(shiftId);
    expect(resumed.revision).toBe(7);
    expect(await repository.listEvents()).toHaveLength(0);
    expect(isOperationalBoundaryPending(resumed.shiftStartedAt, Date.parse(resumedAt))).toBe(true);

    const odometer = { schemaVersion: 1 as const, readingKm: 45_120, businessKm: 120 };
    const rotation = {
      schemaVersion: 1 as const,
      outgoingShiftId: shiftId,
      outgoingShiftStartedAt: shiftStartedAt,
      outgoingStartOdometerKm: 45_000,
      boundaryAt,
    };
    const command = createDriverCommandV2(
      resumed, "shift_rotate", "pwa", eventId, resumedAt, odometer, rotation,
    );
    await repository.queueIntent({
      command,
      status: "pending_location",
      createdAt: resumedAt,
      updatedAt: resumedAt,
    });

    const gps = {
      latitude: 19.076,
      longitude: 72.8777,
      horizontalAccuracyM: 8,
      fixAt: resumedAt,
      provider: "operational-boundary-resume-test",
    };
    const committedAt = "2026-11-08T22:45:01.000Z";
    const rotated = await repository.completeIntent(eventId, undefined, committedAt);
    expect(rotated.revision).toBe(8);
    expect(rotated.state).toBe("shift_active");
    expect(rotated.shiftId).toBe(eventId);
    expect(rotated.shiftStartedAt).toBe(boundaryAt);
    expect(rotated.shiftStartOdometerKm).toBe(45_120);
    expect(rotated.lastConfirmedOdometerKm).toBe(45_120);

    const dailyId = `work:daily-business-km:${encodeURIComponent(vehicleId)}:2026-11-08`;
    const daily = await browserDatabase.records.get(dailyId);
    expect(daily?.data).toMatchObject({
      kind: "daily_business_kilometres",
      vehicleId,
      operationalDate: "2026-11-08",
      totalBusinessKm: 120,
      unallocatedBusinessKm: 0,
      entries: [expect.objectContaining({
        shiftId,
        shiftEndEventId: eventId,
        shiftEndedAt: boundaryAt,
        startOdometerKm: 45_000,
        endOdometerKm: 45_120,
        businessKm: 120,
        allocationStatus: "allocated",
      })],
    });

    // A second resume/replay of the same recorded intent must not rotate again.
    await browserDatabase.close();
    await browserDatabase.open();
    const replayed = await repository.completeIntent(eventId, undefined, "2026-11-08T22:46:00.000Z");
    expect(replayed).toEqual(rotated);
    expect(await repository.listEvents()).toHaveLength(1);
    expect(await browserDatabase.records.get(dailyId)).toMatchObject({
      revision: 1,
      data: { totalBusinessKm: 120, entries: [expect.objectContaining({ shiftEndEventId: eventId })] },
    });
    const selected = await browserDatabase.records.get("work:selected-driver");
    expect(selected?.data).toMatchObject({ lockedShiftId: eventId });
  });
});
