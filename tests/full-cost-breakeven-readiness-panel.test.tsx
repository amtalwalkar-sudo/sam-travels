import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { calculateFullCostBreakevenV1 } from "../packages/domain/src/full-cost-breakeven";
import { PerformanceFullCostReadinessPanel } from "../packages/features/performance/presentation/PerformanceFullCostReadinessPanel";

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
});
