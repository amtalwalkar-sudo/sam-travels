import { describe, expect, it } from "vitest";
import { FullCostBreakevenService } from "../packages/application/src/full-cost-breakeven-service";

const vehicleId = "feature:vehicle:MH01AB1234";
const date = "2026-11-03";
const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + date;

function service(withDistance: boolean) {
  return new FullCostBreakevenService(
    { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
    { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
    {
      listExpenseEntries: async () => [],
      listDailyExpenseOutputs: async () => [],
      listFuelPurchases: async () => [],
      listFuelCostRateHistory: async () => [],
    } as never,
    { getReport: async () => ({
      businessStartDate: "2026-01-01", businessSettingsSourceId: "business-settings:primary",
      businessSettingsRevision: 2, result: { sources: [] },
    }) } as never,
    { submittedTripFinancialRecords: async () => [] } as never,
    { list: async () => withDistance ? [{
      id: dailyId, schemaVersion: 1, createdAt: date + "T05:00:00.000Z",
      updatedAt: date + "T05:00:00.000Z", source: "web", revision: 1,
      data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId,
        operationalDate: date, totalBusinessKm: 0, unallocatedBusinessKm: 0,
        entries: [{ shiftId: "shift-no-rides", businessKm: 0, personalKm: 0, allocationStatus: "allocated" }] },
    }] : [] } as never,
  );
}

describe("Full-Cost zero-distance Maintenance readiness", () => {
  it("recognizes a complete Work day with zero business kilometres as verified zero Maintenance cost", async () => {
    const result = await service(true).calculate(date, date);
    expect(result.activeDrivingDayCount).toBe(0);
    expect(result.distanceSummary.complete).toBe(true);
    expect(result.componentResults["confirmed-business-distance"]).toMatchObject({
      status: "available", value: 0,
    });
    expect(result.componentResults["active-driving-days"]).toMatchObject({
      status: "available", value: 0,
    });
    expect(result.componentResults.maintenance).toMatchObject({
      status: "available", value: 0,
    });
  });

  it("does not infer zero Maintenance when the Work distance source is absent", async () => {
    const result = await service(false).calculate(date, date);
    expect(result.componentResults["confirmed-business-distance"].status).toBe("unavailable");
    expect(result.componentResults["active-driving-days"].status).toBe("unavailable");
    expect(result.componentResults.maintenance.status).toBe("unavailable");
  });
});
