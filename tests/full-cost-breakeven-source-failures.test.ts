import { describe, expect, it } from "vitest";
import { FullCostBreakevenService } from "../packages/application/src/full-cost-breakeven-service";

describe("FullCostBreakevenService source failure isolation", () => {
  it("isolates a failed dated-expense read while retaining independent EMI and Compliance allocations", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => { throw new Error("expense_entries_unavailable"); },
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 2,
        result: { sources: [
          { sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1, disposition: "allocated",
            daily: [{ date: "2026-11-01", amountPaise: 500, sourceId: "loan:emi:1",
              sourceKind: "emi", sourceVersion: 1 }] },
          { sourceId: "compliance:1", sourceKind: "compliance", sourceVersion: 1, disposition: "allocated",
            daily: [{ date: "2026-11-01", amountPaise: 300, sourceId: "compliance:1",
              sourceKind: "compliance", sourceVersion: 1 }] },
        ] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [] } as never,
    );
    const result = await service.calculate("2026-11-01", "2026-11-01");
    expect(result.componentResults.emi).toMatchObject({ status: "available", value: 500 });
    expect(result.componentResults.compliance).toMatchObject({ status: "available", value: 300 });
    expect(result.componentResults["platform-fees"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("expense_entries_unavailable"),
    });
    expect(result.componentResults["paid-challans"].status).toBe("unavailable");
    expect(result.daily[0].complete).toBe(false);
  });

  it("keeps dated expenses and fixed allocations while withholding trip-dependent readiness after a trip read failure", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-01";
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{
          id: "platform-fee-1", revision: 1,
          data: { sourceKind: "platform_fee", businessDate: operationalDate, amountPaise: 100,
            effect: "charge", alreadyNettedFromIncome: false },
        }],
        listDailyExpenseOutputs: async () => [{
          businessDate: operationalDate, platformFeesPaise: 100, trafficChallansPaise: 0,
          miscellaneousPaise: 0, sourceIds: ["platform-fee-1"], sourceRevisions: [1],
        }],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 2,
        result: { sources: [{ sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1,
          disposition: "allocated", daily: [{ date: operationalDate, amountPaise: 500,
            sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1 }] }] } }) } as never,
      { submittedTripFinancialRecords: async () => { throw new Error("trip_financial_read_unavailable"); } } as never,
      { list: async () => [{
        id: dailyId, revision: 3,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId,
          operationalDate, totalBusinessKm: 0, unallocatedBusinessKm: 0, entries: [] },
      }] } as never,
    );
    const result = await service.calculate(operationalDate, operationalDate);
    expect(result.componentResults["platform-fees"]).toMatchObject({ status: "available", value: 100 });
    expect(result.componentResults.emi).toMatchObject({ status: "available", value: 500 });
    expect(result.componentResults["miscellaneous-expenses"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("trip_financial_read_unavailable"),
    });
    expect(result.componentResults["active-driving-days"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("trip_financial_read_unavailable"),
    });
    expect(result.sharedPrerequisites.confirmedBusinessDistance.status).toBe("available");
    expect(result.daily[0].complete).toBe(false);
  });

});
