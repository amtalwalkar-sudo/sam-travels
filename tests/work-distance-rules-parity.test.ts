import { describe, expect, it } from "vitest";
import fixture from "../contracts/work-distance-rules-v1.json";
import {
  calculateShiftBusinessKm,
  classifyDailyDistanceAllocation,
  isValidShiftStartOdometer,
  reconcileDailyDistanceEntries,
} from "../packages/domain/src/work-distance-rules";
import { validateWorkDailyDistanceProjections } from "../packages/domain/src/work-distance-backup-validation";

describe("Work distance rules shared conformance fixture", () => {
  it("matches every shift-start odometer case", () => {
    for (const row of fixture.shiftStartCases) {
      const result = isValidShiftStartOdometer(
        row.previousConfirmedKm ?? undefined,
        row.readingKm,
        row.providedPreviousKm ?? undefined,
        row.providedPersonalKm ?? undefined,
      );
      expect(result, row.id).toBe(row.valid);
    }
  });

  it("matches every shift-end odometer case", () => {
    for (const row of fixture.shiftEndCases) {
      const result = calculateShiftBusinessKm(row.startOdometerKm, row.readingKm, row.providedBusinessKm);
      expect(result !== undefined, row.id).toBe(row.valid);
      if (row.valid) expect(result, row.id).toBe(row.businessKm);
    }
  });

  it("matches every operational-day allocation case", () => {
    for (const row of fixture.allocationCases) {
      expect(classifyDailyDistanceAllocation(row.startOperationalDate, row.endOperationalDate, row.rotation), row.id)
        .toBe(row.expected);
    }
  });


  it("reconciles saved daily projections with immutable shift-start and shift-end events", () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const startAt = "2026-11-08T10:00:00.000Z";
    const endAt = "2026-11-08T11:00:00.000Z";
    const events = [
      { eventId: "shift-start", committedAt: startAt, revision: 1, command: {
        workflowVersion: 2, eventType: "shift_start", transitionAt: startAt,
        driverContext: { vehicleId }, odometer: { readingKm: 500 },
      } },
      { eventId: "shift-end", committedAt: endAt, revision: 2, command: {
        workflowVersion: 2, eventType: "shift_end", transitionAt: endAt,
        odometer: { readingKm: 600, businessKm: 100 },
      } },
    ];
    const daily = {
      id: "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":2026-11-08",
      revision: 1, createdAt: endAt, updatedAt: endAt,
      data: { schemaVersion: 1, kind: "daily_business_kilometres", sourceEventContractVersion: 1, vehicleId, operationalDate: "2026-11-08",
        entries: [{ shiftId: "shift-start", shiftStartEventId: "shift-start", shiftEndEventId: "shift-end",
          shiftStartedAt: startAt, shiftEndedAt: endAt, startOdometerKm: 500, endOdometerKm: 600,
          businessKm: 100, personalKm: 0, allocationStatus: "allocated" }],
        totalBusinessKm: 100, unallocatedBusinessKm: 0 },
    };
    expect(() => validateWorkDailyDistanceProjections([daily], events)).not.toThrow();
    const changed = structuredClone(daily);
    changed.data.entries[0].businessKm = 99;
    expect(() => validateWorkDailyDistanceProjections([changed], events))
      .toThrow("backup_work_daily_distance_source_mismatch");
    expect(() => validateWorkDailyDistanceProjections([], events))
      .toThrow("backup_work_daily_distance_projection_missing");
  });

  it("keeps pending distance out of confirmed totals and rejects malformed entries", () => {
    for (const row of fixture.aggregateCases) {
      const totals = reconcileDailyDistanceEntries(row.entries as never);
      expect(totals.totalBusinessKm, row.id).toBe(row.expectedTotalBusinessKm);
      expect(totals.unallocatedBusinessKm, row.id).toBe(row.expectedUnallocatedBusinessKm);
      expect(totals.fullyAllocated, row.id).toBe(row.fullyAllocated);
    }
    expect(() => reconcileDailyDistanceEntries([{ businessKm: -1, allocationStatus: "allocated" }]))
      .toThrow("daily_business_km_entry_invalid");
  });
});
