import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { calculateFullCostBreakevenV1 } from "../packages/domain/src/full-cost-breakeven";
import { PerformanceFullCostReadinessPanel } from "../packages/features/performance";

describe("rendered Full-Cost readiness", () => {
  it("shows the failed component reason, retains independent verified values, and hides withheld amounts", () => {
    const result = calculateFullCostBreakevenV1({
      from: "2026-11-01", to: "2026-11-01",
      dailyActivity: [],
      datedCosts: [
        { date: "2026-11-01", amountPaise: 100, kind: "platform-fee", sourceId: "platform-fee-1", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 500, kind: "emi", sourceId: "loan:emi:1", sourceRevision: 1 },
      ],
      businessStartDate: "2026-01-01",
      businessStartDateSourceRef: { sourceId: "business-settings:primary", revision: 2 },
      vehicleIdentity: { vehicleId: "feature:vehicle:MH01AB1234", vehicleRevision: 1 },
      completeness: [
        { source: "business-expenses", status: "unavailable", detail: "Business expense source read failed: expense_entries_unavailable" },
        { source: "trip-financials", status: "complete" },
        { source: "historical-trip-backfills", status: "complete" },
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "finance-and-compliance-allocation", status: "complete" },
        { source: "active-driving-day-distance", status: "unavailable", detail: "Work distance unavailable" },
        { source: "active-driving-day-classification", status: "complete" },
      ],
    });
    const markup = renderToStaticMarkup(<PerformanceFullCostReadinessPanel result={result} />);
    expect(markup).toContain("Business expense source read failed: expense_entries_unavailable");
    expect(markup).toContain("Loan EMI");
    expect(markup).toContain("₹5.00");
    const platformRow = markup.match(/<li><strong>Platform fees<\/strong>[\s\S]*?<\/li>/)?.[0] ?? "";
    expect(platformRow).toContain("unavailable");
    expect(platformRow).toContain("expense_entries_unavailable");
    expect(platformRow).not.toContain("₹1.00");
  });

  it("renders matured historical Fuel cost with the exact Fuel and Work source provenance", () => {
    const result = calculateFullCostBreakevenV1({
      from: "2026-11-02", to: "2026-11-02",
      dailyActivity: [{
        date: "2026-11-02", businessKm: 40, fuelCostPaise: 4_000,
        maintenanceCostPaise: 800,
        distanceSourceId: "work:daily-business-km:feature%3Avehicle%3AMH01AB1234:2026-11-02",
        distanceSourceRevision: 7,
        sourceRefs: [
          { sourceId: "work:daily-business-km:feature%3Avehicle%3AMH01AB1234:2026-11-02", revision: 7 },
          { sourceId: "fuel-open-checkpoint", revision: 1 },
          { sourceId: "fuel-partial-purchase", revision: 2 },
          { sourceId: "fuel-closing-checkpoint", revision: 1 },
          { sourceId: "work-shift-start-event", revision: 7 },
          { sourceId: "work-shift-end-event", revision: 7 },
        ],
      }],
      datedCosts: [],
      businessStartDate: "2026-01-01",
      businessStartDateSourceRef: { sourceId: "business-settings:primary", revision: 3 },
      vehicleIdentity: { vehicleId: "feature:vehicle:MH01AB1234", vehicleRevision: 2 },
      completeness: [
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
      ],
    });
    const markup = renderToStaticMarkup(<PerformanceFullCostReadinessPanel result={result} />);
    const fuelRow = markup.match(/<li><strong>Fuel<\/strong>[\s\S]*?<\/li>/)?.[0] ?? "";
    expect(fuelRow).toContain("₹40.00");
    expect(fuelRow).toContain("fuel-open-checkpoint");
    expect(fuelRow).toContain("fuel-partial-purchase · r2");
    expect(fuelRow).toContain("fuel-closing-checkpoint");
    expect(fuelRow).toContain("work:daily-business-km");
    expect(fuelRow).toContain("work-shift-start-event");
    expect(fuelRow).toContain("work-shift-end-event");
  });
  it("renders Operating and Full-Cost as distinct outputs and withholds an incomplete Full-Cost total", () => {
    const result = calculateFullCostBreakevenV1({
      from: "2026-11-01", to: "2026-11-01",
      dailyActivity: [{
        date: "2026-11-01", businessKm: 10, fuelCostPaise: 1000, maintenanceCostPaise: 200,
        distanceSourceId: "distance-ui-output", distanceSourceRevision: 1,
      }],
      datedCosts: [
        { date: "2026-11-01", amountPaise: 300, kind: "platform-fee", sourceId: "platform-ui", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 400, kind: "miscellaneous", sourceId: "misc-ui", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 500, kind: "compliance", sourceId: "compliance-ui", sourceRevision: 1 },
        { date: "2026-11-01", amountPaise: 600, kind: "emi", sourceId: "emi-ui", sourceRevision: 1 },
      ],
      businessStartDate: "2026-01-01",
      businessStartDateSourceRef: { sourceId: "business-settings:primary", revision: 2 },
      vehicleIdentity: { vehicleId: "vehicle-ui", vehicleRevision: 1 },
      completeness: [
        { source: "fuel-rate-history", status: "complete" },
        { source: "maintenance-accruals", status: "complete" },
        { source: "active-driving-day-distance", status: "complete" },
        { source: "business-expenses", status: "complete" },
        { source: "trip-financials", status: "complete" },
        { source: "compliance-allocation", status: "complete" },
        { source: "emi-allocation", status: "complete" },
        { source: "traffic-challan-corrections", status: "unavailable", detail: "Challan corrections unavailable." },
      ],
    });
    const markup = renderToStaticMarkup(<PerformanceFullCostReadinessPanel result={result} />);
    expect(markup).toContain("Operating Breakeven");
    expect(markup).toContain("Full-Cost Breakeven");
    expect(result.operatingBreakeven.status).toBe("complete");
    expect(result.fullCostBreakeven.status).toBe("unavailable");
    expect(markup).toContain("Challan corrections unavailable.");
    expect(markup).toContain("Verified subtotal");
    expect(markup).not.toContain('data-testid="full-cost-breakeven-total">₹30.00');
  });

});