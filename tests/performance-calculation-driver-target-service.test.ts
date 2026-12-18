import { describe, expect, it, vi } from "vitest";
import { PerformanceCalculationServiceV1, type PerformanceCalculationReadModelsV1 } from "../packages/application/src/performance-calculation-service";
import type { BreakevenPeriodResultV1 } from "../packages/domain/src/full-cost-breakeven";
import { PerformanceOperatingCostAdapterV1 } from "../packages/application/src/performance-operating-cost-adapter";
import type { FullCostBreakevenSourceProjectionV1 } from "../packages/application/src/full-cost-breakeven-source-projection";

function breakeven(from: string, to: string): BreakevenPeriodResultV1 {
  const dates: string[] = [];
  for (let cursor = from; cursor <= to; cursor = new Date(Date.parse(cursor + "T00:00:00Z") + 86_400_000).toISOString().slice(0, 10)) {
    dates.push(cursor);
  }
  const daily = dates.map(date => ({
    date, totalCostPaise: date === "2026-03-16" ? 3_500 : 0,
    costs: { fuel: date === "2026-03-16" ? 1_000 : 0, maintenance: 0,
      "platform-fee": 0, "traffic-challan": 0, miscellaneous: 0,
      compliance: date === "2026-03-16" ? 500 : 0,
      emi: date === "2026-03-16" ? 2_000 : 0,
      "pre-business-manual-recovery": 0 },
    businessKm: 0, activeDrivingDay: false, complete: true,
  }));
  const available = (componentId: string, value = 0) => ({
    componentId, status: "available" as const, value, provenance: [], period: { from, to },
  });
  const sourceRevisions = [
    { sourceId: "fuel-source", revision: 1 },
    { sourceId: "emi-source", revision: 1 },
    { sourceId: "compliance-source", revision: 1 },
  ];
  const summary = {
    status: "complete" as const, verifiedSubtotalPaise: 3_500, totalCostPaise: 3_500,
    daily: daily.map(row => ({ date: row.date, verifiedSubtotalPaise: row.totalCostPaise,
      totalCostPaise: row.totalCostPaise, complete: true })),
    weekly: [], monthly: [{ period: "2026-03", from, to, verifiedSubtotalPaise: 3_500,
      totalCostPaise: 3_500, complete: true }], yearly: [], withheldReasons: [],
  };
  return {
    operatingBreakeven: summary,
    fullCostBreakeven: summary,
    componentResults: {
      fuel: available("fuel", 1_000), maintenance: available("maintenance"),
      "platform-fees": available("platform-fees"), "paid-challans": available("paid-challans"),
      "miscellaneous-expenses": available("miscellaneous-expenses"),
      compliance: available("compliance", 500), emi: available("emi", 2_000),
      "confirmed-business-distance": available("confirmed-business-distance", 0),
      "active-driving-days": available("active-driving-days", 0),
      "pre-business-recovery": available("pre-business-recovery", 0),
    },
    sharedPrerequisites: {
      businessStartDate: { componentId: "business-start-date", status: "available", value: "2026-03-15", provenance: [] },
      vehicleIdentity: { componentId: "vehicle-identity", status: "available", value: "vehicle-1", provenance: [] },
      confirmedBusinessDistance: available("confirmed-business-distance", 0),
    },
    from, to, totalCostPaise: 3_500, activeDrivingDayCount: 0,
    averageBusinessKmPerActiveDrivingDay: null,
    distanceSummary: { totalBusinessKm: 0, activeDrivingDayCount: 0,
      averageBusinessKmPerActiveDrivingDay: null, complete: true,
      daily: [], weekly: [], monthly: [] },
    daily, weekly: [], monthly: [{ month: "2026-03", totalCostPaise: 3_500 }], yearly: [],
    calculationId: "performance.full-cost-breakeven.v1", calculationVersion: 1,
    provenance: { sourceIds: sourceRevisions.map(ref => ref.sourceId), sourceRevisions, completeness: [] },
  } as BreakevenPeriodResultV1;
}

describe("Performance service Driver Target orchestration", () => {
  it("uses period and lifetime Full-Cost results to publish reconciled target positions", async () => {
    const calculateFullCost = vi.fn(async (from: string, to: string) => breakeven(from, to));
    const sources: PerformanceCalculationReadModelsV1 = {
      businessSettings: { getBusinessStartDate: async () => "2026-03-15" },
      driverTarget: { getMonthlyTargetPaise: async () => 31_000 },
      revenue: { listVerifiedDailyRevenue: async () => [{
        date: "2026-03-16", grossFarePaise: 10_500, cancellationFeePaise: 0,
        verified: true, sourceRefs: [{ sourceId: "fare-source", revision: 1 }],
      }] },
      operatingCosts: {
        calculateFullCost,
        listDailyCosts: async () => [{
          date: "2026-03-16", kind: "fuel", amountPaise: 1_000, verified: true,
          sourceRefs: [{ sourceId: "fuel-source", revision: 1 }],
        }],
      },
      emi: { listDailyEmiAllocations: async () => [{
        date: "2026-03-16", kind: "emi", amountPaise: 2_000, verified: true,
        sourceRefs: [{ sourceId: "emi-source", revision: 1 }],
      }] },
      compliance: { listDailyComplianceAllocations: async () => [{
        date: "2026-03-16", kind: "compliance", amountPaise: 500, verified: true,
        sourceRefs: [{ sourceId: "compliance-source", revision: 1 }],
      }] },
      manualPreBusinessCosts: { listDailyManualRecovery: async () => [] },
      completeness: { getCompleteness: async () => [{ source: "all", status: "complete" }] },
    };
    const result = await new PerformanceCalculationServiceV1(sources)
      .calculate("2026-03-16", "2026-03-16");
    expect(calculateFullCost).toHaveBeenNthCalledWith(1, "2026-03-16", "2026-03-16");
    expect(calculateFullCost).toHaveBeenNthCalledWith(2, "2026-03-15", "2026-03-16");
    expect(result.period.targetAchievementReadiness.status).toBe("available");
    expect(result.period.targetAchievementReadiness.value).toBe(-10_000);
    expect(result.lifetime.targetAchievementReadiness.status).toBe("available");
    expect(result.lifetime.targetAchievementReadiness.value).toBe(-10_000);
    expect(result.period.monthlyTargetPositions?.[0]).toMatchObject({
      month: "2026-03", revenuePaise: 10_500, fullCostPaise: 3_500,
      targetPaise: 17_000, positionPaise: -10_000,
    });
    expect(result.passbook.actualEligibleSurplusPaise).toBe(7_000);
  });

  it("keeps verified actual P&L available but withholds Driver Target when Full-Cost is incomplete", async () => {
    const complete = breakeven("2026-03-16", "2026-03-16");
    const incomplete = {
      ...complete,
      componentResults: {
        ...complete.componentResults,
        maintenance: {
          componentId: "maintenance", status: "incomplete" as const,
          reason: "maintenance accrual requires review", provenance: [],
        },
      },
    } as BreakevenPeriodResultV1;
    const sources: PerformanceCalculationReadModelsV1 = {
      businessSettings: { getBusinessStartDate: async () => "2026-03-15" },
      driverTarget: { getMonthlyTargetPaise: async () => 31_000 },
      revenue: { listVerifiedDailyRevenue: async () => [{
        date: "2026-03-16", grossFarePaise: 10_500, cancellationFeePaise: 0,
        verified: true, sourceRefs: [{ sourceId: "fare-source", revision: 1 }],
      }] },
      operatingCosts: {
        calculateFullCost: async () => incomplete,
        listDailyCosts: async () => [{
          date: "2026-03-16", kind: "fuel", amountPaise: 1_000, verified: true,
          sourceRefs: [{ sourceId: "fuel-source", revision: 1 }],
        }],
      },
      emi: { listDailyEmiAllocations: async () => [{
        date: "2026-03-16", kind: "emi", amountPaise: 2_000, verified: true,
        sourceRefs: [{ sourceId: "emi-source", revision: 1 }],
      }] },
      compliance: { listDailyComplianceAllocations: async () => [{
        date: "2026-03-16", kind: "compliance", amountPaise: 500, verified: true,
        sourceRefs: [{ sourceId: "compliance-source", revision: 1 }],
      }] },
      manualPreBusinessCosts: { listDailyManualRecovery: async () => [] },
      completeness: { getCompleteness: async () => [{ source: "all", status: "complete" }] },
    };
    const result = await new PerformanceCalculationServiceV1(sources)
      .calculate("2026-03-16", "2026-03-16");

    expect(result.sourceReadiness.revenue).toMatchObject({ status: "available", value: 10_500 });
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "available", value: 1_000 });
    expect(result.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });
    expect(result.sourceReadiness.compliance).toMatchObject({ status: "available", value: 500 });
    expect(result.period.profitReadiness.status).toBe("available");
    expect("value" in result.period.profitReadiness).toBe(true);
    expect(result.period.targetAchievementReadiness).toMatchObject({
      status: "incomplete",
      reason: expect.stringContaining("maintenance accrual requires review"),
    });
    expect("value" in result.period.targetAchievementReadiness).toBe(false);
    expect(result.lifetime.targetAchievementReadiness.status).toBe("incomplete");
    expect("value" in result.lifetime.targetAchievementReadiness).toBe(false);
  });

  it("propagates a historical Fuel correction into only the affected Performance P&L and target outputs", async () => {
    const dates = ["2026-03-16", "2026-03-17"] as const;
    let firstFuelAmountPaise = 4_000;
    let firstFuelRevision = 1;
    const makeProjection = (): FullCostBreakevenSourceProjectionV1 => {
      const dailyActivity = dates.map((date, index) => {
        const fuelRef = { sourceId: index === 0 ? "fuel-purchase-day-one" : "fuel-purchase-day-two",
          revision: index === 0 ? firstFuelRevision : 1 };
        const maintenanceRef = { sourceId: "maintenance-accrual-" + date, revision: 1 };
        const distanceRef = { sourceId: "work:daily-business-km:vehicle-1:" + date, revision: 1 };
        return {
          date, businessKm: 40, activeDrivingDay: true,
          fuelCostPaise: index === 0 ? firstFuelAmountPaise : 5_000,
          maintenanceCostPaise: 800,
          distanceSourceId: distanceRef.sourceId, distanceSourceRevision: distanceRef.revision,
          sourceRefs: [fuelRef, maintenanceRef, distanceRef],
          fuelSourceRefs: [fuelRef], maintenanceSourceRefs: [maintenanceRef],
        };
      });
      const datedCosts = dates.flatMap(date => [
        { date, amountPaise: 500, kind: "emi" as const, sourceId: "emi-" + date,
          sourceRevision: 1, sourceRefs: [{ sourceId: "emi-" + date, revision: 1 }] },
        { date, amountPaise: 600, kind: "compliance" as const, sourceId: "compliance-" + date,
          sourceRevision: 1, sourceRefs: [{ sourceId: "compliance-" + date, revision: 1 }] },
      ]);
      return {
        businessStartDate: dates[0], businessSettingsSourceId: "business-settings:primary",
        businessSettingsRevision: 1, vehicleIdentity: { vehicleId: "vehicle-1", vehicleRevision: 1 },
        dailyActivity, datedCosts,
        completeness: [
          { source: "fuel-rate-history", status: "complete" },
          { source: "maintenance-accruals", status: "complete" },
          { source: "manual-pre-business-costs", status: "complete" },
          { source: "active-driving-day-distance", status: "complete" },
          { source: "active-driving-day-classification", status: "complete" },
          { source: "business-expenses", status: "complete" },
          { source: "platform-fee-corrections", status: "complete" },
          { source: "traffic-challan-corrections", status: "complete" },
          { source: "trip-financials", status: "complete" },
          { source: "historical-trip-backfills", status: "complete" },
          { source: "miscellaneous-expense-corrections", status: "complete" },
          { source: "compliance-allocation", status: "complete" },
          { source: "emi-allocation", status: "complete" },
        ],
      };
    };
    const operatingCosts = new PerformanceOperatingCostAdapterV1({
      getSourceProjection: async () => makeProjection(),
    });
    const sources: PerformanceCalculationReadModelsV1 = {
      businessSettings: { getBusinessStartDate: async () => dates[0] },
      driverTarget: { getMonthlyTargetPaise: async () => 31_000 },
      revenue: { listVerifiedDailyRevenue: async () => dates.map(date => ({
        date, grossFarePaise: 10_000, cancellationFeePaise: 0, verified: true,
        sourceRefs: [{ sourceId: "fare-" + date, revision: 1 }],
      })) },
      operatingCosts,
      emi: { listDailyEmiAllocations: async () => dates.map(date => ({
        date, kind: "emi" as const, amountPaise: 500, verified: true,
        sourceRefs: [{ sourceId: "emi-" + date, revision: 1 }],
      })) },
      compliance: { listDailyComplianceAllocations: async () => dates.map(date => ({
        date, kind: "compliance" as const, amountPaise: 600, verified: true,
        sourceRefs: [{ sourceId: "compliance-" + date, revision: 1 }],
      })) },
      manualPreBusinessCosts: { listDailyManualRecovery: async () => [] },
      completeness: operatingCosts,
    };
    const service = new PerformanceCalculationServiceV1(sources);

    const before = await service.calculate(dates[0], dates[1]);
    expect(before.period.profitReadiness).toMatchObject({ status: "available", value: 7_200 });
    expect(before.period.targetAchievementReadiness).toMatchObject({ status: "available", value: -8_800 });
    expect(before.daily.map(row => row.profitReadiness)).toEqual([
      expect.objectContaining({ status: "available", value: 4_100 }),
      expect.objectContaining({ status: "available", value: 3_100 }),
    ]);
    expect(before.sourceReadiness.fuel).toMatchObject({ status: "available", value: 9_000 });
    expect(before.sourceReadiness.maintenance).toMatchObject({ status: "available", value: 1_600 });

    firstFuelAmountPaise = 4_400;
    firstFuelRevision = 2;
    const after = await service.calculate(dates[0], dates[1]);

    expect(after.period.profitReadiness).toMatchObject({ status: "available", value: 6_800 });
    expect(after.lifetime.profitReadiness).toMatchObject({ status: "available", value: 6_800 });
    expect(after.period.targetAchievementReadiness).toMatchObject({ status: "available", value: -9_200 });
    expect(after.lifetime.targetAchievementReadiness).toMatchObject({ status: "available", value: -9_200 });
    expect(after.daily.map(row => row.profitReadiness)).toEqual([
      expect.objectContaining({ status: "available", value: 3_700 }),
      expect.objectContaining({ status: "available", value: 3_100 }),
    ]);
    expect(after.sourceReadiness.fuel).toMatchObject({ status: "available", value: 9_400 });
    expect(after.sourceReadiness.maintenance).toMatchObject({ status: "available", value: 1_600 });
    expect(after.provenance.sourceRefs).toContainEqual({
      sourceId: "fuel-purchase-day-one", revision: 2,
    });
    expect(after.period.targetAchievementReadiness.provenance).toContainEqual({
      sourceId: "fuel-purchase-day-one", revision: 2,
    });
  });

});