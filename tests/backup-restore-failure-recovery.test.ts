import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { registerVehicleBrowserBackupParticipant } from "../apps/web/src/vehicle-backup";
import {
  exportBrowserSnapshot,
  listBrowserRecoveryCheckpoints,
  restoreBrowserSnapshot,
} from "../packages/storage-browser/src";

describe("backup restore failure recovery", () => {
  let unregisterVehicle: (() => void) | undefined;
  beforeEach(async () => {
    unregisterVehicle = registerVehicleBrowserBackupParticipant();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  afterEach(() => { unregisterVehicle?.(); unregisterVehicle = undefined; });

  it("does not return a partial backup when snapshot export is interrupted", async () => {
    const timestamp = "2026-11-04T00:00:00.000Z";
    await browserDatabase.records.put({
      id: "backup-source", schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 1, data: { label: "source-survives" },
    });
    const database = browserDatabase as unknown as { transaction: (...args: any[]) => any };
    const originalTransaction = database.transaction;
    let injected = false;
    database.transaction = function (...args: any[]) {
      if (args[0] === "r" && !injected) {
        injected = true;
        const scope = args[2];
        args[2] = async (...scopeArgs: any[]) => {
          await scope(...scopeArgs);
          throw new Error("simulated_snapshot_interruption");
        };
      }
      return originalTransaction.apply(this, args);
    };
    try {
      await expect(exportBrowserSnapshot("0.1.0")).rejects.toThrow("simulated_snapshot_interruption");
    } finally {
      database.transaction = originalTransaction;
    }
    expect((await browserDatabase.records.get("backup-source"))?.data).toEqual({ label: "source-survives" });
    expect(await listBrowserRecoveryCheckpoints()).toHaveLength(0);
  });

  it("rejects malformed feature rows before replacing current data", async () => {
    const timestamp = "2026-11-04T00:00:00.000Z";
    await browserDatabase.records.put({
      id: "current-business-data",
      schemaVersion: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      source: "web",
      revision: 9,
      data: { label: "must-survive" },
    });
    const source = await exportBrowserSnapshot("0.1.0");
    const malformed = {
      ...source.data,
      driverOutbox: [{ delivered: false, revision: 1, eventId: "missing-primary-key" }],
    };

    await expect(restoreBrowserSnapshot({
      data: malformed,
      manifest: {
        ...source.manifest,
        recordCounts: { ...source.manifest.recordCounts, driverOutbox: 1 },
      },
      confirmed: true,
    })).rejects.toThrow("backup_invalid_or_duplicate_row_id:driverOutbox");

    expect((await browserDatabase.records.get("current-business-data"))?.data).toEqual({
      label: "must-survive",
    });
    expect(await listBrowserRecoveryCheckpoints()).toHaveLength(0);
  });

  it("rolls back to the pre-restore snapshot when a table write is interrupted", async () => {
    const timestamp = "2026-11-04T00:00:00.000Z";
    await browserDatabase.records.put({
      id: "business-record", schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 1, data: { label: "backup" },
    });
    const source = await exportBrowserSnapshot("0.1.0");
    await browserDatabase.records.put({
      id: "business-record", schemaVersion: 1, createdAt: timestamp, updatedAt: timestamp,
      source: "web", revision: 2, data: { label: "current" },
    });

    // Inject a failure after the restore callback has written all replacement
    // tables but before IndexedDB can commit its transaction.
    const database = browserDatabase as unknown as { transaction: (...args: any[]) => any };
    const originalTransaction = database.transaction;
    let injected = false;
    database.transaction = function (...args: any[]) {
      if (args[0] === "rw" && !injected) {
        injected = true;
        const scope = args[2];
        args[2] = async (...scopeArgs: any[]) => {
          await scope(...scopeArgs);
          throw new Error("simulated_restore_interruption");
        };
      }
      return originalTransaction.apply(this, args);
    };
    try {
      await expect(restoreBrowserSnapshot({
        data: source.data, manifest: source.manifest, confirmed: true,
      })).rejects.toThrow("simulated_restore_interruption");
    } finally {
      database.transaction = originalTransaction;
    }

    expect((await browserDatabase.records.get("business-record"))?.data).toEqual({ label: "current" });
    expect(await listBrowserRecoveryCheckpoints()).toEqual([
      expect.objectContaining({ status: "rollback_complete" }),
    ]);
    const failedCheckpoints = await listBrowserRecoveryCheckpoints();
    expect(failedCheckpoints).toEqual([
      expect.objectContaining({ status: "rollback_complete" }),
    ]);
    const rollbackCheckpointId = failedCheckpoints[0].id;

    await browserDatabase.close();
    await browserDatabase.open();
    expect((await browserDatabase.records.get("business-record"))?.data).toEqual({ label: "current" });
    expect(await listBrowserRecoveryCheckpoints()).toEqual([
      expect.objectContaining({ id: rollbackCheckpointId, status: "rollback_complete" }),
    ]);

    const retry = await restoreBrowserSnapshot({
      data: source.data, manifest: source.manifest, confirmed: true,
    });
    expect((await browserDatabase.records.get("business-record"))?.data).toEqual({ label: "backup" });
    expect(await listBrowserRecoveryCheckpoints()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: rollbackCheckpointId, status: "rollback_complete" }),
      expect.objectContaining({ id: retry.checkpointId, status: "restored_unverified" }),
    ]));
  });

  it("preserves conflict evidence and the authoritative winner without promoting the rejected command", async () => {
    const { DexieDriverWorkflowRepository } = await import("../packages/storage-browser/src/driver-workflow");
    const { createDriverCommand } = await import("../packages/features/work");
    const { DriverWorkflowService } = await import("../packages/application/src/driver-workflow-service");
    const { consumeDriverEventOnce } = await import("../packages/application/src/work-event-consumer-receipt");
    const { DexieRecordRepository } = await import("../packages/storage-browser/src");
    const repository = new DexieDriverWorkflowRepository();
    const at = "2026-11-08T10:00:00.000Z";
    const initial = await repository.getSnapshot();
    const winner = createDriverCommand(initial, "shift_start", "pwa", "winner-event", at);
    await repository.queueIntent({ command: winner, status: "pending_location", createdAt: at, updatedAt: at });
    await repository.completeIntent(winner.eventId, {
      latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: at, provider: "backup-conflict-test",
    }, at);

    const rejected = createDriverCommand(initial, "shift_start", "native_overlay", "loser-event", at);
    const conflictId = "operational-conflict:competing_revision_conflict:loser-event:loser-payload";
    const conflict = {
      id: conflictId, schemaVersion: 1, createdAt: at, updatedAt: at, source: "integration" as const, revision: 1,
      data: {
        schemaVersion: 1, kind: "operational_command_conflict", decision: "competing_revision_conflict",
        incomingCommand: rejected, currentRevision: 1, currentState: "shift_active",
        relatedEventIds: ["winner-event"], recordedAt: at,
      },
    };
    await browserDatabase.records.put(conflict);
    const event = (await repository.listEvents())[0];
    const recordRepository = new DexieRecordRepository();
    let consumerEffects = 0;
    const consume = (value: typeof event) => consumeDriverEventOnce({
      records: recordRepository, integrationId: "logbook.work-driver-events.v1",
      consumerFeatureId: "logbook", event: value, consume: async () => { consumerEffects += 1; },
    });
    expect(await consume(event)).toBe("processed");
    expect(consumerEffects).toBe(1);
    // The consumer has committed its receipt, but the producer has not yet
    // acknowledged the outbox row: this is the crash window under test.
    const source = await exportBrowserSnapshot("0.1.0");

    await browserDatabase.records.clear();
    await browserDatabase.driverState.clear();
    await browserDatabase.driverIntents.clear();
    await browserDatabase.driverEvents.clear();
    await browserDatabase.driverOutbox.clear();
    await restoreBrowserSnapshot({ data: source.data, manifest: source.manifest, confirmed: true });

    const replay = new DriverWorkflowService(repository, { capture: async transitionAt => ({
      latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8, fixAt: transitionAt, provider: "backup-conflict-test",
    }) }, async replayed => { await consume(replayed); });
    expect(await replay.replayCommittedEvents()).toEqual({ delivered: 1, pending: 0 });
    expect(consumerEffects).toBe(1);
    expect(await browserDatabase.records.get("integration-receipt:logbook.work-driver-events.v1:winner-event")).toBeTruthy();
    expect(await browserDatabase.records.get(conflictId)).toEqual(conflict);
    expect(await repository.getSnapshot()).toMatchObject({ revision: 1, state: "shift_active", lastEventId: "winner-event" });
    expect((await repository.listEvents()).map(event => event.eventId)).toEqual(["winner-event"]);
    expect(await repository.getIntent("loser-event")).toBeUndefined();
    expect((await browserDatabase.records.get(conflictId))?.data).toMatchObject({
      decision: "competing_revision_conflict", currentRevision: 1, currentState: "shift_active",
      relatedEventIds: ["winner-event"], incomingCommand: { eventId: "loser-event", commandId: "loser-event" },
    });
  });

});
