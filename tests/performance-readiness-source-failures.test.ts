import { describe, expect, it, vi } from "vitest";
import { PerformanceCalculationServiceV1, type PerformanceCalculationReadModelsV1 } from "../packages/application/src/performance-calculation-service";

function sources(): PerformanceCalculationReadModelsV1 {
  return {
    businessSettings: { getBusinessStartDate: vi.fn(async () => "2026-03-15") },
    driverTarget: { getMonthlyTargetPaise: vi.fn(async () => 50_000) },
    revenue: { listVerifiedDailyRevenue: vi.fn(async () => [
      { date: "2026-03-16", grossFarePaise: 10_000, cancellationFeePaise: 500, verified: true,
        sourceRefs: [{ sourceId: "fare", revision: 1 }, { sourceId: "cancel", revision: 1 }] },
    ]) },
    operatingCosts: { listDailyCosts: vi.fn(async () => [
      { date: "2026-03-16", kind: "fuel" as const, amountPaise: 1_000, verified: true,
        sourceRefs: [{ sourceId: "fuel", revision: 1 }] },
    ]) },
    emi: { listDailyEmiAllocations: vi.fn(async () => [
      { date: "2026-03-16", kind: "emi" as const, amountPaise: 2_000, verified: true,
        sourceRefs: [{ sourceId: "emi", revision: 1 }] },
    ]) },
    compliance: { listDailyComplianceAllocations: vi.fn(async () => [
      { date: "2026-03-16", kind: "compliance" as const, amountPaise: 500, verified: true,
        sourceRefs: [{ sourceId: "compliance", revision: 1 }] },
    ]) },
    manualPreBusinessCosts: { listDailyManualRecovery: vi.fn(async () => [
      { date: "2026-03-16", amountPaise: 3_000, sourceId: "manual-pre", revision: 1,
        origin: "manual" as const, note: "Initial setup",
        sourceRefs: [{ sourceId: "manual-pre", revision: 1 }] },
    ]) },
    completeness: { getCompleteness: vi.fn(async () => [{ source: "all", status: "complete" as const }]) },
  };
}
describe("Performance readiness source failures", () => {
  it("withholds only Driver Target when its independent settings read fails", async () => {
    const readModels = sources();
    readModels.driverTarget.getMonthlyTargetPaise = vi.fn(async () => {
      throw new Error("driver_target_store_unavailable");
    });
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.driverTarget).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("driver_target_store_unavailable"),
    });
    expect("value" in result.sourceReadiness.driverTarget).toBe(false);
    expect(result.sourceReadiness.revenue.status).toBe("available");
    expect(result.sourceReadiness.fuel.status).toBe("available");
    expect(result.period.targetAchievementReadiness.status).toBe("unavailable");
    expect("value" in result.period.targetAchievementReadiness).toBe(false);
  });
  it("withholds manual pre-business recovery without erasing independent revenue and costs", async () => {
    const readModels = sources();
    readModels.manualPreBusinessCosts.listDailyManualRecovery = vi.fn(async () => {
      throw new Error("manual_recovery_store_unavailable");
    });
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.manualPreBusinessCosts).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("manual_recovery_store_unavailable"),
    });
    expect("value" in result.sourceReadiness.manualPreBusinessCosts).toBe(false);
    expect(result.sourceReadiness.revenue.status).toBe("available");
    expect(result.sourceReadiness.fuel).toMatchObject({ status: "available", value: 1_000 });
    expect(result.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });
    expect(result.period.profitReadiness.status).toBe("unavailable");
    expect("value" in result.period.profitReadiness).toBe(false);
  });
  it("marks source completeness unavailable when its read fails without hiding successful source reads", async () => {
    const readModels = sources();
    readModels.completeness.getCompleteness = vi.fn(async () => {
      throw new Error("completeness_store_unavailable");
    });
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.sourceCompleteness).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("completeness_store_unavailable"),
    });
    expect("value" in result.sourceReadiness.sourceCompleteness).toBe(false);
    expect(result.sourceReadiness.revenue.status).toBe("available");
    expect(result.sourceReadiness.fuel.status).toBe("available");
    expect(result.sourceReadiness.emi.status).toBe("available");
    expect(result.sourceReadiness.compliance.status).toBe("available");
    expect(result.period.profitReadiness.status).toBe("unavailable");
    expect("value" in result.period.profitReadiness).toBe(false);
  });
  it("withholds operating-cost components independently of Revenue and fixed costs", async () => {
    const readModels = sources();
    readModels.operatingCosts.listDailyCosts = vi.fn(async () => {
      throw new Error("operating_cost_store_unavailable");
    });
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    for (const component of [
      result.sourceReadiness.fuel, result.sourceReadiness.maintenance,
      result.sourceReadiness.datedOperatingCosts,
    ]) {
      expect(component.status).toBe("unavailable");
      expect("value" in component).toBe(false);
      expect(component.reason).toContain("operating_cost_store_unavailable");
    }
    expect(result.sourceReadiness.revenue.status).toBe("available");
    expect(result.sourceReadiness.emi.status).toBe("available");
    expect(result.sourceReadiness.compliance.status).toBe("available");
    expect(result.period.profitReadiness.status).toBe("unavailable");
    expect("value" in result.period.profitReadiness).toBe(false);
  });
  it("retains EMI when the independent Compliance allocation read is unavailable", async () => {
    const readModels = sources();
    readModels.compliance.listDailyComplianceAllocations = vi.fn(async () => {
      throw new Error("compliance_allocation_store_unavailable");
    });
    const result = await new PerformanceCalculationServiceV1(readModels)
      .calculate("2026-03-16", "2026-03-16");
    expect(result.sourceReadiness.emi).toMatchObject({ status: "available", value: 2_000 });
    expect(result.sourceReadiness.compliance).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("compliance_allocation_store_unavailable"),
    });
    expect(result.daily[0].costs.emi).toBe(2_000);
    expect(result.daily[0].complete).toBe(false);
    expect(result.period.profitReadiness.status).toBe("unavailable");
    expect("value" in result.period.profitReadiness).toBe(false);
  });

});
