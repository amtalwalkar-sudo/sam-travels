import { describe, expect, it } from "vitest";
import { applyPerformanceFullCostDriverTargetV1 } from "../packages/domain/src/performance-driver-target-v1";
import { calculatePerformanceV1 } from "../packages/domain/src/performance-calculation-v1";
import type { BreakevenPeriodResultV1 } from "../packages/domain/src/full-cost-breakeven";

const from = "2026-03-15";
const to = "2026-03-16";

function performance() {
  return calculatePerformanceV1({
    businessStartDate: from, periodFrom: from, periodTo: to,
    monthlyDriverTargetPaise: 31_000,
    revenue: [
      { date: from, grossFarePaise: 5_000, cancellationFeePaise: 0, verified: true,
        sourceRefs: [{ sourceId: "fare-1", revision: 1 }] },
      { date: to, grossFarePaise: 6_000, cancellationFeePaise: 0, verified: true,
        sourceRefs: [{ sourceId: "fare-2", revision: 1 }] },
    ],
    costs: [
      { date: from, kind: "fuel", amountPaise: 1_000, verified: true,
        sourceRefs: [{ sourceId: "fuel-1", revision: 1 }] },
      { date: to, kind: "emi", amountPaise: 500, verified: true,
        sourceRefs: [{ sourceId: "emi-1", revision: 1 }] },
    ],
    preBusinessRecovery: [], completeness: [],
  });
}

function fullCost(costs = [1_000, 500], activeDrivingDayCount = 1): BreakevenPeriodResultV1 {
  const daily = [
    { date: from, totalCostPaise: costs[0], costs: {
      fuel: costs[0], maintenance: 0, "platform-fee": 0, "traffic-challan": 0,
      miscellaneous: 0, compliance: 0, emi: 0, "pre-business-manual-recovery": 0,
    }, businessKm: 10, activeDrivingDay: activeDrivingDayCount > 0, complete: true },
    { date: to, totalCostPaise: costs[1], costs: {
      fuel: 0, maintenance: 0, "platform-fee": 0, "traffic-challan": 0,
      miscellaneous: 0, compliance: 0, emi: costs[1], "pre-business-manual-recovery": 0,
    }, businessKm: 0, activeDrivingDay: false, complete: true },
  ];
  const available = (componentId: string, value = 0) => ({
    componentId, status: "available" as const, value, provenance: [], period: { from, to },
  });
  const summary = {
    status: "complete" as const, verifiedSubtotalPaise: costs[0] + costs[1],
    totalCostPaise: costs[0] + costs[1],
    daily: daily.map(row => ({ date: row.date, verifiedSubtotalPaise: row.totalCostPaise,
      totalCostPaise: row.totalCostPaise, complete: true })),
    weekly: [], monthly: [{ period: "2026-03", from, to,
      verifiedSubtotalPaise: costs[0] + costs[1], totalCostPaise: costs[0] + costs[1], complete: true }],
    yearly: [], withheldReasons: [],
  };
  return {
    operatingBreakeven: summary,
    fullCostBreakeven: summary,
    componentResults: {
      fuel: available("fuel", costs[0]), maintenance: available("maintenance"),
      "platform-fees": available("platform-fees"), "paid-challans": available("paid-challans"),
      "miscellaneous-expenses": available("miscellaneous-expenses"), compliance: available("compliance"),
      emi: available("emi", costs[1]), "confirmed-business-distance": available("confirmed-business-distance", 10),
      "active-driving-days": available("active-driving-days", activeDrivingDayCount),
      "pre-business-recovery": available("pre-business-recovery", 0),
    },
    sharedPrerequisites: {
      businessStartDate: { componentId: "business-start-date", status: "available", value: from, provenance: [] },
      vehicleIdentity: { componentId: "vehicle-identity", status: "available", value: "vehicle-1", provenance: [] },
      confirmedBusinessDistance: available("confirmed-business-distance", 10),
    },
    from, to, totalCostPaise: costs[0] + costs[1], activeDrivingDayCount,
    averageBusinessKmPerActiveDrivingDay: activeDrivingDayCount ? 10 / activeDrivingDayCount : null,
    distanceSummary: {
      totalBusinessKm: 10, activeDrivingDayCount,
      averageBusinessKmPerActiveDrivingDay: activeDrivingDayCount ? 10 / activeDrivingDayCount : null,
      complete: true, daily: [], weekly: [], monthly: [],
    },
    daily, weekly: [], monthly: [], yearly: [],
    calculationId: "performance.full-cost-breakeven.v1", calculationVersion: 1,
    provenance: { sourceIds: ["fuel-1", "emi-1"], sourceRevisions: [
      { sourceId: "fuel-1", revision: 1 }, { sourceId: "emi-1", revision: 1 },
    ], completeness: [] },
  } as BreakevenPeriodResultV1;
}

describe("Full-Cost Driver Target integration", () => {
  it("calculates target position from revenue minus reconciled Full-Cost and the fixed monthly surplus target", () => {
    const result = performance();
    const breakeven = fullCost();
    const integrated = applyPerformanceFullCostDriverTargetV1({
      result, revenue: [
        { date: from, grossFarePaise: 5_000, cancellationFeePaise: 0, verified: true, sourceRefs: [{ sourceId: "fare-1", revision: 1 }] },
        { date: to, grossFarePaise: 6_000, cancellationFeePaise: 0, verified: true, sourceRefs: [{ sourceId: "fare-2", revision: 1 }] },
      ], fullCost: { period: breakeven, lifetime: breakeven },
    });
    expect(integrated.period.targetAchievementReadiness.status).toBe("available");
    expect(integrated.period.targetAchievementReadiness.value)
      .toBe(result.period.revenuePaise - breakeven.fullCostBreakeven.totalCostPaise! - result.period.targetPaise!);
    expect(integrated.lifetime.targetAchievementReadiness.status).toBe("available");
    expect(integrated.period.activeDrivingDayReadiness?.status).toBe("available");
    expect(integrated.period.activeDrivingDayCount).toBe(1);
    expect(integrated.passbook.actualEligibleSurplusPaise).toBe(9_500);
  });

  it("withholds target achievement when Full-Cost or its shared prerequisites are missing", () => {
    const result = performance();
    const missing = applyPerformanceFullCostDriverTargetV1({ result, revenue: [], fullCost: {} });
    expect(missing.period.targetAchievementReadiness.status).toBe("unavailable");
    expect("value" in missing.period.targetAchievementReadiness).toBe(false);
    const incomplete = fullCost();
    const broken = { ...incomplete, componentResults: {
      ...incomplete.componentResults,
      maintenance: { componentId: "maintenance", status: "incomplete" as const,
        reason: "maintenance accrual missing", provenance: [] },
    } };
    const withheld = applyPerformanceFullCostDriverTargetV1({
      result, revenue: [], fullCost: { period: broken, lifetime: broken },
    });
    expect(withheld.period.targetAchievementReadiness.status).toBe("incomplete");
    expect("value" in withheld.period.targetAchievementReadiness).toBe(false);
  });

  it("accepts an evidenced zero-active-day period without prorating the monthly target", () => {
    const result = performance();
    const noActiveDays = fullCost([1_000, 500], 0);
    const integrated = applyPerformanceFullCostDriverTargetV1({
      result, revenue: [
        { date: from, grossFarePaise: 5_000, cancellationFeePaise: 0, verified: true, sourceRefs: [{ sourceId: "fare-1", revision: 1 }] },
        { date: to, grossFarePaise: 6_000, cancellationFeePaise: 0, verified: true, sourceRefs: [{ sourceId: "fare-2", revision: 1 }] },
      ], fullCost: { period: noActiveDays, lifetime: noActiveDays },
    });
    expect(integrated.period.targetAchievementReadiness.status).toBe("available");
    expect(integrated.period.targetPaise).toBe(result.period.targetPaise);
    expect(noActiveDays.activeDrivingDayCount).toBe(0);
    expect(integrated.period.activeDrivingDayReadiness?.status).toBe("available");
    expect(integrated.period.activeDrivingDayCount).toBe(0);
  });

  it("withholds target achievement when active-working-day evidence is missing", () => {
    const result = performance();
    const complete = fullCost();
    const missingDistance = {
      ...complete,
      componentResults: {
        ...complete.componentResults,
        "confirmed-business-distance": {
          componentId: "confirmed-business-distance", status: "unavailable" as const,
          reason: "Work distance evidence missing", provenance: [],
        },
        "active-driving-days": {
          componentId: "active-driving-days", status: "unavailable" as const,
          reason: "Work distance evidence missing", provenance: [],
        },
      },
      sharedPrerequisites: {
        ...complete.sharedPrerequisites,
        confirmedBusinessDistance: {
          componentId: "confirmed-business-distance", status: "unavailable" as const,
          reason: "Work distance evidence missing", provenance: [],
        },
      },
      distanceSummary: { ...complete.distanceSummary, complete: false },
    } as BreakevenPeriodResultV1;
    const integrated = applyPerformanceFullCostDriverTargetV1({
      result, revenue: [], fullCost: { period: missingDistance, lifetime: missingDistance },
    });
    expect(integrated.period.targetAchievementReadiness.status).toBe("unavailable");
    expect("value" in integrated.period.targetAchievementReadiness).toBe(false);
    expect(integrated.period.targetAchievementReadiness.reason).toContain("Work distance evidence missing");
  });

  it("withholds target achievement when revenue is unavailable", () => {
    const result = performance();
    const unavailableRevenue = {
      ...result,
      sourceReadiness: {
        ...result.sourceReadiness,
        revenue: { componentId: "revenue", status: "unavailable" as const,
          reason: "trip financial read failed", provenance: [], period: { from, to } },
      },
    };
    const breakeven = fullCost();
    const integrated = applyPerformanceFullCostDriverTargetV1({
      result: unavailableRevenue, revenue: [], fullCost: { period: breakeven, lifetime: breakeven },
    });
    expect(integrated.period.targetAchievementReadiness.status).toBe("unavailable");
    expect("value" in integrated.period.targetAchievementReadiness).toBe(false);
  });

  it("withholds target achievement when the configured monthly target source fails", () => {
    const result = performance();
    const unavailableTarget = {
      ...result,
      sourceReadiness: {
        ...result.sourceReadiness,
        driverTarget: { componentId: "driver-target", status: "unavailable" as const,
          reason: "admin target settings unavailable", provenance: [], period: { from, to } },
      },
    };
    const breakeven = fullCost();
    const integrated = applyPerformanceFullCostDriverTargetV1({
      result: unavailableTarget, revenue: [], fullCost: { period: breakeven, lifetime: breakeven },
    });
    expect(integrated.period.targetAchievementReadiness.status).toBe("unavailable");
    expect(integrated.period.targetAchievementReadiness.reason).toContain("admin target settings unavailable");
    expect("value" in integrated.period.targetAchievementReadiness).toBe(false);
  });

  it("rejects daily cost mismatches and mixed period/lifetime source revisions", () => {
    const result = performance();
    const mismatchedCosts = fullCost([1_001, 500]);
    const mismatch = applyPerformanceFullCostDriverTargetV1({
      result, revenue: [], fullCost: { period: mismatchedCosts, lifetime: mismatchedCosts },
    });
    expect(mismatch.period.targetAchievementReadiness.status).toBe("incomplete");
    const period = fullCost();
    const lifetime = {
      ...fullCost(),
      provenance: { sourceIds: ["fuel-1", "emi-1"], sourceRevisions: [
        { sourceId: "fuel-1", revision: 2 }, { sourceId: "emi-1", revision: 1 },
      ], completeness: [] },
    } as BreakevenPeriodResultV1;
    const mixed = applyPerformanceFullCostDriverTargetV1({
      result, revenue: [], fullCost: { period, lifetime },
    });
    expect(mixed.lifetime.targetAchievementReadiness.status).toBe("incomplete");
    expect("value" in mixed.lifetime.targetAchievementReadiness).toBe(false);
  });
});
