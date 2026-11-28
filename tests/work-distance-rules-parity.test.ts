import { describe, expect, it } from "vitest";
import fixture from "../contracts/work-distance-rules-v1.json";
import {
  calculateShiftBusinessKm,
  classifyDailyDistanceAllocation,
  isValidShiftStartOdometer,
  reconcileDailyDistanceEntries,
} from "../packages/domain/src/work-distance-rules";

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

  it("keeps pending distance out of confirmed totals and rejects malformed entries", () => {
    for (const row of fixture.aggregateCases) {
      const totals = reconcileDailyDistanceEntries(row.entries);
      expect(totals.totalBusinessKm, row.id).toBe(row.expectedTotalBusinessKm);
      expect(totals.unallocatedBusinessKm, row.id).toBe(row.expectedUnallocatedBusinessKm);
      expect(totals.fullyAllocated, row.id).toBe(row.fullyAllocated);
    }
    expect(() => reconcileDailyDistanceEntries([{ businessKm: -1, allocationStatus: "allocated" }]))
      .toThrow("daily_business_km_entry_invalid");
  });
});
