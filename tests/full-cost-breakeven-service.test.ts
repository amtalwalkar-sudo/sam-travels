import { describe, expect, it } from "vitest";
import { FullCostBreakevenService } from "../packages/application/src/full-cost-breakeven-service";
describe("FullCostBreakevenService source integration", () => {
  it("joins per-vehicle fuel rates, maintenance accruals, dated expenses and annual allocation rows", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":2026-11-01";
    const accrual = {
      id: "maintenance-accrual-1", revision: 2,
      data: { operationalDate: "2026-11-01", businessKm: 100, amountPaise: 2000,
        rateEffectiveFrom: "2026-10-31", ratePaisePerKm: 20,
        dailyBusinessKmRecordId: dailyId, dailyBusinessKmRevision: 4 },
    };
    const fuelPurchase = { id: "fuel-purchase-1", data: { kind: "fuel_purchase", vehicleId } };
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1 }] } as never,
      { listVehicleRecords: async () => ({ accruals: [accrual], visits: [], expenses: [],
        rateHistory: [{ effectiveFrom: "2026-10-31", ratePaisePerKm: 20, savedAt: "2026-10-31T00:00:00.000Z", isDefault: true }],
        rateHistoryRecord: { id: "maintenance-rate-history-1", revision: 3 } }) } as never,
      {
        listExpenseEntries: async () => [{
          id: "platform-fee-1", revision: 1,
          data: { sourceKind: "platform_fee", businessDate: "2026-11-01", amountPaise: 100,
            effect: "charge", alreadyNettedFromIncome: false },
        }, {
          id: "paid-challan-1", revision: 1,
          data: { sourceKind: "traffic_challan", businessDate: "2026-11-01", amountPaise: 9000,
            effect: "charge", paymentStatus: "paid" },
        }, {
          id: "unpaid-challan-1", revision: 1,
          data: { sourceKind: "traffic_challan", businessDate: "2026-11-01", amountPaise: 7000,
            effect: "charge", paymentStatus: "unpaid" },
        }, {
          id: "manual-trip-toll-duplicate", revision: 1,
          data: { sourceKind: "miscellaneous", businessDate: "2026-11-01", amountPaise: 50,
            effect: "charge", tripExpenseTreatment: "already-in-trip-closeout",
            tripFinancialSourceId: "work:trip-financial-obligation:trip-1", tripFinancialComponent: "toll" },
        }, {
          id: "legacy-parking-unclear", revision: 1,
          data: { sourceKind: "miscellaneous", businessDate: "2026-11-01", amountPaise: 3000,
            effect: "charge", category: "Parking" },
        }, {
          id: "manual-trip-toll-reversal", revision: 1,
          data: { sourceKind: "miscellaneous", businessDate: "2026-11-02", amountPaise: 50,
            effect: "reversal", reversesSourceId: "manual-trip-toll-duplicate",
            tripExpenseTreatment: "already-in-trip-closeout",
            tripFinancialSourceId: "work:trip-financial-obligation:trip-1",
            tripFinancialComponent: "toll" },
        }],
        listDailyExpenseOutputs: async () => [{ businessDate: "2026-11-01", platformFeesPaise: 100,
          fuelPaise: 25_000, trafficChallansPaise: 9000, miscellaneousPaise: 3050, sourceIds: [
            "platform-fee-1", "paid-challan-1", "manual-trip-toll-duplicate", "legacy-parking-unclear",
          ], sourceRevisions: [1, 1, 1, 1] }, {
          businessDate: "2026-11-02", platformFeesPaise: 0,
          trafficChallansPaise: 0, miscellaneousPaise: -50, sourceIds: [
            "manual-trip-toll-reversal",
          ], sourceRevisions: [1],
        }],
        listFuelPurchases: async () => [fuelPurchase],
        listCorrectionReferences: async (sourceId: string) => sourceId === "fuel-purchase-1"
          ? [{ sourceId: "historical-correction:fuel-amount-correction", revision: 1 }]
          : [],
        listFuelCostRateHistory: async () => [{
          calculationVersion: "business-expenses.fuel-cost-rate-history.v1",
          effectiveFrom: "2026-10-31", completionBusinessDate: "2026-10-30",
          costPaisePerKm: { numerator: "150", denominator: "1" },
          cumulativeSpendPaise: 15000, cumulativeDistanceKm: 100,
          intervalEndCheckpointIds: ["fuel-checkpoint"], sourcePurchaseIds: ["fuel-purchase-1"],
          sourceRevisions: [1],
        }],
      } as never,
      {
        getReport: async () => ({
          businessStartDate: "2026-01-01",
          businessSettingsSourceId: "business-settings:primary",
          businessSettingsRevision: 7,
          result: { sources: [{
            sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 3, scheduleVersion: 2,
            sourceAmountPaise: 500, disposition: "allocated",
            daily: [{ date: "2026-11-01", amountPaise: 500, sourceId: "loan:emi:1",
              sourceKind: "emi", sourceVersion: 3, scheduleVersion: 2 }],
          }] },
        }),
      } as never,
      { submittedTripFinancialRecords: async () => [{
        id: "work:trip-financial-obligation:trip-1", revision: 2,
        data: { kind: "completed_ride_financials", status: "submitted",
          tripContext: { schemaVersion: 1, shiftId: "shift-1", driverId: "driver-1", assignmentId: "assignment-1", vehicleId, operationalDate: "2026-11-01" }, tollPaise: 50, tollPayer: "driver",
          parkingPaise: 40, parkingPayer: "customer" },
      }, {
        id: "legacy-trip-financial-2", revision: 1,
        data: { kind: "completed_ride_financials", status: "submitted", tollPaise: 25, tollPayer: "driver" },
      }] } as never,
      { list: async () => [{
        id: dailyId, revision: 4,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId,
          operationalDate: "2026-11-01", totalBusinessKm: 100, unallocatedBusinessKm: 0, entries: [{
            shiftId: "shift-1", allocationStatus: "allocated", businessKm: 100,
          }] },
      }] } as never,
    );
    const result = await service.calculate("2026-11-01", "2026-11-01");
    expect(result.activeDrivingDayCount).toBe(1);
    expect(result.averageBusinessKmPerActiveDrivingDay).toBe(100);
    expect(result.sharedPrerequisites.businessStartDate).toMatchObject({
      componentId: "business-start-date", status: "available", value: "2026-01-01",
      provenance: [{ sourceId: "business-settings:primary", revision: 7 }],
    });
    expect(result.sharedPrerequisites.vehicleIdentity).toMatchObject({
      componentId: "vehicle-identity", status: "available", value: vehicleId,
      provenance: [{ sourceId: vehicleId, revision: 1 }],
    });
    expect(result.sharedPrerequisites.confirmedBusinessDistance.status).toBe("incomplete");
    expect("value" in result.sharedPrerequisites.confirmedBusinessDistance).toBe(false);
    expect(result.daily[0].activeDrivingDay).toBe(true);
    expect(result.provenance.sourceIds).toContain(dailyId);
    expect(result.totalCostPaise).toBe(26_650);
    expect(result.daily[0].costs).toMatchObject({
      fuel: 15_000, maintenance: 2_000, "platform-fee": 100,
      "traffic-challan": 9_000, emi: 500, miscellaneous: 50,
    });
    expect(result.provenance.sourceIds).toContain("paid-challan-1");
    expect(result.provenance.sourceIds).not.toContain("unpaid-challan-1");
    expect(result.provenance.sourceIds).toContain("fuel-purchase-1");
    expect(result.provenance.sourceIds).toContain("historical-correction:fuel-amount-correction");
    expect(result.provenance.sourceIds).toContain("maintenance-accrual-1");
    expect(result.provenance.sourceIds).toContain("maintenance-rate-history-1");
    expect(result.provenance.sourceIds).toContain("loan:emi:1");
    expect(result.provenance.sourceIds).toContain("work:trip-financial-obligation:trip-1");
    expect(result.daily[0].complete).toBe(false);
    expect(result.provenance.completeness).toContainEqual(expect.objectContaining({ source: "trip-financials", status: "incomplete" }));
    expect(result.provenance.completeness).toContainEqual(expect.objectContaining({
      source: "business-expenses", status: "review-required",
      detail: expect.stringContaining("Legacy toll/parking expense legacy-parking-unclear"),
    }));
  });
;

  it("uses immutable trip operational date and rejects a ride assigned to a different finalized shift", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-01";
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1 }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [],
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [{
        id: "work:trip-financial-obligation:cross-boundary-trip", revision: 2,
        data: { kind: "completed_ride_financials", status: "submitted",
          createdAt: "2026-11-02T04:10:00+05:30",
          tripContext: { schemaVersion: 1, shiftId: "shift-expected", driverId: "driver-1",
            assignmentId: "assignment-1", vehicleId, operationalDate } },
      }] } as never,
      { list: async () => [{
        id: dailyId, revision: 4,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId, operationalDate,
          totalBusinessKm: 100, unallocatedBusinessKm: 0, entries: [{
            shiftId: "different-shift", allocationStatus: "allocated", businessKm: 100, personalKm: 40,
          }] },
      }] } as never,
    );
    const result = await service.calculate(operationalDate, operationalDate);
    expect(result.distanceSummary.totalBusinessKm).toBe(100);
    expect(result.activeDrivingDayCount).toBe(0);
    expect(result.averageBusinessKmPerActiveDrivingDay).toBeNull();
    expect(result.distanceSummary.complete).toBe(false);
    expect(result.provenance.completeness).toContainEqual(expect.objectContaining({
      source: "active-driving-day-distance", status: "incomplete",
    }));
  });

  it("keeps a zero-kilometre active day when its immutable shift context has no finalized distance row", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-01";
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1 }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [],
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [{
        id: "work:trip-financial-obligation:distance-pending-trip", revision: 1,
        data: { kind: "cancellation_fee", status: "submitted", feePaise: 0,
          tripContext: { schemaVersion: 1, shiftId: "shift-a", driverId: "driver-1",
            assignmentId: "assignment-1", vehicleId, operationalDate } },
      }] } as never,
      { list: async () => [] } as never,
    );
    const result = await service.calculate(operationalDate, operationalDate);
    expect(result.activeDrivingDayCount).toBe(1);
    expect(result.averageBusinessKmPerActiveDrivingDay).toBe(0);
    expect(result.distanceSummary.totalBusinessKm).toBe(0);
    expect(result.distanceSummary.complete).toBe(false);
  });

  it("withholds unallocated boundary distance from historical summaries", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-01";
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1 }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [],
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [{
        id: "work:trip-financial-obligation:boundary-trip", revision: 1,
        data: { kind: "completed_ride_financials", status: "submitted",
          tripContext: { schemaVersion: 1, shiftId: "shift-a", driverId: "driver-1",
            assignmentId: "assignment-1", vehicleId, operationalDate } },
      }] } as never,
      { list: async () => [{
        id: dailyId, revision: 5,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId, operationalDate,
          totalBusinessKm: 25, unallocatedBusinessKm: 25, entries: [{
            shiftId: "shift-a", allocationStatus: "awaiting_operational_boundary", businessKm: 25,
          }] },
      }] } as never,
    );
    const result = await service.calculate(operationalDate, operationalDate);
    expect(result.activeDrivingDayCount).toBe(1);
    expect(result.distanceSummary.totalBusinessKm).toBe(0);
    expect(result.averageBusinessKmPerActiveDrivingDay).toBe(0);
    expect(result.distanceSummary.complete).toBe(false);
  });

  it("allocates Driver-paid toll/parking from an Admin-declared missing trip exactly once", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const backfillId = "historical-trip-backfill:paper-trip-costs";
    const backfill = {
      id: backfillId, revision: 3,
      data: { schemaVersion: 1, kind: "historical_trip_backfill", backfillId: "paper-trip-costs",
        status: "submitted", attribution: "admin_declared", driverId: "driver-1", vehicleId,
        operationalDate: "2026-11-10", startedAt: "2026-11-10T08:00:00.000Z",
        endedAt: "2026-11-10T08:30:00.000Z", farePaise: 25000,
        tollPaise: 700, tollPayer: "driver", parkingPaise: 300, parkingPayer: "customer",
        reason: "Reconciled from trip sheet", recordedAt: "2026-11-11T00:00:00.000Z",
        actor: { role: "admin", actorId: "admin-1" } },
    };
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      { listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [] } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [] } as never,
      undefined,
      { list: async () => [backfill] } as never,
    );
    const result = await service.calculate("2026-11-10", "2026-11-10");
    expect(result.totalCostPaise).toBe(700);
    expect(result.daily[0].costs.miscellaneous).toBe(700);
    expect(result.provenance.sourceIds).toContain(backfillId);
  });

  it("recalculates corrected backfill toll/parking payer shares and withholds a duplicate expense link", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const backfillId = "historical-trip-backfill:corrected-paper-trip";
    const backfill = {
      id: backfillId, revision: 1,
      data: { schemaVersion: 1, kind: "historical_trip_backfill", backfillId: "corrected-paper-trip",
        status: "submitted", attribution: "admin_declared", driverId: "driver-1", vehicleId,
        operationalDate: "2026-11-10", startedAt: "2026-11-10T08:00:00.000Z",
        endedAt: "2026-11-10T08:30:00.000Z", farePaise: 25000,
        tollPaise: 700, tollPayer: "driver", parkingPaise: 300, parkingPayer: "customer",
        reason: "Reconciled from trip sheet", recordedAt: "2026-11-11T00:00:00.000Z",
        actor: { role: "admin", actorId: "admin-1" } },
    };
    const duplicateId = "expense-linked-to-backfill";
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{
          id: duplicateId, revision: 1,
          data: { sourceKind: "miscellaneous", businessDate: "2026-11-10", amountPaise: 700,
            effect: "charge", category: "Toll", tripExpenseTreatment: "already-in-trip-closeout",
            tripFinancialSourceId: backfillId, tripFinancialComponent: "toll" },
        }],
        listDailyExpenseOutputs: async () => [{
          businessDate: "2026-11-10", platformFeesPaise: 0, trafficChallansPaise: 0,
          miscellaneousPaise: 700, sourceIds: [duplicateId], sourceRevisions: [1],
        }],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [] } as never,
      undefined,
      { list: async () => [backfill] } as never,
      { project: async () => ({
        data: { ...backfill.data, tollPaise: 900, tollPayer: "customer",
          parkingPaise: 450, parkingPayer: "driver" },
        correctionChainRevision: 2,
        correctionRefs: [{ sourceId: "historical-correction:backfill-payer-fix",
          revision: 1, chainRevision: 2 }],
      }) } as never,
    );
    const result = await service.calculate("2026-11-10", "2026-11-10");
    expect(result.totalCostPaise).toBe(450);
    expect(result.daily[0].costs.miscellaneous).toBe(450);
    expect(result.provenance.sourceIds).toContain(backfillId);
    expect(result.provenance.sourceIds).toContain("historical-correction:backfill-payer-fix");
    expect(result.provenance.sourceIds).not.toContain(duplicateId);
    expect(result.provenance.completeness).toContainEqual(expect.objectContaining({
      source: "business-expenses", status: "review-required",
      detail: expect.stringContaining("invalid trip-financial duplicate link"),
    }));
  });

  it("rejects a stale operating pair before returning the independent Performance distance projection", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operating = {
      schemaVersion: 1 as const, driverId: "driver-1", vehicleId, assignmentId: "assignment-1",
      selectionRevision: 1, driverRevision: 1, vehicleRevision: 1, assignmentRevision: 1,
    };
    const operatingVehicle = { schemaVersion: 1 as const, vehicleId, vehicleRevision: 1 };
    let contextCaptured = false;
    const configuration = {
      getForReadOnly: async () => { contextCaptured = true; return operating; },
      getVehicleForReadOnly: async () => operatingVehicle,
      assertCurrentForReadOnly: async () => { throw new Error("operating_configuration_stale"); },
      assertVehicleCurrentForReadOnly: async () => { throw new Error("operating_configuration_stale"); },
    };
    const service = new FullCostBreakevenService(
      { list: async () => {
        expect(contextCaptured).toBe(true);
        return [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }];
      } } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [], listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [], listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ result: { sources: [] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [] } as never,
      configuration,
    );
    await expect(service.calculate("2026-11-01", "2026-11-01"))
      .rejects.toThrow("operating_configuration_stale");
  });

});


describe("FullCostBreakevenService source snapshot consistency", () => {
  it("rejects a mixed-revision direct Full-Cost read when a source changes during projection", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    let repositoryReads = 0;
    const records = {
      list: async () => {
        repositoryReads += 1;
        const revision = repositoryReads < 3 ? 1 : 2;
        return [{
          id: "feature:business-expenses:platform-fee:source",
          revision,
          updatedAt: revision === 1 ? "2026-11-01T00:00:00.000Z" : "2026-11-01T00:00:01.000Z",
        }];
      },
    };
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [],
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({
        businessStartDate: "2026-01-01",
        businessSettingsRevision: 1,
        result: { sources: [], daily: [], monthly: [] },
      }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      records as never,
    );

    await expect(service.getSourceProjection("2026-11-01", "2026-11-01"))
      .rejects.toThrow("full_cost_breakeven_source_snapshot_changed_during_calculation");
    expect(repositoryReads).toBe(3);
  });
  it("isolates a failed dated-expense read while retaining independent EMI and Compliance allocations", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => { throw new Error("expense_entries_unavailable"); },
        listDailyExpenseOutputs: async () => [],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 2,
        result: { sources: [
          { sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1, disposition: "allocated",
            daily: [{ date: "2026-11-01", amountPaise: 500, sourceId: "loan:emi:1",
              sourceKind: "emi", sourceVersion: 1 }] },
          { sourceId: "compliance:1", sourceKind: "compliance", sourceVersion: 1, disposition: "allocated",
            daily: [{ date: "2026-11-01", amountPaise: 300, sourceId: "compliance:1",
              sourceKind: "compliance", sourceVersion: 1 }] },
        ] } }) } as never,
      { submittedTripFinancialRecords: async () => [] } as never,
      { list: async () => [] } as never,
    );
    const result = await service.calculate("2026-11-01", "2026-11-01");
    expect(result.componentResults.emi).toMatchObject({ status: "available", value: 500 });
    expect(result.componentResults.compliance).toMatchObject({ status: "available", value: 300 });
    expect(result.componentResults["platform-fees"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("expense_entries_unavailable"),
    });
    expect(result.componentResults["paid-challans"].status).toBe("unavailable");
    expect(result.daily[0].complete).toBe(false);
  });

  it("keeps dated expenses and fixed allocations while withholding trip-dependent readiness after a trip read failure", async () => {
    const vehicleId = "feature:vehicle:MH01AB1234";
    const operationalDate = "2026-11-01";
    const dailyId = "work:daily-business-km:" + encodeURIComponent(vehicleId) + ":" + operationalDate;
    const service = new FullCostBreakevenService(
      { list: async () => [{ id: vehicleId, revision: 1, data: { lifecycleState: "active" } }] } as never,
      { listVehicleRecords: async () => ({ accruals: [], visits: [], expenses: [], rateHistory: [] }) } as never,
      {
        listExpenseEntries: async () => [{
          id: "platform-fee-1", revision: 1,
          data: { sourceKind: "platform_fee", businessDate: operationalDate, amountPaise: 100,
            effect: "charge", alreadyNettedFromIncome: false },
        }],
        listDailyExpenseOutputs: async () => [{
          businessDate: operationalDate, platformFeesPaise: 100, trafficChallansPaise: 0,
          miscellaneousPaise: 0, sourceIds: ["platform-fee-1"], sourceRevisions: [1],
        }],
        listFuelPurchases: async () => [],
        listFuelCostRateHistory: async () => [],
      } as never,
      { getReport: async () => ({ businessStartDate: "2026-01-01",
        businessSettingsSourceId: "business-settings:primary", businessSettingsRevision: 2,
        result: { sources: [{ sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1,
          disposition: "allocated", daily: [{ date: operationalDate, amountPaise: 500,
            sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 1 }] }] } }) } as never,
      { submittedTripFinancialRecords: async () => { throw new Error("trip_financial_read_unavailable"); } } as never,
      { list: async () => [{
        id: dailyId, revision: 3,
        data: { schemaVersion: 1, kind: "daily_business_kilometres", vehicleId,
          operationalDate, totalBusinessKm: 0, unallocatedBusinessKm: 0, entries: [] },
      }] } as never,
    );
    const result = await service.calculate(operationalDate, operationalDate);
    expect(result.componentResults["platform-fees"]).toMatchObject({ status: "available", value: 100 });
    expect(result.componentResults.emi).toMatchObject({ status: "available", value: 500 });
    expect(result.componentResults["miscellaneous-expenses"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("trip_financial_read_unavailable"),
    });
    expect(result.componentResults["active-driving-days"]).toMatchObject({
      status: "unavailable", reason: expect.stringContaining("trip_financial_read_unavailable"),
    });
    expect(result.sharedPrerequisites.confirmedBusinessDistance.status).toBe("available");
    expect(result.daily[0].complete).toBe(false);
  });

});
