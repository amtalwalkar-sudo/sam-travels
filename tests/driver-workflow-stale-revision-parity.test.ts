import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import parity from "./fixtures/driver-workflow-parity-v1.json";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { createDriverCommand, createDriverCommandV2 } from "../packages/features/work";
import type { DriverStateProjection, DriverTransitionCommand, DriverWorkflowState } from "../packages/core/src/commands";

const ordinaryTransitionAt = "2026-11-08T10:00:00.000Z";
const rotationStartedAt = "2026-11-08T20:00:00.000Z";
const rotationBoundaryAt = "2026-11-08T22:30:00.000Z";

function staleCommand(row: typeof parity.commandTransitionCases[number]): DriverTransitionCommand {
  const eventType = row.eventType as DriverTransitionCommand["eventType"];
  const snapshot: DriverStateProjection = {
    schemaVersion: 1,
    revision: 0,
    state: row.from as DriverWorkflowState,
  };
  const id = "stale-revision-" + row.id;
  const transitionAt = eventType === "shift_rotate" ? rotationBoundaryAt : ordinaryTransitionAt;
  if (row.workflowVersion === 1) {
    return createDriverCommand(snapshot, eventType, "pwa", id, transitionAt);
  }
  const odometer = eventType === "shift_start"
    ? { schemaVersion: 1 as const, readingKm: 1000 }
    : eventType === "shift_end" || eventType === "shift_rotate"
      ? { schemaVersion: 1 as const, readingKm: 1100, businessKm: 100 }
      : undefined;
  const rotation = eventType === "shift_rotate"
    ? {
      schemaVersion: 1 as const,
      outgoingShiftId: "stale-shift",
      outgoingShiftStartedAt: rotationStartedAt,
      outgoingStartOdometerKm: 1000,
      boundaryAt: rotationBoundaryAt,
    }
    : undefined;
  return createDriverCommandV2(snapshot, eventType, "pwa", id, transitionAt, odometer, rotation);
}

describe("stale driver-command rejection parity across PWA and Room", () => {
  beforeEach(async () => {
    await browserDatabase.close();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  it("records the same stale-revision outcome for all ten supported commands without partial writes", async () => {
    for (const row of parity.commandTransitionCases) {
      await browserDatabase.close();
      await browserDatabase.delete();
      await browserDatabase.open();
      const currentState: DriverStateProjection = {
        schemaVersion: 1,
        revision: 1,
        state: row.from as DriverWorkflowState,
      };
      await browserDatabase.driverState.put({ id: "driver-state", value: currentState });
      const repository = new DexieDriverWorkflowRepository();
      const command = staleCommand(row);
      const intent = {
        command,
        status: "pending_location" as const,
        createdAt: command.transitionAt,
        updatedAt: command.transitionAt,
      };

      await expect(repository.queueIntent(intent)).rejects.toThrow("stale_revision");

      expect(await repository.getSnapshot()).toEqual(currentState);
      expect(await repository.listPending()).toHaveLength(0);
      expect(await repository.listEvents()).toHaveLength(0);
      expect(await browserDatabase.driverOutbox.count()).toBe(0);
      const conflicts = (await browserDatabase.records.toArray())
        .filter(record => record.id.startsWith("operational-conflict:stale_revision:"));
      expect(conflicts, row.id).toHaveLength(1);
      expect(conflicts[0].data).toMatchObject({
        schemaVersion: 1,
        kind: "operational_command_conflict",
        decision: "stale_revision",
        incomingCommand: {
          eventId: command.eventId,
          commandId: command.commandId,
          eventType: row.eventType,
          expectedRevision: 0,
          expectedPriorState: row.from,
        },
        currentRevision: 1,
        currentState: row.from,
        relatedEventIds: [],
      });

      await browserDatabase.close();
      await browserDatabase.open();
      expect(await repository.getSnapshot()).toEqual(currentState);
      expect(await repository.listPending()).toHaveLength(0);
      expect(await repository.listEvents()).toHaveLength(0);
      expect(await browserDatabase.driverOutbox.count()).toBe(0);
      const reopenedConflicts = (await browserDatabase.records.toArray())
        .filter(record => record.id.startsWith("operational-conflict:stale_revision:"));
      expect(reopenedConflicts, row.id).toHaveLength(1);
      expect(reopenedConflicts[0].data).toEqual(conflicts[0].data);
    }
  });
});
