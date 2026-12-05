import { describe, expect, it } from "vitest";
import {
  PerformanceCompletenessCompositeV1,
  PerformanceOperatingCostAdapterV1,
} from "../packages/application/src/performance-operating-cost-adapter";
import type { FullCostBreakevenSourceProjectionV1 } from "../packages/application/src/full-cost-breakeven-service";

describe("Performance operating cost adapter v1", () => {
  it("maps consumption, accrual and expense costs with category-specific provenance", async () => {
    const projection: FullCostBreakevenSourceProjectionV1 = {
      dailyActivity: [{
        date: "2026-04-05", businessKm: 100, fuelCostPaise: 5_000, maintenanceCostPaise: 2_000,
        distanceSourceId: "distance-1", distanceSourceRevision: 1,
        sourceRefs: [],
        fuelSourceRefs: [{ sourceId: "fuel-purchase-1", revision: 2 }],
        maintenanceSourceRefs: [
          { sourceId: "maintenance-accrual-1", revision: 3 },
          { sourceId: "daily-business-km-1", revision: 1 },
        ],
      }],
      datedCosts: [
        { date: "2026-04-05", amountPaise: 3_000, kind: "platform-fee",
          sourceId: "platform-1", sourceRevision: 1 },
        { date: "2026-04-05", amountPaise: 4_000, kind: "traffic-challan",
          sourceId: "challan-1", sourceRevision: 2 },
        { date: "2026-04-05", amountPaise: 1_000, kind: "miscellaneous",
          sourceId: "expense-1", sourceRevision: 1 },
        { date: "2026-04-05", amountPaise: 2_500, kind: "miscellaneous",
          sourceId: "work:trip-financial-obligation:trip-1", sourceRevision: 4,
          sourceRefs: [{ sourceId: "work:trip-financial-obligation:trip-1", revision: 4 }] },
        { date: "2026-04-05", amountPaise: 8_000, kind: "emi",
          sourceId: "loan-1", sourceRevision: 1 },
      ],
      completeness: [{ source: "maintenance", status: "complete" }],
    };
    const adapter = new PerformanceOperatingCostAdapterV1({
      getSourceProjection: async () => projection,
    });
    const rows = await adapter.listDailyCosts("2026-04-05", "2026-04-05");
    expect(rows.map(row => [row.kind, row.amountPaise])).toEqual([
      ["fuel", 5_000], ["maintenance", 2_000], ["platform-fee", 3_000],
      ["traffic-challan", 4_000], ["miscellaneous", 1_000], ["toll-parking", 2_500],
    ]);
    expect(rows[0].sourceRefs).toEqual([{ sourceId: "fuel-purchase-1", revision: 2 }]);
    expect(rows[1].sourceRefs).toContainEqual({ sourceId: "maintenance-accrual-1", revision: 3 });
    expect(rows[5].sourceRefs).toEqual([
      { sourceId: "work:trip-financial-obligation:trip-1", revision: 4 },
    ]);
  });

  it("preserves the paid challan payment date when projecting Performance daily costs", async () => {
    const projection: FullCostBreakevenSourceProjectionV1 = {
      dailyActivity: [],
      datedCosts: [{
        date: "2026-11-16", amountPaise: 1200, kind: "traffic-challan",
        sourceId: "paid-challan-payment-day", sourceRevision: 1,
      }],
      completeness: [],
    };
    const adapter = new PerformanceOperatingCostAdapterV1({
      getSourceProjection: async () => projection,
    });
    await expect(adapter.listDailyCosts("2026-11-16", "2026-11-16")).resolves.toEqual([
      expect.objectContaining({
        date: "2026-11-16", kind: "traffic-challan", amountPaise: 1200,
        sourceRefs: [{ sourceId: "paid-challan-payment-day", revision: 1 }],
      }),
    ]);
  });

  it("calculates selected Full-Cost periods from the prepared lifetime projection", async () => {
    let reads = 0;
    const adapter = new PerformanceOperatingCostAdapterV1({
      getSourceProjection: async () => {
        reads++;
        return {
          businessStartDate: "2026-01-01",
          businessSettingsSourceId: "business-settings:primary",
          businessSettingsRevision: 3,
          vehicleIdentity: { vehicleId: "vehicle-1", vehicleRevision: 2 },
          dailyActivity: [{
            date: "2026-01-15", businessKm: 0, activeDrivingDay: false,
            distanceSourceId: "work:daily-business-km:vehicle-1:2026-01-15",
            distanceSourceRevision: 1, sourceRefs: [],
            fuelSourceRefs: [], maintenanceSourceRefs: [],
          }],
          datedCosts: [],
          completeness: [
            { source: "finance-and-compliance-allocation", status: "complete" },
            { source: "business-expenses", status: "complete" },
            { source: "fuel-rate-history", status: "complete" },
            { source: "maintenance-accruals", status: "complete" },
            { source: "active-driving-day-distance", status: "complete" },
          ],
        };
      },
    });
    await adapter.prepareSnapshot("2026-01-01", "2026-01-31");
    const selected = await adapter.calculateFullCost("2026-01-15", "2026-01-16");
    const lifetime = await adapter.calculateFullCost("2026-01-01", "2026-01-31");
    expect(reads).toBe(1);
    expect(selected).toMatchObject({ from: "2026-01-15", to: "2026-01-16", totalCostPaise: 0 });
    expect(lifetime).toMatchObject({ from: "2026-01-01", to: "2026-01-31", totalCostPaise: 0 });
    adapter.releaseSnapshot();
  });

  it("combines completeness from independent source owners", async () => {
    const composite = new PerformanceCompletenessCompositeV1([
      { getCompleteness: async () => [{ source: "operating", status: "complete" }] },
      { getCompleteness: async () => [{ source: "fixed-cost", status: "review-required", detail: "overlap" }] },
    ]);
    await expect(composite.getCompleteness("2026-04-01", "2026-04-30")).resolves.toEqual([
      { source: "operating", status: "complete" },
      { source: "fixed-cost", status: "review-required", detail: "overlap" },
    ]);
  });
});
