import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DriverIntent } from "../packages/domain/src/driver-workflow";
import type { DriverTransitionCommand, DriverWorkflowState } from "../packages/core/src/commands";
import parity from "./fixtures/driver-workflow-parity-v1.json";
import { browserDatabase } from "../packages/storage-browser/src/database";
import { DexieDriverWorkflowRepository } from "../packages/storage-browser/src/driver-workflow";
import { DexieRecordRepository } from "../packages/storage-browser/src";
import { WorkDriverSelectionService } from "../packages/application/src/work-driver-selection-service";
import { DriverWorkflowService } from "../packages/application/src/driver-workflow-service";
import type { GpsFix } from "../packages/core/src/types";

const at = "2026-11-08T10:00:00.000Z";
const vehicleId = "feature:vehicle:MH01LP1234";
const gps: GpsFix = {
  latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
  fixAt: at, provider: "legacy-parity-test",
};

function legacyCommand(
  eventType: "trip_start" | "trip_end" | "ride_cancel",
  state: DriverWorkflowState,
  revision: number,
  id: string,
): DriverIntent {
  const command: DriverTransitionCommand = {
    schemaVersion: 1, commandId: id, eventId: id, eventType, originSurface: "pwa",
    transitionAt: at, expectedPriorState: state, expectedRevision: revision, idempotencyKey: id,
    ...(eventType === "trip_start" ? { driverContext: {
      schemaVersion: 1 as const, driverId: "legacy-driver", assignmentId: "legacy-assignment", vehicleId,
    } } : {}),
  };
  return { command, status: "pending_location", createdAt: at, updatedAt: at };
}

describe("legacy workflow commands and invalid-transition PWA/Room parity", () => {
  beforeEach(async () => {
    await browserDatabase.close();
    await browserDatabase.delete();
    await browserDatabase.open();
  });

  async function prepare(state: DriverWorkflowState) {
    await browserDatabase.records.bulkPut([
      { id: "feature:driver-records:driver:legacy-driver", schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "legacy-driver",
          name: "Legacy Driver", lifecycleState: "active" } },
      { id: "feature:driver-records:assignment:legacy-driver", schemaVersion: 1, createdAt: at, updatedAt: at,
        source: "web", revision: 1, data: { schemaVersion: 1, driverId: "legacy-driver", assignments: [{
          assignmentId: "legacy-assignment", vehicleId, assignedAt: at,
        }] } },
      { id: vehicleId, schemaVersion: 1, createdAt: at, updatedAt: at, source: "web", revision: 1,
        data: { schemaVersion: 1, registrationNumber: "MH01LP1234", make: "Make", model: "Model",
          vehicleType: "Sedan", fuelType: "Petrol", yearOfManufacture: 2024,
          ownership: "Owned", lifecycleState: "active" } },
    ]);
    const repository = new DexieDriverWorkflowRepository();
    await new WorkDriverSelectionService(new DexieRecordRepository(), repository).selectDriver("legacy-driver");
    await browserDatabase.driverState.put({
      id: "driver-state",
      value: { schemaVersion: 1, revision: 0, state },
    });
    return repository;
  }

  it("commits both legacy terminal aliases with the same state/revision sequence as Room", async () => {
    for (const row of parity.legacyCommandCases) {
      await browserDatabase.close();
      await browserDatabase.delete();
      await browserDatabase.open();
      const repository = await prepare("shift_active");
      let snapshot = await repository.getSnapshot();
      for (let index = 0; index < row.commands.length; index += 1) {
        const eventType = row.commands[index] as "trip_start" | "trip_end" | "ride_cancel";
        const intent = legacyCommand(eventType, snapshot.state, snapshot.revision, row.id + "-" + eventType);
        await repository.queueIntent(intent);
        snapshot = await repository.completeIntent(intent.command.eventId, gps, at);
        const expected = parity.commandTransitionCases.find(item => item.eventType === eventType);
        expect(expected, eventType).toBeDefined();
        if (!expected) throw new Error("parity_fixture_command_missing:" + eventType);
        expect(snapshot.state, row.id + ":" + eventType).toBe(expected.to);
        const event = (await repository.listEvents()).find(item => item.eventId === intent.command.eventId);
        expect(event).toBeDefined();
        if (!event) throw new Error("parity_event_missing:" + intent.command.eventId);
        expect(event.command.expectedPriorState).toBe(expected.from);
        expect(event.command.workflowVersion ?? 1).toBe(expected.workflowVersion);
        expect(event.revision).toBe(snapshot.revision);
        expect(event.revision).toBe(intent.command.expectedRevision + 1);
        const outbox = await browserDatabase.driverOutbox.get("driver-state:" + event.revision);
        expect(outbox).toMatchObject({
          id: "driver-state:" + event.revision, eventId: intent.command.eventId,
          revision: event.revision, delivered: false, integrationId: "logbook.work-driver-events.v1",
          eventName: "work.driver-event-committed",
        });
      }
      expect(snapshot.revision, row.id).toBe(row.expectedRevision);
      expect(await repository.listEvents()).toHaveLength(2);
      expect(await browserDatabase.driverOutbox.count()).toBe(2);
      const committed = (await repository.listEvents()).sort((left, right) => left.revision - right.revision);
      expect(committed).toMatchObject([
        { command: { eventType: "trip_start" }, revision: 1 },
        { command: { eventType: row.commands[1] }, revision: 2 },
      ]);
    }
  });

  it("rejects every shared invalid transition before writing an intent or event", async () => {
    for (const row of parity.invalidTransitionCases) {
      await browserDatabase.close();
      await browserDatabase.delete();
      await browserDatabase.open();
      const repository = await prepare(row.from as DriverWorkflowState);
      const id = "invalid-" + row.id;
      const eventType = row.eventType as DriverTransitionCommand["eventType"];
      const command: DriverTransitionCommand = {
        schemaVersion: 1, commandId: id, eventId: id, eventType, originSurface: "pwa",
        transitionAt: at, expectedPriorState: row.from as DriverWorkflowState,
        expectedRevision: 0, idempotencyKey: id,
        ...(eventType === "trip_start" ? { driverContext: {
          schemaVersion: 1 as const, driverId: "legacy-driver", assignmentId: "legacy-assignment", vehicleId,
        } } : {}),
        ...(["trip_create", "start_ride", "end_ride", "cancel_ride"].includes(eventType)
          ? { workflowVersion: 2 as const } : {}),
      };
      const intent: DriverIntent = { command, status: "pending_location", createdAt: at, updatedAt: at };
      await expect(repository.queueIntent(intent), row.id).rejects.toThrow("invalid_transition");
      expect(await repository.getSnapshot()).toMatchObject({ state: row.from, revision: 0 });
      expect(await repository.getIntent(id)).toBeUndefined();
      expect(await repository.listEvents()).toHaveLength(0);
      expect(await browserDatabase.driverOutbox.count()).toBe(0);
    }
  });

  it("retries both legacy terminal aliases after durable needs-attention recovery", async () => {
    for (const row of parity.legacyCommandCases) {
      await browserDatabase.close();
      await browserDatabase.delete();
      await browserDatabase.open();
      let repository = await prepare("shift_active");
      let snapshot = await repository.getSnapshot();

      for (let index = 0; index < row.commands.length; index += 1) {
        const eventType = row.commands[index] as "trip_start" | "trip_end" | "ride_cancel";
        const id = row.id + "-retry-" + eventType;
        const transitionAt = new Date(Date.now() - 1_000 + index * 250).toISOString();
        const originalIntent = legacyCommand(eventType, snapshot.state, snapshot.revision, id);
        const intent: DriverIntent = {
          ...originalIntent,
          command: { ...originalIntent.command, transitionAt },
          createdAt: transitionAt,
          updatedAt: transitionAt,
        };
        const fix: GpsFix = { ...gps, fixAt: transitionAt };
        await repository.queueIntent(intent);
        await repository.markNeedsAttention(id, "location_unavailable");

        // Reopen IndexedDB before retrying the persisted needs-attention intent.
        await browserDatabase.close();
        await browserDatabase.open();
        repository = new DexieDriverWorkflowRepository();
        expect(await repository.getIntent(id)).toMatchObject({
          status: "needs_attention",
          reason: "location_unavailable",
        });

        const capture = vi.fn(async (requestedAt: string) => {
          expect(requestedAt).toBe(transitionAt);
          return fix;
        });
        const service = new DriverWorkflowService(repository, { capture });
        const result = await service.retry(id);
        expect(result.status).toBe("recorded");
        await vi.waitFor(()=>expect(capture).toHaveBeenCalledTimes(1));
        await vi.waitFor(async()=>expect(await repository.getGpsEvidence(id)).toMatchObject({status:"verified"}));
        expect(await repository.getIntent(id)).toMatchObject({ status: "recorded" });

        const expected = parity.commandTransitionCases.find(item => item.eventType === eventType);
        expect(expected, eventType).toBeDefined();
        if (!expected) throw new Error("parity_fixture_command_missing:" + eventType);
        snapshot = await repository.getSnapshot();
        expect(snapshot.state, row.id + ":" + eventType).toBe(expected.to);
        const event = (await repository.listEvents()).find(item => item.eventId === id);
        expect(event).toBeDefined();
        if (!event) throw new Error("parity_event_missing:" + id);
        expect(event.command.expectedPriorState).toBe(expected.from);
        expect(event.command.workflowVersion ?? 1).toBe(expected.workflowVersion);
        expect(event.revision).toBe(snapshot.revision);
        expect(event.revision).toBe(intent.command.expectedRevision + 1);
        expect(await browserDatabase.driverOutbox.get("driver-state:" + event.revision)).toMatchObject({
          id: "driver-state:" + event.revision,
          eventId: id,
          revision: event.revision,
          delivered: false,
          integrationId: "logbook.work-driver-events.v1",
          eventName: "work.driver-event-committed",
        });
      }

      expect(snapshot.revision, row.id).toBe(row.expectedRevision);
      expect(await repository.listEvents()).toHaveLength(2);
      expect(await browserDatabase.driverOutbox.count()).toBe(2);
    }
  });

});
