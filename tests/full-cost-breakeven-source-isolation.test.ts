import { describe, expect, it } from "vitest";
import { FullCostBreakevenService } from "../packages/application/src/full-cost-breakeven-service";

describe("Full-Cost independent Fuel and Maintenance reads", () => {
  it("keeps confirmed Maintenance available when Fuel purchase and rate reads fail", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-01";
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const maintenanceRead = {
      accruals: [{
        id: "maintenance-accrual-independent", revision: 2,
        data: {
          operationalDate, businessKm: 100, amountPaise: 2_000,
          rateEffectiveFrom: "2026-10-31", ratePaisePerKm: 20,
          dailyBusinessKmRecordId: dailyId, dailyBusinessKmRevision: 4,
        },
      }],
      visits: [], expenses: [],
      rateHistory: [{
        effectiveFrom: "2026-10-31", ratePaisePerKm: 20,
        savedAt: "2026-10-31T00:00:00.000Z", isDefault: true,
      }],
      rateHistoryRecord: { id: "maintenance-rate-history-independent", revision: 3 },
    };
    let maintenanceReads = 0;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => { maintenanceReads++; return maintenanceRead; } } as never,
      {
        listExpenseEntries: async () => [],
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => { throw new Error("fuel_purchase_store_unavailable"); },
        listFuelCostRateHistory: async () => { throw new Error("fuel_rate_store_unavailable"); },
      } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [{
        id: dailyId, revision: 4,
        data: {
          schemaVersion: 1, kind: "daily_business_kilometres", vehicleId,
          operationalDate, totalBusinessKm: 100, unallocatedBusinessKm: 0,
          entries: [{ shiftId: "shift-1", allocationStatus: "allocated", businessKm: 100 }],
        },
      }] } as never,
    );

    const result = await service.calculate(operationalDate, operationalDate);

    expect(maintenanceReads).toBe(1);
    expect(result.componentResults.maintenance).toMatchObject({
      status: "available", value: 2_000,
    });
    expect("value" in result.componentResults.fuel).toBe(false);
    expect(result.componentResults.fuel).toMatchObject({
      status: "unavailable",
      reason: expect.stringContaining("Fuel purchase or rate-history read failed"),
    });
    expect(result.daily[0].costs.maintenance).toBe(2_000);
  });
});
