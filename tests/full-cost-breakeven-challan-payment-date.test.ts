import { describe, expect, it } from "vitest";
import { FullCostBreakevenService } from "../packages/application/src/full-cost-breakeven-service";

describe("Full-Cost challan payment-date projection", () => {
  it("builds both complete breakeven outputs from source records, excludes unpaid challans, and recognizes paid challans on payment date", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-16";
    const dailyDistanceId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1 }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{
          id: "paid-platform-fee", revision: 1,
          data: { sourceKind: "platform_fee", businessDate: operationalDate, amountPaise: 300,
            effect: "charge", paymentStatus: "paid" },
        }, {
          id: "paid-challan-payment-day", revision: 1,
          data: { sourceKind: "traffic_challan", businessDate: operationalDate, amountPaise: 1200,
            effect: "charge", paymentStatus: "paid" },
        }, {
          id: "unpaid-challan-not-recognized", revision: 1,
          data: { sourceKind: "traffic_challan", businessDate: "2026-11-15", amountPaise: 2500,
            effect: "charge", paymentStatus: "unpaid" },
        }],
        listDailyExpenseOutputs: async () => [{
          businessDate: operationalDate, platformFeesPaise: 300, fuelPaise: 0,
          trafficChallansPaise: 1200, miscellaneousPaise: 0,
          sourceIds: ["paid-platform-fee", "paid-challan-payment-day"], sourceRevisions: [1, 1],
        }],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({
        businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary",
        businessSettingsRevision: 1,
        result: { sources: [] },
      }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [{
        id: dailyDistanceId, revision: 1,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId,
          operationalDate, totalBusinessKm: 0, unallocatedBusinessKm: 0, entries: [] },
      }] } as never,
    );

    const result = await service.calculate(operationalDate, operationalDate);

    expect(result.operatingBreakeven).toMatchObject({
      status: "complete", verifiedSubtotalPaise: 300, totalCostPaise: 300,
    });
    expect(result.fullCostBreakeven).toMatchObject({
      status: "complete", verifiedSubtotalPaise: 1500, totalCostPaise: 1500,
    });
    expect(result.operatingBreakeven.daily[0]).toMatchObject({
      period: operationalDate, totalCostPaise: 300, complete: true,
    });
    expect(result.fullCostBreakeven.daily[0]).toMatchObject({
      period: operationalDate, totalCostPaise: 1500, complete: true,
    });
    expect(result.daily[0]).toMatchObject({
      date: operationalDate, costs: { "platform-fee": 300, "traffic-challan": 1200 },
    });
    expect(result.provenance.sourceIds).toContain("paid-platform-fee");
    expect(result.provenance.sourceIds).toContain("paid-challan-payment-day");
    expect(result.provenance.sourceIds).not.toContain("unpaid-challan-not-recognized");
  });
});
