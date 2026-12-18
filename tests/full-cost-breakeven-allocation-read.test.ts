import { describe, expect, it } from "vitest";
import { readFullCostAllocationV1 } from "../packages/application/src/full-cost-breakeven-allocation-read";

describe("Full-Cost allocation read failure propagation", () => {
  it("preserves manual source failure from the legacy combined-report fallback", async () => {
    const report = { manualFailure: "business_start_date_manual_cost_source_unavailable" };
    const result = await readFullCostAllocationV1({
      getReport: async () => report as never,
    });
    expect(result.manualFailure).toBe("business_start_date_manual_cost_source_unavailable");
  });
});
