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

  it("withholds Work distance after a snapshot/read failure without erasing dated and fixed costs", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    let calls = 0;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{ id: "platform-fee-1", revision: 1,
          data: { sourceKind: "platform_fee", businessDate: "2026-11-01", amountPaise: 100,
            effect: "charge", alreadyNettedFromIncome: false } }],
        listDailyExpenseOutputs: async () => [{ businessDate: "2026-11-01", platformFeesPaise: 100,
          trafficChallansPaise: 0, miscellaneousPaise: 0, sourceIds: ["platform-fee-1"], sourceRevisions: [1] }],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 2,
        result: { sources: [{ sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1,
          disposition: "allocated", daily: [{ date: "2026-11-01", amountPaise: 500,
            sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1 }] }] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => {
        calls += 1;
        if (calls === 2) throw new Error("work_records_unavailable");
        return [];
      } } as never,
    );
    const result = await service.calculate("2026-11-01", "2026-11-01");
    expect(result.componentResults["platform-fees"]).toMatchObject({ status: "available", value: 100 });
    expect(result.componentResults.emi).toMatchObject({ status: "available", value: 500 });
    expect(result.componentResults.fuel).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("work_records_unavailable"),
    });
    expect(result.componentResults.maintenance.status).toBe("unavailable");
    expect(result.sharedPrerequisites.confirmedBusinessDistance).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("work_records_unavailable"),
    });
    expect(result.componentResults["active-driving-days"].status).toBe("unavailable");
    expect(result.daily[0].complete).toBe(false);
  });

  it("fails closed when vehicle identity or the shared business-start allocation cannot be read", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const expenses = {
      listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
      listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [],
    } as never;
    const maintenance = { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never;
    const trips = { submittedTripFinancialRecords: async () => [] } as never;
    const records = { list: async () => [] } as never;
    const vehicleFailure = new FullCostBreakevenService(
      { list: async () => { throw new Error("vehicle_identity_store_unavailable"); } } as never,
      maintenance, expenses, { getReport: async () => ({ result: { sources: [] } }) } as never,
      trips, records,
    );
    await expect(vehicleFailure.calculate("2026-11-01", "2026-11-01"))
      .rejects.toThrow("full_cost_vehicle_identity_read_unavailable: vehicle_identity_store_unavailable");
    const allocationFailure = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      maintenance, expenses, { getReport: async () => { throw new Error("allocation_snapshot_unavailable"); } } as never,
      trips, records,
    );
    await expect(allocationFailure.calculate("2026-11-01", "2026-11-01"))
      .rejects.toThrow("full_cost_business_start_date_allocation_read_unavailable: allocation_snapshot_unavailable");
  });

  it("fails closed when the shared repository snapshot cannot be captured", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      { listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [] } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => { throw new Error("repository_snapshot_read_unavailable"); } } as never,
    );
    await expect(service.calculate("2026-11-01", "2026-11-01"))
      .rejects.toThrow("full_cost_repository_snapshot_unavailable: repository_snapshot_read_unavailable");
  });

  it("preserves Compliance when the independent EMI allocation read fails", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const complianceReport = {
      businessStartDate: "2026-01-01", businessSettingsSourceId: "business-settings:primary",
      businessSettingsRevision: 4,
      result: { sources: [{ sourceId: "compliance:insurance", sourceKind: "compliance",
        sourceVersion: 2, disposition: "allocated",
        daily: [{ date: "2026-11-01", amountPaise: 300, sourceId: "compliance:insurance",
          sourceKind: "compliance", sourceVersion: 2 }] }] },
    };
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      { listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [] } as never,
      { getReport: async () => { throw new Error("combined_allocation_must_not_be_used"); },
        getEmiReport: async () => { throw new Error("emi_allocation_unavailable"); },
        getComplianceReport: async () => complianceReport } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
    );
    const result = await service.calculate("2026-11-01", "2026-11-01");
    expect(result.componentResults.compliance).toMatchObject({ status: "available", value: 300 });
    expect(result.componentResults.emi).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("emi_allocation_unavailable"),
    });
    expect(result.daily[0].costs.compliance).toBe(300);
  });

  it("preserves EMI when the independent Compliance allocation read fails", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const emiReport = {
      businessStartDate: "2026-01-01", businessSettingsSourceId: "business-settings:primary",
      businessSettingsRevision: 4,
      result: { sources: [{ sourceId: "loan:emi:primary", sourceKind: "emi",
        sourceVersion: 3, disposition: "allocated",
        daily: [{ date: "2026-11-01", amountPaise: 500, sourceId: "loan:emi:primary",
          sourceKind: "emi", sourceVersion: 3 }] }] },
    };
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      { listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [] } as never,
      { getReport: async () => { throw new Error("combined_allocation_must_not_be_used"); },
        getEmiReport: async () => emiReport,
        getComplianceReport: async () => { throw new Error("compliance_allocation_unavailable"); } } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
    );
    const result = await service.calculate("2026-11-01", "2026-11-01");
    expect(result.componentResults.emi).toMatchObject({ status: "available", value: 500 });
    expect(result.componentResults.compliance).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("compliance_allocation_unavailable"),
    });
    expect(result.daily[0].costs.emi).toBe(500);
  });

  it("scopes a correction-reference read failure to its own dated expense category", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{
          id: "platform-fee-1", revision: 1,
          data: { sourceKind: "platform_fee", businessDate: "2026-11-01", amountPaise: 100,
            effect: "charge", alreadyNettedFromIncome: false },
        }, {
          id: "paid-challan-1", revision: 1,
          data: { sourceKind: "traffic_challan", businessDate: "2026-11-01", amountPaise: 50,
            effect: "charge", paymentStatus: "paid" },
        }],
        listDailyExpenseOutputs: async () => [{
          businessDate: "2026-11-01", platformFeesPaise: 100, trafficChallansPaise: 50,
          miscellaneousPaise: 0, sourceIds: ["platform-fee-1", "paid-challan-1"], sourceRevisions: [1, 1],
        }],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [],
        listCorrectionReferences: async (sourceId: string) => {
          if (sourceId === "platform-fee-1") throw new Error("platform_fee_correction_unavailable");
          return [];
        },
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 1,
        result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
    );
    const result = await service.calculate("2026-11-01", "2026-11-01");
    expect(result.componentResults["platform-fees"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("platform_fee_correction_unavailable"),
    });
    expect(result.componentResults["paid-challans"]).toMatchObject({ status: "available", value: 50 });
  });

  it("keeps Operating Breakeven complete when only paid-challan correction evidence fails", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-01";
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{ id: "platform-fee-independent", revision: 1,
          data: { sourceKind: "platform_fee", businessDate: operationalDate, amountPaise: 100, effect: "charge", alreadyNettedFromIncome: false } },
          { id: "paid-challan-correction-failure", revision: 1,
            data: { sourceKind: "traffic_challan", businessDate: operationalDate, amountPaise: 50, effect: "charge", paymentStatus: "paid" } }],
        listDailyExpenseOutputs: async () => [{ businessDate: operationalDate, platformFeesPaise: 100, trafficChallansPaise: 50,
          miscellaneousPaise: 0, sourceIds: ["platform-fee-independent", "paid-challan-correction-failure"], sourceRevisions: [1, 1] }],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [],
        listCorrectionReferences: async (sourceId: string) => {
          if (sourceId === "paid-challan-correction-failure") throw new Error("challan_correction_store_unavailable");
          return [];
        },
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01", businessSettingsSourceId: "business-settings:primary",
        businessSettingsRevision: 1, result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [{ id: dailyId, revision: 1,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId, operationalDate,
          totalBusinessKm: 0, unallocatedBusinessKm: 0, entries: [] } }] } as never,
    );
    const result = await service.calculate(operationalDate, operationalDate);
    expect(result.componentResults["platform-fees"]).toMatchObject({ status: "available", value: 100 });
    expect(result.componentResults["paid-challans"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("challan_correction_store_unavailable"),
    });
    expect(result.operatingBreakeven).toMatchObject({ status: "complete", totalCostPaise: 100 });
    expect(result.fullCostBreakeven.status).toBe("unavailable");
    expect("totalCostPaise" in result.fullCostBreakeven).toBe(false);
  });

});
