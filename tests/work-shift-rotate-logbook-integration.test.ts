import { describe, expect, it } from "vitest";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";
import { createApplicationRuntimeRegistry } from "../packages/application/src/runtime-registry";
import { LOGBOOK_FEATURE_EXTENSION } from "../packages/features/logbook";
import { WorkApplicationCoordinatorV1 } from "../packages/features/work";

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
  gps: {
    latitude: 19.076,
    longitude: 72.8777,
    horizontalAccuracyM: 8,
    fixAt: at,
    provider: "test",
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
});
