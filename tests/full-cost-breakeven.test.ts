import { describe, expect, it } from "vitest";
import { calculateFullCostBreakevenV1, type BreakevenInputV1 } from "../packages/domain/src/full-cost-breakeven";
function fixture(overrides: Partial<BreakevenInputV1> = {}): BreakevenInputV1 {
  const input: BreakevenInputV1 = {
    from: "2026-11-01", to: "2026-11-02",
    dailyActivity: [
      { date: "2026-11-01", businessKm: 100, fuelCostPaisePerKm: { numerator: "150", denominator: "1" },
        maintenanceRatePaisePerKm: 20, distanceSourceId: "distance-1", distanceSourceRevision: 1 },
      { date: "2026-11-02", businessKm: 0, fuelCostPaisePerKm: { numerator: "150", denominator: "1" },
        maintenanceRatePaisePerKm: 20, distanceSourceId: "distance-2", distanceSourceRevision: 1 },
    ],
    datedCosts: [
      { date: "2026-11-01", amountPaise: 500, kind: "emi", sourceId: "emi-row-1", sourceRevision: 2, scheduleVersion: 3 },
      { date: "2026-11-02", amountPaise: 100, kind: "compliance", sourceId: "compliance-1", sourceRevision: 4 },
    ],
    completeness: [
      { source: "finance", status: "complete" }, { source: "fuel", status: "complete" },
      { source: "active-driving-day-distance", status: "complete" },
      { source: "maintenance-accruals", status: "complete" },
    ],
    ...overrides,
  };
  return { ...input, completeness: [
    ...input.completeness,
    ...(input.completeness.some(item => item.source === "manual-pre-business-costs")
      ? [] : [{ source: "manual-pre-business-costs", status: "complete" as const }]),
  ] };
}
describe("Full-cost breakeven calculation v1", () => {
  it("calculates activity-based fuel and maintenance plus dated time costs", () => {
    const result = calculateFullCostBreakevenV1(fixture());
    expect(result.daily.map(row => row.totalCostPaise)).toEqual([17_500, 100]);
    expect(result.totalCostPaise).toBe(17_600);
    expect(result.weekly.map(row => row.totalCostPaise)).toEqual([17_500, 100]);
    expect(result.weekly.map(row => row.week)).toEqual(["2026-W44", "2026-W45"]);
    expect(result.monthly).toEqual([{ month: "2026-11", totalCostPaise: 17_600 }]);
    expect(result.yearly).toEqual([{ year: "2026", totalCostPaise: 17_600 }]);
  });
  it("includes manual pre-business recovery in both outputs and excludes paid challans only from Operating", () => {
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
      completeness: [
        { source: "finance", status: "complete" }, { source: "fuel", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "active-driving-day-classification", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "manual-pre-business-costs", status: "complete" },
        { source: "business-expenses", status: "complete" },
        { source: "trip-financials", status: "complete" },
      ],
    }));
    expect(result.operatingBreakeven.status).toBe("complete");
    expect(result.fullCostBreakeven.status).toBe("complete");
    expect(result.operatingBreakeven.totalCostPaise).toBe(17_250);
    expect(result.fullCostBreakeven.totalCostPaise).toBe(17_340);
    expect(result.operatingBreakeven.totalCostPaise).toBe(
      result.fullCostBreakeven.totalCostPaise! - 90,
    );
  });
  it("withholds both breakeven outputs when a legacy manual cost date needs review", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      datedCosts: [],
      completeness: [
        { source: "finance", status: "complete" },
        { source: "fuel", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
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
  it("counts only explicitly qualified active driving days and includes zero-km active days in the average", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      dailyActivity: [
        { date: "2026-11-01", businessKm: 100, activeDrivingDay: true,
          fuelCostPaise: 0, maintenanceCostPaise: 0, distanceSourceId: "distance-1", distanceSourceRevision: 1 },
        { date: "2026-11-02", businessKm: 0, activeDrivingDay: true,
          fuelCostPaise: 0, maintenanceCostPaise: 0, distanceSourceId: "distance-2", distanceSourceRevision: 1 },
      ],
    }));
    expect(result.daily.map(row => row.activeDrivingDay)).toEqual([true, true]);
    expect(result.activeDrivingDayCount).toBe(2);
    expect(result.averageBusinessKmPerActiveDrivingDay).toBe(50);
  });
  it("includes all confirmed business distance and uses active driving days only as the average denominator", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      to: "2026-11-03",
      dailyActivity: [
        { date: "2026-11-01", businessKm: 100, activeDrivingDay: false,
          fuelCostPaise: 0, maintenanceCostPaise: 0, distanceSourceId: "non-active", distanceSourceRevision: 1 },
        { date: "2026-11-02", businessKm: 0, activeDrivingDay: true,
          fuelCostPaise: 0, maintenanceCostPaise: 0, distanceSourceId: "active-zero", distanceSourceRevision: 1 },
        { date: "2026-11-03", businessKm: 50, activeDrivingDay: true,
          fuelCostPaise: 0, maintenanceCostPaise: 0, distanceSourceId: "active-50", distanceSourceRevision: 1 },
      ],
    }));
    expect(result.activeDrivingDayCount).toBe(2);
    expect(result.averageBusinessKmPerActiveDrivingDay).toBe(75);
    expect(result.distanceSummary.totalBusinessKm).toBe(150);
    expect(result.distanceSummary.daily.map(row => row.businessKm)).toEqual([100, 0, 50]);
    expect(result.distanceSummary.weekly.reduce((sum, row) => sum + row.businessKm, 0)).toBe(150);
    expect(result.distanceSummary.monthly).toMatchObject([
      { period: "2026-11", businessKm: 150, activeDrivingDayCount: 2, averageBusinessKmPerActiveDrivingDay: 75 },
    ]);
  });
  it("does not count a shift-only day or a ride-only day as active without explicit qualification", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      dailyActivity: [
        { date: "2026-11-01", businessKm: 100, activeDrivingDay: false,
          fuelCostPaise: 0, maintenanceCostPaise: 0, distanceSourceId: "shift-only", distanceSourceRevision: 1 },
        { date: "2026-11-02", businessKm: 20, fuelCostPaise: 0, maintenanceCostPaise: 0,
          distanceSourceId: "unmatched-ride", distanceSourceRevision: 1 },
      ],
    }));
    expect(result.activeDrivingDayCount).toBe(0);
    expect(result.averageBusinessKmPerActiveDrivingDay).toBeNull();
  });
  it("reconciles arbitrary ranges by summing canonical daily rows", () => {
    const result = calculateFullCostBreakevenV1(fixture());
    expect(result.totalCostPaise).toBe(result.daily.reduce((sum, row) => sum + row.totalCostPaise, 0));
    expect(result.weekly.reduce((sum, row) => sum + row.totalCostPaise, 0)).toBe(result.totalCostPaise);
    expect(result.monthly.reduce((sum, row) => sum + row.totalCostPaise, 0)).toBe(result.totalCostPaise);
    expect(result.yearly.reduce((sum, row) => sum + row.totalCostPaise, 0)).toBe(result.totalCostPaise);
  });
  it("retains source revisions and marks periods incomplete when a source is not complete", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      completeness: [
        { source: "fuel", status: "incomplete", detail: "awaiting full checkpoint" },
        { source: "active-driving-day-distance", status: "complete" },
      ],
    }));
    expect(result.provenance.sourceIds).toContain("emi-row-1");
    expect(result.provenance.sourceRevisions).toContainEqual({ sourceId: "emi-row-1", revision: 2, scheduleVersion: 3 });
    expect(result.daily.every(row => row.complete === false)).toBe(true);
    expect(result.provenance.completeness[0].detail).toBe("awaiting full checkpoint");
  });
  it("rejects invalid date windows and missing effective fuel rate for business distance", () => {
    expect(() => calculateFullCostBreakevenV1(fixture({ from: "2026-11-03" }))).toThrow("breakeven_period_invalid");
    expect(() => calculateFullCostBreakevenV1(fixture({
      dailyActivity: [{ date: "2026-11-01", businessKm: 1, maintenanceRatePaisePerKm: 1,
        distanceSourceId: "d", distanceSourceRevision: 1 }],
    }))).toThrow("breakeven_fuel_rate_unavailable");
  });
  it("withholds an unavailable Fuel component without withholding verified Maintenance", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      dailyActivity: [{
        date: "2026-11-01", businessKm: 10, fuelCostPaise: 0, maintenanceCostPaise: 200,
        distanceSourceId: "distance-verified", distanceSourceRevision: 2,
        sourceRefs: [{ sourceId: "maintenance-accrual-1", revision: 3 }],
      }],
      completeness: [
        { source: "fuel-rate-history", status: "unavailable", detail: "No qualifying full-tank interval is available." },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
      ],
    }));
    expect(result.componentResults.fuel).toMatchObject({
      status: "unavailable",
      reason: "No qualifying full-tank interval is available.",
    });
    expect("value" in result.componentResults.fuel).toBe(false);
    expect(result.componentResults.maintenance).toMatchObject({ status: "available", value: 200 });
  });
  it("accepts explicit daily source amounts and preserves every source revision", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      dailyActivity: [{
        date: "2026-11-01", businessKm: 10, fuelCostPaise: 1250, maintenanceCostPaise: 300,
        distanceSourceId: "aggregate-distance", distanceSourceRevision: 1,
        sourceRefs: [{ sourceId: "accrual-a", revision: 2 }, { sourceId: "fuel-purchase-a", revision: 3 }],
      }],
      datedCosts: [],
      completeness: [
        { source: "annual-allocation", status: "complete" },
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
      ],
    }));
    expect(result.daily[0].costs.fuel).toBe(1250);
    expect(result.daily[0].costs.maintenance).toBe(300);
    expect(result.provenance.sourceIds).toContain("accrual-a");
    expect(result.provenance.sourceIds).toContain("fuel-purchase-a");
    expect(result.totalCostPaise).toBe(1550);
  });
  it("reconciles cross-year weeks, months, years and a custom sub-range from daily rows", () => {
    const base = fixture({
      from: "2026-12-31", to: "2027-01-02",
      dailyActivity: ["2026-12-31", "2027-01-01", "2027-01-02"].map(date => ({
        date, businessKm: 1, fuelCostPaise: 100, maintenanceCostPaise: 0,
        distanceSourceId: "distance-" + date, distanceSourceRevision: 1,
      })),
      datedCosts: ["2026-12-31", "2027-01-01", "2027-01-02"].map(date => ({
        date, amountPaise: 50, kind: "miscellaneous" as const, sourceId: "expense-" + date, sourceRevision: 1,
      })),
    });
    const full = calculateFullCostBreakevenV1(base);
    expect(full.totalCostPaise).toBe(450);
    expect(full.weekly).toEqual([{ week: "2026-W53", from: "2026-12-31", to: "2027-01-02", totalCostPaise: 450 }]);
    expect(full.monthly).toEqual([
      { month: "2026-12", totalCostPaise: 150 }, { month: "2027-01", totalCostPaise: 300 },
    ]);
    expect(full.yearly).toEqual([
      { year: "2026", totalCostPaise: 150 }, { year: "2027", totalCostPaise: 300 },
    ]);
    const custom = calculateFullCostBreakevenV1({ ...base, from: "2027-01-01", to: "2027-01-02" });
    expect(custom.totalCostPaise).toBe(300);
    expect(custom.provenance.sourceIds).not.toContain("distance-2026-12-31");
    expect(custom.provenance.sourceIds).not.toContain("expense-2026-12-31");
  });
  it("uses leap-year calendar dates for daily and monthly reconciliation", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      from: "2024-02-28", to: "2024-03-01",
      dailyActivity: ["2024-02-28", "2024-02-29", "2024-03-01"].map(date => ({
        date, businessKm: 1, fuelCostPaise: 100, maintenanceCostPaise: 0,
        distanceSourceId: "distance-" + date, distanceSourceRevision: 1,
      })),
      datedCosts: [],
    }));
    expect(result.daily.map(row => row.date)).toEqual(["2024-02-28", "2024-02-29", "2024-03-01"]);
    expect(result.monthly).toEqual([
      { month: "2024-02", totalCostPaise: 200 }, { month: "2024-03", totalCostPaise: 100 },
    ]);
    expect(result.yearly).toEqual([{ year: "2024", totalCostPaise: 300 }]);
  });
  it("withholds shared prerequisites with reasons and no values when their source identities are missing", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      dailyActivity: [],
      datedCosts: [],
      completeness: [],
    }));
    for (const prerequisite of Object.values(result.sharedPrerequisites)) {
      expect(prerequisite.status).toBe("unavailable");
      expect("value" in prerequisite).toBe(false);
      expect(prerequisite.reason).toBeTruthy();
    }
  });
  it("composes separate Operating and Full-Cost outputs with paid challans only in Full-Cost", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      businessStartDate: "2026-01-01",
      businessStartDateSourceRef: { sourceId: "business-settings", revision: 1 },
      vehicleIdentity: { vehicleId: "vehicle-1", vehicleRevision: 1 },
      dailyActivity: [{
        date: "2026-11-01", businessKm: 10, fuelCostPaise: 1000, maintenanceCostPaise: 200,
        distanceSourceId: "distance-operating-full", distanceSourceRevision: 1,
      }],
      datedCosts: [
        { date: "2026-11-01", amountPaise: 300, kind: "platform-fee", sourceId: "platform-paid", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 400, kind: "miscellaneous", sourceId: "misc-paid", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 500, kind: "compliance", sourceId: "compliance-daily", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 600, kind: "emi", sourceId: "emi-daily", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 700, kind: "traffic-challan", sourceId: "challan-paid", sourceRevision: 1 },
      ],
      completeness: [
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "business-expenses", status: "complete" },
        { source: "trip-financials", status: "complete" },
        { source: "compliance-allocation", status: "complete" },
        { source: "emi-allocation", status: "complete" },
      ],
    }));
    expect(result.operatingBreakeven).toMatchObject({ status: "complete", totalCostPaise: 3000 });
    expect(result.fullCostBreakeven).toMatchObject({ status: "complete", totalCostPaise: 3700 });
    expect(result.operatingBreakeven.daily[0]).toMatchObject({
      verifiedSubtotalPaise: 3000, totalCostPaise: 3000, complete: true,
    });
    expect(result.fullCostBreakeven.daily[0]).toMatchObject({
      verifiedSubtotalPaise: 3700, totalCostPaise: 3700, complete: true,
    });
    expect(result.operatingBreakeven.weekly.reduce((sum, row) => sum + (row.totalCostPaise ?? 0), 0)).toBe(3000);
    expect(result.fullCostBreakeven.monthly).toEqual([expect.objectContaining({
      period: "2026-11", verifiedSubtotalPaise: 3700, totalCostPaise: 3700, complete: true,
    })]);
    expect(result.operatingBreakeven.yearly).toEqual([expect.objectContaining({
      period: "2026", verifiedSubtotalPaise: 3000, totalCostPaise: 3000, complete: true,
    })]);
  });
  it("keeps Operating Breakeven complete when challan evidence is unavailable and withholds Full-Cost total", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      businessStartDate: "2026-01-01",
      businessStartDateSourceRef: { sourceId: "business-settings", revision: 1 },
      vehicleIdentity: { vehicleId: "vehicle-1", vehicleRevision: 1 },
      dailyActivity: [{
        date: "2026-11-01", businessKm: 10, fuelCostPaise: 1000, maintenanceCostPaise: 200,
        distanceSourceId: "distance-independent", distanceSourceRevision: 1,
      }],
      datedCosts: [
        { date: "2026-11-01", amountPaise: 300, kind: "platform-fee", sourceId: "platform-paid", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 400, kind: "miscellaneous", sourceId: "misc-paid", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 500, kind: "compliance", sourceId: "compliance-daily", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 600, kind: "emi", sourceId: "emi-daily", sourceRevision: 1 },
      ],
      completeness: [
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "business-expenses", status: "complete" },
        { source: "trip-financials", status: "complete" },
        { source: "compliance-allocation", status: "complete" },
        { source: "emi-allocation", status: "complete" },
        { source: "traffic-challan-corrections", status: "unavailable", detail: "Challan source unavailable." },
      ],
    }));
    expect(result.operatingBreakeven).toMatchObject({ status: "complete", totalCostPaise: 3000 });
    expect(result.fullCostBreakeven.status).toBe("unavailable");
    expect("totalCostPaise" in result.fullCostBreakeven).toBe(false);
    expect(result.fullCostBreakeven.verifiedSubtotalPaise).toBe(3000);
    expect(result.fullCostBreakeven.withheldReasons.join(" ")).toContain("Challan source unavailable.");
  });

  it("reconciles both outputs across an ISO week and calendar-year boundary", () => {
    const result = calculateFullCostBreakevenV1(fixture({
      from: "2026-12-31", to: "2027-01-01",
      businessStartDate: "2026-01-01",
      businessStartDateSourceRef: { sourceId: "business-settings", revision: 1 },
      vehicleIdentity: { vehicleId: "vehicle-boundary", vehicleRevision: 1 },
      dailyActivity: [
        { date: "2026-12-31", businessKm: 0, fuelCostPaise: 0, maintenanceCostPaise: 0,
          distanceSourceId: "distance-2026", distanceSourceRevision: 1 },
        { date: "2027-01-01", businessKm: 0, fuelCostPaise: 0, maintenanceCostPaise: 0,
          distanceSourceId: "distance-2027", distanceSourceRevision: 1 },
      ],
      datedCosts: [
        { date: "2026-12-31", amountPaise: 1_000, kind: "platform-fee", sourceId: "platform-2026", sourceRevision: 1 },
        { date: "2027-01-01", amountPaise: 2_000, kind: "platform-fee", sourceId: "platform-2027", sourceRevision: 1 },
      ],
      completeness: [
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "business-expenses", status: "complete" },
        { source: "trip-financials", status: "complete" },
        { source: "compliance-allocation", status: "complete" },
        { source: "emi-allocation", status: "complete" },
      ],
    }));
    for (const output of [result.operatingBreakeven, result.fullCostBreakeven]) {
      expect(output.status).toBe("complete");
      expect(output.totalCostPaise).toBe(3_000);
      expect(output.weekly).toEqual([expect.objectContaining({
        period: "2026-W53", verifiedSubtotalPaise: 3_000, totalCostPaise: 3_000, complete: true,
      })]);
      expect(output.monthly.map(row => [row.period, row.totalCostPaise])).toEqual([
        ["2026-12", 1_000], ["2027-01", 2_000],
      ]);
      expect(output.yearly.map(row => [row.period, row.totalCostPaise])).toEqual([
        ["2026", 1_000], ["2027", 2_000],
      ]);
    }
  });

  it("keeps partial readiness explicit across daily, ISO-week, month and year buckets", () => {
    const dates = ["2026-12-31", "2027-01-01"];
    const result = calculateFullCostBreakevenV1(fixture({
      from: dates[0], to: dates[1],
      businessStartDate: "2026-01-01",
      businessStartDateSourceRef: { sourceId: "business-settings", revision: 1 },
      vehicleIdentity: { vehicleId: "vehicle-partial-boundary", vehicleRevision: 1 },
      dailyActivity: dates.map(date => ({
        date, businessKm: 0, fuelCostPaise: 0, maintenanceCostPaise: 0,
        distanceSourceId: "distance-" + date, distanceSourceRevision: 1,
      })),
      datedCosts: dates.map(date => ({
        date, amountPaise: (date === dates[0] ? 100 : 200), kind: "platform-fee" as const,
        sourceId: "platform-" + date, sourceRevision: 1,
      })),
      completeness: [
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "business-expenses", status: "complete" },
        { source: "trip-financials", status: "complete" },
        { source: "compliance-allocation", status: "complete" },
        { source: "emi-allocation", status: "complete" },
        { source: "traffic-challan-corrections", status: "unavailable", detail: "Paid-challan source could not be verified." },
      ],
    }));
    expect(result.operatingBreakeven).toMatchObject({
      status: "complete", totalCostPaise: 300, verifiedSubtotalPaise: 300,
    });
    expect(result.fullCostBreakeven).toMatchObject({
      status: "unavailable", verifiedSubtotalPaise: 300,
    });
    expect("totalCostPaise" in result.fullCostBreakeven).toBe(false);
    expect(result.fullCostBreakeven.daily).toEqual([
      { date: dates[0], verifiedSubtotalPaise: 100, complete: false },
      { date: dates[1], verifiedSubtotalPaise: 200, complete: false },
    ]);
    expect(result.fullCostBreakeven.weekly).toEqual([expect.objectContaining({
      period: "2026-W53", from: dates[0], to: dates[1], verifiedSubtotalPaise: 300, complete: false,
    })]);
    expect(result.fullCostBreakeven.monthly).toEqual([
      expect.objectContaining({ period: "2026-12", verifiedSubtotalPaise: 100, complete: false }),
      expect.objectContaining({ period: "2027-01", verifiedSubtotalPaise: 200, complete: false }),
    ]);
    expect(result.fullCostBreakeven.yearly).toEqual([
      expect.objectContaining({ period: "2026", verifiedSubtotalPaise: 100, complete: false }),
      expect.objectContaining({ period: "2027", verifiedSubtotalPaise: 200, complete: false }),
    ]);
    expect(result.operatingBreakeven.weekly.reduce((sum, row) => sum + (row.totalCostPaise ?? 0), 0)).toBe(300);
  });
});