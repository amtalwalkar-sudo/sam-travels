import { describe, expect, it, vi } from "vitest";
import type { RecordEnvelope } from "../packages/core/src/types";
import type { DriverEvent } from "../packages/domain/src/driver-workflow";
import type { MaintenanceService } from "../packages/application/src/maintenance-service";
import { accrueMaintenanceForCompletedWorkDay } from "../packages/application/src/maintenance-daily-accrual-integration";

function rotationEvent(): DriverEvent {
  return {
    eventId: "rotation-event",
    committedAt: "2026-11-09T00:00:00.000Z",
    revision: 3,
    gps: { latitude: 19.076, longitude: 72.8777, horizontalAccuracyM: 8,
      fixAt: "2026-11-09T00:00:00.000Z", provider: "test" },
    command: {
      schemaVersion: 1, workflowVersion: 2, commandId: "rotation-event", eventId: "rotation-event",
      eventType: "shift_rotate", originSurface: "pwa", transitionAt: "2026-11-09T00:00:00.000Z",
      expectedPriorState: "shift_active", expectedRevision: 2, idempotencyKey: "rotation-event",
      rotation: { schemaVersion: 1, outgoingShiftId: "shift-1", outgoingShiftStartedAt: "2026-11-08T10:00:00.000Z",
        outgoingStartOdometerKm: 100, boundaryAt: "2026-11-08T22:30:00.000Z" },
    },
  } as DriverEvent;
}

function dailyRecord(entries: Array<{ shiftId: string; shiftEndEventId: string; businessKm: number; allocationStatus: "allocated" | "awaiting_operational_boundary" }>, totalBusinessKm: number, unallocatedBusinessKm: number): RecordEnvelope<unknown> {
  const data = { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId: "feature:vehicle:MH01AB1234",
    operationalDate: "2026-11-08", entries, totalBusinessKm, unallocatedBusinessKm };
  return { id: "work:daily-business-km:vehicle:2026-11-08", schemaVersion: 1,
    createdAt: "2026-11-08T10:00:00.000Z", updatedAt: "2026-11-09T00:00:00.000Z",
    source: "integration", revision: 2, data };
}

describe("Maintenance consumes only fully reconciled Work distance", () => {
  it("rejects a zero-kilometre pending contribution even when the unallocated total is zero", async () => {
    const record = dailyRecord([
      { shiftId: "shift-1", shiftEndEventId: "rotation-event", businessKm: 100, allocationStatus: "allocated" },
      { shiftId: "shift-2", shiftEndEventId: "other-event", businessKm: 0, allocationStatus: "awaiting_operational_boundary" },
    ], 100, 0);
    const accrue = vi.fn(async () => undefined);
    await expect(accrueMaintenanceForCompletedWorkDay({
      event: rotationEvent(), records: { list: async <T>() => [record as RecordEnvelope<T>] },
      maintenance: { accrueDailyBusinessKilometres: accrue as unknown as MaintenanceService["accrueDailyBusinessKilometres"] }, source: "web",
    })).rejects.toThrow("maintenance_daily_business_km_not_fully_allocated");
    expect(accrue).not.toHaveBeenCalled();
  });

  it("rejects a projection whose entry sum does not reconcile with its published total", async () => {
    const record = dailyRecord([
      { shiftId: "shift-1", shiftEndEventId: "rotation-event", businessKm: 99, allocationStatus: "allocated" },
    ], 100, 0);
    const accrue = vi.fn(async () => undefined);
    await expect(accrueMaintenanceForCompletedWorkDay({
      event: rotationEvent(), records: { list: async <T>() => [record as RecordEnvelope<T>] },
      maintenance: { accrueDailyBusinessKilometres: accrue as unknown as MaintenanceService["accrueDailyBusinessKilometres"] }, source: "web",
    })).rejects.toThrow("maintenance_daily_business_km_not_fully_allocated");
    expect(accrue).not.toHaveBeenCalled();
  });

  it("accrues only when every contribution is allocated and totals reconcile", async () => {
    const record = dailyRecord([
      { shiftId: "shift-1", shiftEndEventId: "rotation-event", businessKm: 100, allocationStatus: "allocated" },
      { shiftId: "shift-2", shiftEndEventId: "other-event", businessKm: 25, allocationStatus: "allocated" },
    ], 125, 0);
    const accrue = vi.fn(async () => undefined);
    await accrueMaintenanceForCompletedWorkDay({
      event: rotationEvent(), records: { list: async <T>() => [record as RecordEnvelope<T>] },
      maintenance: { accrueDailyBusinessKilometres: accrue as unknown as MaintenanceService["accrueDailyBusinessKilometres"] }, source: "web",
    });
    expect(accrue).toHaveBeenCalledOnce();
    expect(accrue).toHaveBeenCalledWith({
      vehicleId: "feature:vehicle:MH01AB1234", operationalDate: "2026-11-08", source: "web",
    });
  });
});
