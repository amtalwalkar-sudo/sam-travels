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
  it("rebuilds only the affected Full-Cost date after a historical Fuel purchase correction", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-02";
    const at = (time: string) => operationalDate + "T" + time + ":00.000Z";
    const makePurchase = (id: string, revision: number, time: string, odometerKm: number, partialRefill: boolean, amountPaise: number) => ({
      id, revision, data: { schemaVersion: 1, kind: "fuel_purchase", id, revision, businessDate: operationalDate,
        occurredAt: at(time), vehicleId, odometerKm, pricePaisePerKg: 10_000, amountPaise, partialRefill },
    });
    const opening = makePurchase("fuel-open", 1, "07:00", 100, false, 99_999);
    let correctedPartial = makePurchase("fuel-partial", 1, "09:00", 120, true, 2_000);
    const closing = makePurchase("fuel-close", 1, "12:00", 150, false, 3_000);
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const maintenanceRead = {
      accruals: [{ id: "maintenance-accrual-fixed", revision: 2, data: {
        operationalDate, businessKm: 40, amountPaise: 800, rateEffectiveFrom: "2026-10-01",
        ratePaisePerKm: 20, dailyBusinessKmRecordId: dailyId, dailyBusinessKmRevision: 7,
      } }], visits: [], expenses: [],
      rateHistory: [{ effectiveFrom: "2026-10-01", ratePaisePerKm: 20, savedAt: "2026-10-01T00:00:00.000Z", isDefault: true }],
      rateHistoryRecord: { id: "maintenance-rate-history", revision: 1 },
    };
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => maintenanceRead } as never,
      { listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [opening, correctedPartial, closing],
        listFuelCostRateHistory: async () => [],
        listFuelIntervalOutputs: async () => calculateFuelIntervals([opening, correctedPartial, closing].map(item => item.data as never)),
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01", businessSettingsSourceId: "business-settings:primary",
        businessSettingsRevision: 1, result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [{ id: dailyId, revision: 7, data: { schemaVersion: 1, kind: "daily_business_kilometres",
        vehicleId, operationalDate, totalBusinessKm: 40, unallocatedBusinessKm: 0, entries: [{
          shiftId: "shift-corrected-fuel", allocationStatus: "allocated", businessKm: 40,
          shiftStartEventId: "work-shift-start", shiftEndEventId: "work-shift-end",
          shiftStartedAt: at("08:00"), shiftEndedAt: at("11:00"), startOdometerKm: 100, endOdometerKm: 140,
        }] } }] } as never,
    );
    const first = await service.calculate(operationalDate, operationalDate);
    expect(first.fullCostBreakeven).toMatchObject({ status: "complete", totalCostPaise: 4_800 });
    expect(first.daily[0].costs).toMatchObject({ fuel: 4_000, maintenance: 800 });
    correctedPartial = makePurchase("fuel-partial", 2, "09:00", 120, true, 2_500);
    const retried = await service.calculate(operationalDate, operationalDate);
    expect(retried.fullCostBreakeven).toMatchObject({ status: "complete", totalCostPaise: 5_200 });
    expect(retried.daily[0].costs).toMatchObject({ fuel: 4_400, maintenance: 800 });
    expect(retried.componentResults.fuel.provenance).toContainEqual({ sourceId: "fuel-partial", revision: 2 });
    expect(retried.componentResults.maintenance.value).toBe(800);
  });


  it("rebuilds only the operational date covered by a corrected Fuel interval and preserves the next interval", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const dates = ["2026-11-02", "2026-11-03"] as const;
    const at = (date: string, time: string) => date + "T" + time + ":00.000Z";
    const makePurchase = (id: string, revision: number, date: string, time: string,
      odometerKm: number, partialRefill: boolean, amountPaise: number) => ({
      id, revision, data: { schemaVersion: 1, kind: "fuel_purchase", id, revision, businessDate: date,
        occurredAt: at(date, time), vehicleId, odometerKm, pricePaisePerKg: 10_000, amountPaise, partialRefill },
    });
    const opening = makePurchase("fuel-open", 1, dates[0], "07:00", 100, false, 99_999);
    let correctedPartial = makePurchase("fuel-day-one-partial", 1, dates[0], "09:00", 120, true, 2_000);
    const firstClosing = makePurchase("fuel-day-one-close", 1, dates[0], "12:00", 140, false, 3_000);
    const secondPartial = makePurchase("fuel-day-two-partial", 1, dates[1], "09:00", 160, true, 2_000);
    const secondClosing = makePurchase("fuel-day-two-close", 1, dates[1], "12:00", 180, false, 3_000);
    const purchases = () => [opening, correctedPartial, firstClosing, secondPartial, secondClosing];
    const dailyRecords = dates.map((operationalDate, index) => {
      const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
      const startOdometerKm = index === 0 ? 100 : 140;
      return {
        id: dailyId, revision: 7 + index,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId, operationalDate,
          totalBusinessKm: 40, unallocatedBusinessKm: 0, entries: [{
            shiftId: "shift-" + operationalDate, allocationStatus: "allocated", businessKm: 40,
            shiftStartEventId: "start-" + operationalDate, shiftEndEventId: "end-" + operationalDate,
            shiftStartedAt: at(operationalDate, "08:00"), shiftEndedAt: at(operationalDate, "11:00"),
            startOdometerKm, endOdometerKm: startOdometerKm + 40,
          }] },
      };
    });
    const maintenanceRead = {
      accruals: dates.map((operationalDate, index) => ({
        id: "maintenance-" + operationalDate, revision: 2, data: {
          operationalDate, businessKm: 40, amountPaise: 800, rateEffectiveFrom: "2026-10-01",
          ratePaisePerKm: 20, dailyBusinessKmRecordId: dailyRecords[index].id,
          dailyBusinessKmRevision: 7 + index,
        },
      })),
      visits: [], expenses: [],
      rateHistory: [{ effectiveFrom: "2026-10-01", ratePaisePerKm: 20,
        savedAt: "2026-10-01T00:00:00.000Z", isDefault: true }],
      rateHistoryRecord: { id: "maintenance-rate-history", revision: 1 },
    };
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => maintenanceRead } as never,
      {
        listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => purchases(),
        listFuelCostRateHistory: async () => [],
        listFuelIntervalOutputs: async () => calculateFuelIntervals(purchases().map(item => item.data as never)),
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 1,
        result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => dailyRecords } as never,
    );

    const first = await service.calculate(dates[0], dates[1]);
    expect(first.daily.map(row => row.costs)).toEqual([
      expect.objectContaining({ fuel: 5_000, maintenance: 800 }),
      expect.objectContaining({ fuel: 5_000, maintenance: 800 }),
    ]);
    expect(first.fullCostBreakeven.totalCostPaise).toBe(11_600);

    correctedPartial = makePurchase("fuel-day-one-partial", 2, dates[0], "09:00", 120, true, 2_500);
    const corrected = await service.calculate(dates[0], dates[1]);
    expect(corrected.daily.map(row => row.costs)).toEqual([
      expect.objectContaining({ fuel: 5_500, maintenance: 800 }),
      expect.objectContaining({ fuel: 5_000, maintenance: 800 }),
    ]);
    expect(corrected.fullCostBreakeven.totalCostPaise).toBe(12_100);
    expect(corrected.componentResults.fuel.provenance).toContainEqual({
      sourceId: "fuel-day-one-partial", revision: 2,
    });
    expect(corrected.componentResults.maintenance.value).toBe(1_600);
  });

});