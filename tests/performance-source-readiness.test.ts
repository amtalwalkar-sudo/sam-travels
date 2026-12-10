import { describe, expect, it, vi } from "vitest";
import { PerformanceCalculationServiceV1, type PerformanceCalculationReadModelsV1 } from "../packages/application/src/performance-calculation-service";
import { PerformanceCompletenessCompositeV1 } from "../packages/application/src/performance-operating-cost-adapter";

function sources(): PerformanceCalculationReadModelsV1 {
  return {
    businessSettings: { getBusinessStartDate: async () => "2026-03-15" },
    driverTarget: { getMonthlyTargetPaise: async () => 31_000 },
    revenue: { listVerifiedDailyRevenue: async () => [{ date: "2026-03-16", grossFarePaise: 10_000, cancellationFeePaise: 500, verified: true, sourceRefs: [{ sourceId: "trip", revision: 1 }] }] },
    operatingCosts: { listDailyCosts: async () => [{ date: "2026-03-16", kind: "fuel" as const, amountPaise: 1_000, verified: true, sourceRefs: [{ sourceId: "fuel", revision: 1 }] }] },
    emi: { listDailyEmiAllocations: async () => [{ date: "2026-03-16", kind: "emi" as const, amountPaise: 2_000, verified: true, sourceRefs: [{ sourceId: "emi", revision: 1 }] }] },
    compliance: { listDailyComplianceAllocations: async () => [{ date: "2026-03-16", kind: "compliance" as const, amountPaise: 500, verified: true, sourceRefs: [{ sourceId: "compliance", revision: 1 }] }] },
    manualPreBusinessCosts: { listDailyManualRecovery: async () => [{ date: "2026-03-16", sourceId: "manual", revision: 1, amountPaise: 1_800, note: "setup", origin: "manual" as const, sourceRefs: [{ sourceId: "manual", revision: 1 }] }] },
    completeness: { getCompleteness: async () => [{ source: "all", status: "complete" as const }] },
  };
}

describe("Performance source readiness propagation", () => {
  it("distinguishes a successfully read empty collection from an unavailable source", async () => {
    const readModels = sources();
    readModels.operatingCosts.listDailyCosts = async () => [];
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "available", value: 0 });
    expect(result.sourceReadiness.fuel).toHaveProperty("value", 0);
  });

  it("isolates completeness failures by source while retaining other completeness results", async () => {
    const composite = new PerformanceCompletenessCompositeV1([
      { getCompleteness: async () => { throw new Error("operating_completeness_unavailable"); } },
      { getCompleteness: async () => [{ source: "revenue-records", status: "complete" as const }] },
    ], ["operating-costs", "revenue"]);
    const result = await composite.getCompleteness("2026-03-16", "2026-03-16");
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "source-completeness:operating-costs", status: "unavailable" }),
      expect.objectContaining({ source: "revenue-records", status: "complete" }),
    ]));
  });
  it("withholds Revenue when its own completeness projection is incomplete", async () => {
    const readModels = sources();
    readModels.completeness.getCompleteness = async () => [
      { source: "trip-financials-and-backfills", status: "incomplete", detail: "Unresolved trip financial record" },
      { source: "maintenance-accruals", status: "complete" },
      { source: "fuel-rate-history", status: "complete" },
      { source: "business-expenses", status: "complete" },
    ];
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.revenue).toMatchObject({
      status: "incomplete", reason: "Unresolved trip financial record",
    });
    expect(result.sourceReadiness.revenue).not.toHaveProperty("value");
    expect(result.sourceReadiness.fuel.status).toBe("available");
    expect(result.sourceReadiness.maintenance.status).toBe("available");
    expect(result.period.profitReadiness.status).toBe("unavailable");
  });
  it("keeps Maintenance available when Fuel readiness is unavailable", async () => {
    const readModels = sources();
    readModels.operatingCosts.listDailyCosts = async () => [
      { date: "2026-03-16", kind: "fuel", amountPaise: 0, verified: true, sourceRefs: [] },
      { date: "2026-03-16", kind: "maintenance", amountPaise: 2_000, verified: true, sourceRefs: [{ sourceId: "maintenance", revision: 1 }] },
      { date: "2026-03-16", kind: "platform-fee", amountPaise: 300, verified: true, sourceRefs: [{ sourceId: "platform", revision: 1 }] },
    ];
    readModels.completeness.getCompleteness = async () => [
      { source: "fuel-rate-history", status: "unavailable", detail: "Fuel rate history unavailable" },
      { source: "maintenance-accruals", status: "complete" },
      { source: "business-expenses", status: "complete" },
    ];
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "unavailable", reason: "Fuel rate history unavailable" });
    expect(result.sourceReadiness.fuel).not.toHaveProperty("value");
    expect(result.sourceReadiness.maintenance).toMatchObject({ status: "available", value: 2_000 });
    expect(result.sourceReadiness.datedOperatingCosts).toMatchObject({ status: "available", value: 300 });
  });
  it("keeps Fuel available when Maintenance accrual readiness is unavailable", async () => {
    const readModels = sources();
    readModels.operatingCosts.listDailyCosts = async () => [
      { date: "2026-03-16", kind: "fuel", amountPaise: 1_000, verified: true,
        sourceRefs: [{ sourceId: "fuel", revision: 2 }] },
      { date: "2026-03-16", kind: "maintenance", amountPaise: 0, verified: true,
        sourceRefs: [] },
      { date: "2026-03-16", kind: "platform-fee", amountPaise: 300, verified: true,
        sourceRefs: [{ sourceId: "platform", revision: 1 }] },
    ];
    readModels.completeness.getCompleteness = async () => [
      { source: "maintenance-accruals", status: "unavailable", detail: "Maintenance accrual store unavailable" },
      { source: "fuel-rate-history", status: "complete" },
      { source: "business-expenses", status: "complete" },
    ];
    const result = await new PerformanceCalculationServiceV1(readModels).calculate(
      "2026-03-16", "2026-03-16",
    );
    expect(result.sourceReadiness.maintenance).toMatchObject({
      status: "unavailable", reason: "Maintenance accrual store unavailable",
    });
    expect(result.sourceReadiness.maintenance).not.toHaveProperty("value");
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "available", value: 1_000 });
    expect(result.sourceReadiness.datedOperatingCosts).toMatchObject({ status: "available", value: 300 });
  });

  it("marks a successfully read but incomplete source as incomplete without a value", async () => {
    const readModels = sources();
    readModels.completeness.getCompleteness = async () => [
      { source: "maintenance", status: "incomplete", detail: "Daily accrual pending" },
    ];
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.sourceCompleteness).toMatchObject({
      status: "incomplete", reason: "maintenance: Daily accrual pending",
    });
    expect(result.sourceReadiness.sourceCompleteness).not.toHaveProperty("value");
    expect(result.sourceReadiness.revenue.status).toBe("available");
  });
  it("keeps revenue and cost results when the Driver Target setting is unavailable", async () => {
    const readModels = sources();
    readModels.driverTarget.getMonthlyTargetPaise = vi.fn(async () => { throw new Error("driver_target_unavailable"); });
    const result = await new PerformanceCalculationServiceV1(readModels).calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.driverTarget).toMatchObject({
      status: "unavailable", reason: "driver_target_unavailable",
    });
    expect(result.sourceReadiness.driverTarget).not.toHaveProperty("value");
    expect(result.sourceReadiness.revenue).toMatchObject({ status: "available", value: 10_500 });
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "available", value: 1_000 });
    expect(result.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });
    expect(result.sourceReadiness.compliance).toMatchObject({ status: "available", value: 500 });
    expect(result.period.profitReadiness.status).toBe("available");
    expect(result.lifetime.profitReadiness.status).toBe("available");
    expect("value" in result.period.profitReadiness).toBe(true);
    expect("value" in result.lifetime.profitReadiness).toBe(true);
    expect(result.period.targetAchievementReadiness.status).toBe("unavailable");
    expect(result.lifetime.targetAchievementReadiness.status).toBe("unavailable");
    expect("value" in result.period.targetAchievementReadiness).toBe(false);
    expect("value" in result.lifetime.targetAchievementReadiness).toBe(false);
    expect(result.period).not.toHaveProperty("targetPaise");
    expect(result.lifetime).not.toHaveProperty("targetPaise");
  });
  it("keeps independent source outcomes and withholds only dependent aggregates", async () => {
    const operating = sources();
    operating.operatingCosts.listDailyCosts = vi.fn(async () => { throw new Error("operating_unavailable"); });
    const operatingResult = await new PerformanceCalculationServiceV1(operating).calculate("2026-03-16", "2026-03-16");
    expect(operatingResult.sourceReadiness.fuel).toMatchObject({ status: "unavailable", reason: "operating_unavailable" });
    expect(operatingResult.sourceReadiness.fuel).not.toHaveProperty("value");
    expect(operatingResult.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });
    expect(operatingResult.sourceReadiness.compliance).toMatchObject({ status: "available", value: 500 });
    expect(operatingResult.period.profitReadiness.status).toBe("unavailable");

    const compliance = sources();
    compliance.compliance.listDailyComplianceAllocations = vi.fn(async () => { throw new Error("compliance_unavailable"); });
    const complianceResult = await new PerformanceCalculationServiceV1(compliance).calculate("2026-03-16", "2026-03-16");
    expect(complianceResult.sourceReadiness.compliance).toMatchObject({ status: "unavailable", reason: "compliance_unavailable" });
    expect(complianceResult.sourceReadiness.compliance).not.toHaveProperty("value");
    expect(complianceResult.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });

    const manual = sources();
    manual.manualPreBusinessCosts.listDailyManualRecovery = vi.fn(async () => { throw new Error("manual_unavailable"); });
    const manualResult = await new PerformanceCalculationServiceV1(manual).calculate("2026-03-16", "2026-03-16");
    expect(manualResult.sourceReadiness.manualPreBusinessCosts).toMatchObject({ status: "unavailable", reason: "manual_unavailable" });
    expect(manualResult.sourceReadiness.manualPreBusinessCosts).not.toHaveProperty("value");
    expect(manualResult.sourceReadiness.revenue).toMatchObject({ status: "available", value: 10_500 });

    const completeness = sources();
    completeness.completeness.getCompleteness = vi.fn(async () => { throw new Error("completeness_unavailable"); });
    const completenessResult = await new PerformanceCalculationServiceV1(completeness).calculate("2026-03-16", "2026-03-16");
    expect(completenessResult.sourceReadiness.sourceCompleteness).toMatchObject({ status: "unavailable", reason: "completeness_unavailable" });
    expect(completenessResult.sourceReadiness.sourceCompleteness).not.toHaveProperty("value");
    expect(completenessResult.sourceReadiness.revenue.status).toBe("available");
    expect(completenessResult.period.profitReadiness.status).toBe("unavailable");
  });

  it("withholds unverified revenue subtotal while retaining independently verified costs", async () => {
    const readModels = sources();
    readModels.revenue.listVerifiedDailyRevenue = async () => [{
      date: "2026-03-16", grossFarePaise: 10_000, cancellationFeePaise: 500,
      verified: false, sourceRefs: [{ sourceId: "unverified-trip", revision: 1 }],
    }];
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.revenue).toMatchObject({
      status: "incomplete",
      reason: expect.stringContaining("unverified"),
    });
    expect(result.sourceReadiness.revenue).not.toHaveProperty("value");
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "available", value: 1_000 });
    expect(result.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });
    expect(result.sourceReadiness.compliance).toMatchObject({ status: "available", value: 500 });
    expect(result.period.profitReadiness.status).toBe("unavailable");
    expect("value" in result.period.profitReadiness).toBe(false);
  });

  it("withholds unverified cost subtotal while retaining verified revenue and other costs", async () => {
    const readModels = sources();
    readModels.operatingCosts.listDailyCosts = async () => [
      { date: "2026-03-16", kind: "fuel", amountPaise: 1_000, verified: false,
        sourceRefs: [{ sourceId: "unverified-fuel", revision: 1 }] },
      { date: "2026-03-16", kind: "maintenance", amountPaise: 2_000, verified: true,
        sourceRefs: [{ sourceId: "maintenance", revision: 1 }] },
    ];
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.revenue).toMatchObject({ status: "available", value: 10_500 });
    expect(result.sourceReadiness.fuel).toMatchObject({
      status: "incomplete",
      reason: expect.stringContaining("unverified"),
    });
    expect(result.sourceReadiness.fuel).not.toHaveProperty("value");
    expect(result.sourceReadiness.maintenance).toMatchObject({ status: "available", value: 2_000 });
    expect(result.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });
    expect(result.period.profitReadiness.status).toBe("unavailable");
    expect("value" in result.period.profitReadiness).toBe(false);
  });

});
