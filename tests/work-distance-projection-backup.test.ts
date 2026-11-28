import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { exportBrowserSnapshot, restoreBrowserSnapshot } from "../packages/storage-browser/src";
import { registerBrowserBackupParticipants } from "../apps/web/src/register-browser-backup-participants";

describe("Work daily-distance projection backup integrity", () => {
  let unregister: (() => void) | undefined;
  const vehicleId = "feature:vehicle:MH01AB1234";
  const startAt = "2026-11-08T10:00:00.000Z";
  const endAt = "2026-11-08T11:00:00.000Z";
  const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":2026-11-08";

  beforeEach(async () => {
    unregister = registerBrowserBackupParticipants();
    await browserDatabase.delete();
    await browserDatabase.open();
    const start = {
      eventId: "shift-start", committedAt: startAt, revision: 1,
      gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: startAt, provider: "test" },
      command: { schemaVersion: 1, workflowVersion: 2, commandId: "shift-start", eventId: "shift-start",
        eventType: "shift_start", originSurface: "pwa", transitionAt: startAt, expectedPriorState: "idle",
        expectedRevision: 0, idempotencyKey: "shift-start", driverContext: { schemaVersion: 1, driverId: "driver-1",
          assignmentId: "assignment-1", vehicleId, selectionRevision: 1, driverRevision: 1, vehicleRevision: 1, assignmentRevision: 1 }, odometer: { schemaVersion: 1, readingKm: 500 } },
    };
    const end = {
      eventId: "shift-end", committedAt: endAt, revision: 2,
      gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: endAt, provider: "test" },
      command: { schemaVersion: 1, workflowVersion: 2, commandId: "shift-end", eventId: "shift-end",
        eventType: "shift_end", originSurface: "pwa", transitionAt: endAt, expectedPriorState: "shift_active",
        expectedRevision: 1, idempotencyKey: "shift-end", odometer: { schemaVersion: 1, readingKm: 600, businessKm: 100 } },
    };
    await browserDatabase.driverEvents.bulkPut([start, end] as never[]);
    await browserDatabase.driverState.put({ id: "driver-state", value: {
      schemaVersion: 1, revision: 2, state: "idle", lastConfirmedOdometerKm: 600,
    } });
    await browserDatabase.records.put({
      id: dailyId, schemaVersion: 1, createdAt: endAt, updatedAt: endAt, source: "integration", revision: 1,
      data: { schemaVersion: 1, kind: "daily_business_kilometres", sourceEventContractVersion: 1, vehicleId, operationalDate: "2026-11-08",
        entries: [{ shiftId: "shift-start", shiftStartEventId: "shift-start", shiftEndEventId: "shift-end",
          shiftStartedAt: startAt, shiftEndedAt: endAt, startOdometerKm: 500, endOdometerKm: 600,
          businessKm: 100, personalKm: 0, allocationStatus: "allocated" }],
        totalBusinessKm: 100, unallocatedBusinessKm: 0 },
    });
  });

  afterEach(() => {
    unregister?.();
    unregister = undefined;
    browserDatabase.close();
  });

  it("exports, validates and restores the daily projection alongside its immutable source events", async () => {
    const snapshot = await exportBrowserSnapshot("0.1.0");
    const restoredRecord = snapshot.data.records.find((row: any) => row.id === dailyId) as any;
    expect(restoredRecord?.data.entries[0]).toMatchObject({
      shiftStartEventId: "shift-start", shiftEndEventId: "shift-end",
      startOdometerKm: 500, endOdometerKm: 600, businessKm: 100,
    });

    await browserDatabase.records.clear();
    await browserDatabase.driverState.clear();
    await browserDatabase.driverIntents.clear();
    await browserDatabase.driverEvents.clear();
    await browserDatabase.driverOutbox.clear();
    await restoreBrowserSnapshot({ data: snapshot.data, manifest: snapshot.manifest as never, confirmed: true });

    const restored = await browserDatabase.records.get(dailyId);
    const events = await browserDatabase.driverEvents.toArray();
    expect(restored?.data).toMatchObject({ totalBusinessKm: 100, unallocatedBusinessKm: 0 });
    expect(events.map(event => event.eventId).sort()).toEqual(["shift-end", "shift-start"]);
  });

  it("rejects a daily projection that no longer matches its source event", async () => {
    const snapshot = await exportBrowserSnapshot("0.1.0");
    const daily = snapshot.data.records.find((row: any) => row.id === dailyId) as any;
    daily.data.entries[0].businessKm = 99;
    await expect(restoreBrowserSnapshot({
      data: snapshot.data, manifest: snapshot.manifest as never, confirmed: true,
    })).rejects.toThrow("backup_work_daily_distance_source_mismatch");
  });
});
