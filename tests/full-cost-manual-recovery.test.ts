import { describe, expect, it } from "vitest";
import { calculateFullCostBreakevenV1, type BreakevenInputV1 } from "../packages/domain/src/full-cost-breakeven";

function fixture(overrides: Partial<BreakevenInputV1> = {}): BreakevenInputV1 {
  return {
    from: "2026-11-01", to: "2026-11-02",
    dailyActivity: [
      { date: "2026-11-01", businessKm: 100, fuelCostPaise: 15_000, maintenanceCostPaise: 2_000,
        distanceSourceId: "distance-1", distanceSourceRevision: 1 },
      { date: "2026-11-02", businessKm: 0, fuelCostPaise: 0, maintenanceCostPaise: 0,
        distanceSourceId: "distance-2", distanceSourceRevision: 1 },
    ],
    datedCosts: [],
    completeness: [
      { source: "finance", status: "complete" },
      { source: "fuel", status: "complete" },
      { source: "active-driving-day-distance", status: "complete" },
      { source: "active-driving-day-classification", status: "complete" },
      { source: "maintenance-accruals", status: "complete" },
      { source: "manual-pre-business-costs", status: "complete" },
      { source: "business-expenses", status: "complete" },
      { source: "trip-financials", status: "complete" },
    ],
    ...overrides,
  };
}

describe("Full-Cost manual pre-business recovery", () => {
  it("includes manual recovery in both outputs and excludes paid challans only from Operating", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      businessStartDate: "2026-03-15",
      businessStartDateSourceRef: { sourceId: "business-settings", revision: 1 },
      vehicleIdentity: { vehicleId: "vehicle-1", vehicleRevision: 1 },
      datedCosts: [
        { date: "2026-11-01", amountPaise: 250, kind: "pre-business-manual-recovery",
          sourceId: "manual-pre-business-1", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 90, kind: "traffic-challan",
          sourceId: "paid-challan-1", sourceRevision: 1 },
      ],
    }));
    expect(result.operatingBreakeven.status).toBe("complete");
    expect(result.fullCostBreakeven.status).toBe("complete");
    expect(result.componentResults["pre-business-recovery"]).toMatchObject({ status: "available", value: 250 });
    expect(result.operatingBreakeven.totalCostPaise).toBe(17_250);
    expect(result.fullCostBreakeven.totalCostPaise).toBe(17_340);
    expect(result.operatingBreakeven.totalCostPaise).toBe(result.fullCostBreakeven.totalCostPaise! - 90);
  });

  it("withholds both outputs when a legacy manual cost date needs review", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      businessStartDate: "2026-03-15",
      businessStartDateSourceRef: { sourceId: "business-settings", revision: 1 },
      vehicleIdentity: { vehicleId: "vehicle-1", vehicleRevision: 1 },
      completeness: [
        { source: "finance", status: "complete" },
        { source: "fuel", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "active-driving-day-classification", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "business-expenses", status: "complete" },
        { source: "trip-financials", status: "complete" },
        { source: "manual-pre-business-costs", status: "complete" },
        { source: "manual-pre-business-costs", status: "review-required", detail: "Legacy manual cost date requires review." },
      ],
    }));
    expect(result.componentResults["pre-business-recovery"]).toMatchObject({
      status: "incomplete", reason: "Legacy manual cost date requires review.",
    });
    expect(result.operatingBreakeven.status).toBe("incomplete");
    expect(result.fullCostBreakeven.status).toBe("incomplete");
  });
});
