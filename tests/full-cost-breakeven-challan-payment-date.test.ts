import { describe, expect, it } from "vitest";
import { FullCostBreakevenService } from "../packages/application/src/full-cost-breakeven-service";

describe("Full-Cost challan payment-date projection", () => {
  it("recognizes paid challans on payment date and excludes unpaid challans from Full-Cost", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1 }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{
          id: "paid-challan-payment-day", revision: 1,
          data: { sourceKind: "traffic_challan", businessDate: "2026-11-16", amountPaise: 1200,
            effect: "charge", paymentStatus: "paid" },
        }, {
          id: "unpaid-challan-not-recognized", revision: 1,
          data: { sourceKind: "traffic_challan", businessDate: "2026-11-15", amountPaise: 2500,
            effect: "charge", paymentStatus: "unpaid" },
        }],
        listDailyExpenseOutputs: async () => [{
          businessDate: "2026-11-16", platformFeesPaise: 0, fuelPaise: 0,
          trafficChallansPaise: 1200, miscellaneousPaise: 0,
          sourceIds: ["paid-challan-payment-day"], sourceRevisions: [1],
        }],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [] } as never,
    );
    const result = await service.calculate("2026-11-16", "2026-11-16");
    expect(result.daily).toHaveLength(1);
    expect(result.daily[0]).toMatchObject({
      date: "2026-11-16", costs: { "traffic-challan": 1200 },
    });
    expect(result.provenance.sourceIds).toContain("paid-challan-payment-day");
    expect(result.provenance.sourceIds).not.toContain("unpaid-challan-not-recognized");
  });
});
