import { describe, expect, it } from "vitest";
import {
  calculateFuelCostRateHistory,
  calculateFuelIntervals,
  fuelBusinessDateFromInstant,
  type FuelPurchaseV1,
} from "../packages/features/business-expenses";
import { applyFullCostFuelProjectionV1 } from "../packages/application/src/full-cost-breakeven-fuel-projection";

const vehicleId = "feature:vehicle:MH01AB1234";
function fuel(id: string, occurredAt: string, odometerKm: number, amountPaise: number): FuelPurchaseV1 {
  return {
    schemaVersion: 1, kind: "fuel_purchase", id, revision: 1,
    businessDate: fuelBusinessDateFromInstant(occurredAt), occurredAt, vehicleId, odometerKm,
    pricePaisePerKg: 10_000, amountPaise, partialRefill: false,
  };
}

describe("Fuel prospective rate operational-day effectiveness", () => {
  it("makes a rate completed before 04:00 effective from the next operational date, not the next calendar date", () => {
    const history = calculateFuelCostRateHistory([
      fuel("opening", "2026-12-09T04:00:00.000Z", 100, 10_000),
      // 02:30 IST on 11 Dec; still Work operational date 10 Dec.
      fuel("closing", "2026-12-10T21:00:00.000Z", 110, 20_000),
    ]);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      completionBusinessDate: "2026-12-11",
      completionOperationalDate: "2026-12-10",
      effectiveFrom: "2026-12-11",
      cumulativeDistanceKm: 10,
      cumulativeSpendPaise: 20_000,
    });
  });

  it("makes a rate completed at the 04:00 boundary effective from the following operational date", () => {
    const history = calculateFuelCostRateHistory([
      fuel("opening", "2026-12-09T04:00:00.000Z", 100, 10_000),
      // 04:00 IST on 11 Dec; this belongs to operational date 11 Dec.
      fuel("closing", "2026-12-10T22:30:00.000Z", 110, 20_000),
    ]);
    expect(history[0]).toMatchObject({
      completionBusinessDate: "2026-12-11",
      completionOperationalDate: "2026-12-11",
      effectiveFrom: "2026-12-12",
    });
  });

  it("does not delay a rate because its first effective operational date is a non-working day", () => {
    const history = calculateFuelCostRateHistory([
      fuel("opening", "2026-12-09T04:00:00.000Z", 100, 10_000),
      // Completion at 02:30 IST belongs to 10 Dec; the rate starts 11 Dec
      // even if the driver does not work on 11 Dec.
      fuel("closing", "2026-12-10T21:00:00.000Z", 110, 20_000),
    ]);
    const rate = history[0];
    expect(rate.completionOperationalDate).toBe("2026-12-10");
    expect(rate.effectiveFrom).toBe("2026-12-11");
    // The first subsequent working day reads the already-effective rate.
    const firstWorkingOperationalDateAfterDayOff = "2026-12-12";
    expect(rate.effectiveFrom <= firstWorkingOperationalDateAfterDayOff).toBe(true);
  });

  it("applies the effective rate on the first working day after a non-working effective date", () => {
    const fuelPurchases = [
      { id: "opening", revision: 1, data: fuel("opening", "2026-12-09T04:00:00.000Z", 100, 10_000) },
      { id: "closing", revision: 1, data: fuel("closing", "2026-12-10T21:00:00.000Z", 110, 20_000) },
    ];
    const otherVehicleId = "feature:vehicle:MH02CD5678";
    const otherVehiclePurchases = [
      { id: "other-opening", revision: 1, data: { ...fuel("other-opening", "2026-12-09T04:00:00.000Z", 500, 10_000), vehicleId: otherVehicleId } },
      { id: "other-closing", revision: 1, data: { ...fuel("other-closing", "2026-12-10T21:00:00.000Z", 510, 30_000), vehicleId: otherVehicleId } },
    ];
    // The service reads all vehicle intervals; this projection must isolate the selected vehicle.
    const allPurchases = [...fuelPurchases, ...otherVehiclePurchases];
    const intervals = calculateFuelIntervals(allPurchases.map(item => item.data));
    const rates = calculateFuelCostRateHistory(fuelPurchases.map(item => item.data));
    const date = "2026-12-12"; // 11 Dec is a non-working day; rate is already effective.
    const bucket = { businessKm: 10, fuelCostPaise: 0, maintenanceCostPaise: 0,
      activeDrivingDay: true, refs: [] as { sourceId: string; revision: number }[],
      fuelRefs: [] as { sourceId: string; revision: number }[],
      maintenanceRefs: [] as { sourceId: string; revision: number }[] };
    const completeness = [{ source: "fuel-rate-history", status: "complete" as const }];
    applyFullCostFuelProjectionV1({
      vehicleId,
      fuelPurchases: allPurchases,
      fuelRates: rates,
      fuelIntervals: intervals,
      distanceByDate: new Map([[date, {
        record: { id: "work:daily-business-km:vehicle:" + date, revision: 4 },
        businessKm: 10, entries: [], complete: true,
      }]]),
      activityByDate: new Map([[date, bucket]]),
      correctionRefsBySourceId: new Map(),
      completeness,
    } as never);
    expect(rates[0].effectiveFrom).toBe("2026-12-11");
    expect(bucket.fuelCostPaise).toBe(20_000);
    expect(completeness).toEqual([{ source: "fuel-rate-history", status: "complete" }]);
  });

  it("groups checkpoints completed on the same operational date even across calendar midnight", () => {
    const history = calculateFuelCostRateHistory([
      fuel("opening-1", "2026-12-09T04:00:00.000Z", 100, 10_000),
      fuel("closing-1", "2026-12-10T19:00:00.000Z", 110, 20_000),
      fuel("opening-2", "2026-12-10T20:00:00.000Z", 110, 99_999),
      fuel("closing-2", "2026-12-10T21:00:00.000Z", 120, 30_000),
    ]);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      completionOperationalDate: "2026-12-10",
      effectiveFrom: "2026-12-11",
      cumulativeDistanceKm: 20,
      cumulativeSpendPaise: 50_000,
    });
  });
});
