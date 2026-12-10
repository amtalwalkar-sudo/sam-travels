import { describe, expect, it } from "vitest";
import { calculateFuelIntervals, fuelBusinessDateFromInstant } from "../packages/features/business-expenses";
import { projectFuelHistoricalDailyAllocationsV1 } from "../packages/application/src/full-cost-breakeven-fuel-historical-allocation";

const vehicleId = "feature:vehicle:MH01AB1234";
function purchase(id: string, occurredAt: string, odometerKm: number, amountPaise: number) {
  return {
    id, revision: 1,
    data: {
      schemaVersion: 1 as const, kind: "fuel_purchase" as const, id, revision: 1,
      businessDate: fuelBusinessDateFromInstant(occurredAt), occurredAt, vehicleId,
      odometerKm, pricePaisePerKg: 10_000, amountPaise, partialRefill: false,
    },
  };
}

describe("Fuel historical allocation acceptance", () => {
  it("allocates interval cost across working operational days and leaves a non-working day at zero", () => {
    const purchases = [
      purchase("first-full", "2026-12-01T07:00:00.000Z", 100, 99_999),
      purchase("first-close", "2026-12-02T17:00:00.000Z", 150, 5_000),
      purchase("second-close", "2026-12-04T17:00:00.000Z", 200, 5_000),
    ];
    const intervals = calculateFuelIntervals(purchases.map(item => item.data));
    const dailyDistances = [
      {
        date: "2026-12-01", complete: true, businessKm: 25,
        entries: [{
          shiftId: "working-day-one", allocationStatus: "allocated", businessKm: 25,
          shiftStartEventId: "day-one-start", shiftEndEventId: "day-one-end",
          shiftStartedAt: "2026-12-01T08:00:00.000Z", shiftEndedAt: "2026-12-01T12:00:00.000Z",
          startOdometerKm: 100, endOdometerKm: 125,
        }],
      },
      {
        date: "2026-12-02", complete: true, businessKm: 25,
        entries: [{
          shiftId: "working-day-two", allocationStatus: "allocated", businessKm: 25,
          shiftStartEventId: "day-two-start", shiftEndEventId: "day-two-end",
          shiftStartedAt: "2026-12-02T08:00:00.000Z", shiftEndedAt: "2026-12-02T12:00:00.000Z",
          startOdometerKm: 125, endOdometerKm: 150,
        }],
      },
      { date: "2026-12-03", complete: true, businessKm: 0, entries: [] },
      {
        date: "2026-12-04", complete: true, businessKm: 50,
        entries: [{
          shiftId: "working-day-four", allocationStatus: "allocated", businessKm: 50,
          shiftStartEventId: "day-four-start", shiftEndEventId: "day-four-end",
          shiftStartedAt: "2026-12-04T08:00:00.000Z", shiftEndedAt: "2026-12-04T12:00:00.000Z",
          startOdometerKm: 150, endOdometerKm: 200,
        }],
      },
    ];
    const result = projectFuelHistoricalDailyAllocationsV1({ purchases, intervals, dailyDistances });
    expect(result.get("2026-12-01")).toMatchObject({ businessKm: 25, fuelCostPaise: 2_500, complete: true });
    expect(result.get("2026-12-02")).toMatchObject({ businessKm: 25, fuelCostPaise: 2_500, complete: true });
    expect(result.has("2026-12-03")).toBe(false);
    expect(result.get("2026-12-04")).toMatchObject({ businessKm: 50, fuelCostPaise: 5_000, complete: true });
    expect([...result.values()].reduce((sum, row) => sum + row.fuelCostPaise, 0)).toBe(10_000);
  });

  it("does not charge kilometres before a later interval opening checkpoint a second time", () => {
    const purchases = [
      purchase("first-full", "2026-12-01T07:00:00.000Z", 100, 99_999),
      purchase("first-close", "2026-12-02T17:00:00.000Z", 150, 5_000),
      purchase("second-close", "2026-12-04T17:00:00.000Z", 200, 5_000),
    ];
    const intervals = calculateFuelIntervals(purchases.map(item => item.data));
    const dailyDistances = [
      {
        date: "2026-12-02", complete: true, businessKm: 10,
        entries: [{
          shiftId: "before-second-opening", allocationStatus: "allocated", businessKm: 10,
          shiftStartEventId: "before-start", shiftEndEventId: "before-end",
          shiftStartedAt: "2026-12-02T08:00:00.000Z", shiftEndedAt: "2026-12-02T12:00:00.000Z",
          startOdometerKm: 140, endOdometerKm: 150,
        }],
      },
      {
        date: "2026-12-04", complete: true, businessKm: 50,
        entries: [{
          shiftId: "after-second-opening", allocationStatus: "allocated", businessKm: 50,
          shiftStartEventId: "after-start", shiftEndEventId: "after-end",
          shiftStartedAt: "2026-12-04T06:00:00.000Z", shiftEndedAt: "2026-12-04T12:00:00.000Z",
          startOdometerKm: 150, endOdometerKm: 200,
        }],
      },
    ];
    const result = projectFuelHistoricalDailyAllocationsV1({ purchases, intervals, dailyDistances });
    // The first interval owns 140–150 on 2 Dec; the second owns only 150–200 on 4 Dec.
    // The later interval cannot charge the earlier 10 km again.
    expect(result.get("2026-12-02")).toMatchObject({ businessKm: 10, fuelCostPaise: 1_000, complete: true });
    expect(result.get("2026-12-04")).toMatchObject({ businessKm: 50, fuelCostPaise: 5_000, complete: true });
  });
});
