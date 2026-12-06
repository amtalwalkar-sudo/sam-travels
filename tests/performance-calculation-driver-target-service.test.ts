import { describe, expect, it, vi } from "vitest";
import { PerformanceCalculationServiceV1, type PerformanceCalculationReadModelsV1 } from "../packages/application/src/performance-calculation-service";
import type { BreakevenPeriodResultV1 } from "../packages/domain/src/full-cost-breakeven";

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
      emi: date === "2026-03-16" ? 2_000 : 0 },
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
      manualPreBusinessCosts: { listEntries: async () => [] },
      completeness: { getCompleteness: async () => [{ source: "all", status: "complete" }] },
    };
    const result = await new PerformanceCalculationServiceV1(sources)
      .calculate("2026-03-16", "2026-03-16");
    expect(calculateFullCost).toHaveBeenNthCalledWith(1, "2026-03-16", "2026-03-16");
    expect(calculateFullCost).toHaveBeenNthCalledWith(2, "2026-03-15", "2026-03-16");
    expect(result.period.targetAchievementReadiness.status).toBe("available");
    expect(result.period.targetAchievementReadiness.value).toBe(6_000);
    expect(result.lifetime.targetAchievementReadiness.status).toBe("available");
    expect(result.lifetime.targetAchievementReadiness.value).toBe(5_000);
    expect(result.period.monthlyTargetPositions?.[0]).toMatchObject({
      month: "2026-03", revenuePaise: 10_500, fullCostPaise: 3_500,
      targetPaise: 1_000, positionPaise: 6_000,
    });
    expect(result.passbook.actualEligibleSurplusPaise).toBe(7_000);
  });
});
