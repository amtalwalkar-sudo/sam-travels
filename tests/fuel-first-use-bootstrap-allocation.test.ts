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

describe("first-use Fuel historical bootstrap", () => {
  it("attributes the first completed interval average to supported business kilometres before the first Fuel purchase only", () => {
    const opening = purchase("fuel-first-baseline", "2026-12-02T04:00:00.000Z", 100, 99_999);
    const closing = purchase("fuel-first-closing", "2026-12-03T04:00:00.000Z", 120, 6_000);
    const purchases = [opening, closing];
    const intervals = calculateFuelIntervals(purchases.map(item => item.data as never));
    const dailyDistances = [
      {
        date: "2026-12-01", complete: true, businessKm: 20,
        entries: [{
          shiftId: "pre-baseline-shift", allocationStatus: "allocated", businessKm: 20,
          shiftStartEventId: "pre-start", shiftEndEventId: "pre-end",
          shiftStartedAt: "2026-12-01T05:00:00.000Z", shiftEndedAt: "2026-12-01T10:00:00.000Z",
          startOdometerKm: 80, endOdometerKm: 100,
        }],
      },
      {
        date: "2026-12-02", complete: true, businessKm: 20,
        entries: [{
          shiftId: "post-baseline-shift", allocationStatus: "allocated", businessKm: 20,
          shiftStartEventId: "post-start", shiftEndEventId: "post-end",
          shiftStartedAt: "2026-12-02T05:00:00.000Z", shiftEndedAt: "2026-12-02T10:00:00.000Z",
          startOdometerKm: 100, endOdometerKm: 120,
        }],
      },
    ];
    const result = projectFuelHistoricalDailyAllocationsV1({
      purchases, intervals, dailyDistances,
    });
    expect(result.get("2026-12-01")).toMatchObject({
      businessKm: 20, fuelCostPaise: 6_000, complete: true,
      sourcePurchaseIds: ["fuel-first-baseline", "fuel-first-closing"],
    });
    expect(result.get("2026-12-02")).toMatchObject({
      businessKm: 20, fuelCostPaise: 6_000, complete: true,
      sourcePurchaseIds: ["fuel-first-closing"],
    });
  });

  it("does not bootstrap a day from an incomplete first interval", () => {
    const opening = purchase("fuel-first-baseline", "2026-12-02T04:00:00.000Z", 100, 10_000);
    const intervals = calculateFuelIntervals([opening.data as never]);
    const result = projectFuelHistoricalDailyAllocationsV1({
      purchases: [opening], intervals,
      dailyDistances: [{
        date: "2026-12-01", complete: true, businessKm: 20,
        entries: [{
          shiftId: "pre-baseline-shift", allocationStatus: "allocated", businessKm: 20,
          shiftStartEventId: "pre-start", shiftEndEventId: "pre-end",
          shiftStartedAt: "2026-12-01T05:00:00.000Z", shiftEndedAt: "2026-12-01T10:00:00.000Z",
          startOdometerKm: 80, endOdometerKm: 100,
        }],
      }],
    });
    expect(result.has("2026-12-01")).toBe(false);
  });
});
