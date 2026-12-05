import { describe, expect, it } from "vitest";
import { FullCostBreakevenService } from "../packages/application/src/full-cost-breakeven-service";
import { calculateFuelIntervals } from "../packages/features/business-expenses";

describe("Full-Cost historical Fuel integration", () => {
  it("integrates completed Fuel intervals against confirmed Work odometer segments with source provenance", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-02";
    const at = (time: string) => operationalDate + "T" + time + ":00.000Z";
    const purchases = [
      { id: "fuel-open", revision: 1, data: { schemaVersion: 1, kind: "fuel_purchase", id: "fuel-open",
        revision: 1, businessDate: operationalDate, occurredAt: at("07:00"), vehicleId,
        odometerKm: 100, pricePaisePerKg: 10_000, amountPaise: 99_999, partialRefill: false } },
      { id: "fuel-partial", revision: 2, data: { schemaVersion: 1, kind: "fuel_purchase", id: "fuel-partial",
        revision: 2, businessDate: operationalDate, occurredAt: at("09:00"), vehicleId,
        odometerKm: 120, pricePaisePerKg: 10_000, amountPaise: 2_000, partialRefill: true } },
      { id: "fuel-close", revision: 1, data: { schemaVersion: 1, kind: "fuel_purchase", id: "fuel-close",
        revision: 1, businessDate: operationalDate, occurredAt: at("12:00"), vehicleId,
        odometerKm: 150, pricePaisePerKg: 10_000, amountPaise: 3_000, partialRefill: false } },
    ];
    const intervals = calculateFuelIntervals(purchases.map(item => item.data as never));
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [],
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => purchases,
        listFuelCostRateHistory: async () => [],
        listFuelIntervalOutputs: async () => intervals,
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 3,
        result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [{
        id: dailyId, revision: 7,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId, operationalDate,
          totalBusinessKm: 40, unallocatedBusinessKm: 0, entries: [{
            shiftId: "shift-historical-fuel", allocationStatus: "allocated", businessKm: 40,
            shiftStartEventId: "work-shift-start", shiftEndEventId: "work-shift-end",
            shiftStartedAt: at("08:00"), shiftEndedAt: at("11:00"),
            startOdometerKm: 100, endOdometerKm: 140,
          }] },
      }] } as never,
    );
    const result = await service.calculate(operationalDate, operationalDate);
    expect(result.daily[0].costs.fuel).toBe(4_000);
    expect(result.componentResults.fuel).toMatchObject({ status: "available", value: 4_000 });
    expect(result.componentResults.fuel.provenance.map(ref => ref.sourceId)).toEqual(
      expect.arrayContaining(["fuel-partial", "fuel-close", dailyId, "work-shift-start", "work-shift-end"]),
    );
    expect(result.componentResults.maintenance.status).not.toBe("unavailable");
    expect(result.provenance.completeness).not.toContainEqual(expect.objectContaining({
      source: "fuel-rate-history", status: "incomplete",
    }));
  });
});
