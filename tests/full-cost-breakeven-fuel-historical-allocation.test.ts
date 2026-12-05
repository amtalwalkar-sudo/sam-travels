import { describe, expect, it } from "vitest";
import { calculateFuelIntervals, type FuelPurchaseV1 } from "../packages/features/business-expenses";
import { projectFuelHistoricalDailyAllocationsV1 } from "../packages/application/src/full-cost-breakeven-fuel-historical-allocation";

const vehicleId = "feature:vehicle:MH01AB1234";
function purchase(id: string, revision: number, occurredAt: string, odometerKm: number,
  partialRefill: boolean, amountPaise: number) {
  const data: FuelPurchaseV1 = {
    schemaVersion: 1, kind: "fuel_purchase", id, revision,
    businessDate: occurredAt.slice(0, 10), occurredAt, vehicleId, odometerKm,
    pricePaisePerKg: 10_000, amountPaise, partialRefill,
  };
  return { id, revision, data };
}
function shift(overrides: Partial<{
  shiftId: string; shiftStartEventId: string; shiftEndEventId: string;
  shiftStartedAt: string; shiftEndedAt: string; startOdometerKm: number;
  endOdometerKm: number; businessKm: number; allocationStatus: string;
}> = {}) {
  return {
    shiftId: "shift-1", shiftStartEventId: "start-1", shiftEndEventId: "end-1",
    shiftStartedAt: "2026-11-02T08:00:00.000Z", shiftEndedAt: "2026-11-02T11:00:00.000Z",
    startOdometerKm: 100, endOdometerKm: 140, businessKm: 40,
    allocationStatus: "allocated", ...overrides,
  };
}
function project(purchases: ReturnType<typeof purchase>[], dailyDistances: Array<{
  date: string; complete: boolean; businessKm: number; entries: ReturnType<typeof shift>[];
}>) {
  return projectFuelHistoricalDailyAllocationsV1({
    purchases, intervals: calculateFuelIntervals(purchases.map(item => item.data)), dailyDistances,
  });
}
const baseline = purchase("fuel-open", 1, "2026-11-02T07:00:00.000Z", 100, false, 99_999);
const partial = purchase("fuel-partial", 1, "2026-11-02T09:00:00.000Z", 120, true, 2_000);
const closing = purchase("fuel-close", 1, "2026-11-02T12:00:00.000Z", 150, false, 3_000);

describe("historical Fuel interval-to-daily-kilometre projection", () => {
  it("allocates exact odometer overlap and excludes the opening baseline spend", () => {
    const result = project([closing, partial, baseline], [{
      date: "2026-11-02", complete: true, businessKm: 40, entries: [shift()],
    }]).get("2026-11-02");
    expect(result).toMatchObject({
      businessKm: 40, fuelCostPaise: 4_000, complete: true,
      sourcePurchaseIds: ["fuel-close", "fuel-partial"],
      sourcePurchaseRevisions: [1, 1],
    });
    expect(result?.sourcePurchaseIds).not.toContain("fuel-open");
  });

  it("splits a checkpoint-crossing operational day by odometer overlap, not elapsed time", () => {
    const result = project([baseline, partial, closing], [{
      date: "2026-11-02", complete: true, businessKm: 30,
      entries: [shift({ startOdometerKm: 90, endOdometerKm: 120, businessKm: 30 })],
    }]).get("2026-11-02");
    expect(result).toMatchObject({ businessKm: 0, fuelCostPaise: 0, complete: false });
    expect(result?.reason).toContain("does not cover all confirmed business kilometres");
  });

  it("withholds dates outside completed measured evidence and open intervals", () => {
    const result = project([baseline, partial], [{
      date: "2026-11-02", complete: true, businessKm: 40, entries: [shift()],
    }]).get("2026-11-02");
    expect(result).toBeUndefined();
  });

  it("withholds a measured operational date when shift odometer evidence is missing", () => {
    const result = project([baseline, partial, closing], [{
      date: "2026-11-02", complete: true, businessKm: 40,
      entries: [shift({ startOdometerKm: undefined, endOdometerKm: undefined })],
    }]).get("2026-11-02");
    expect(result).toMatchObject({ businessKm: 0, fuelCostPaise: 0, complete: false });
    expect(result?.reason).toContain("does not cover all confirmed business kilometres");
  });

  it("keeps unallocated Work contributions withheld", () => {
    const result = project([baseline, partial, closing], [{
      date: "2026-11-02", complete: false, businessKm: 0,
      entries: [shift({ allocationStatus: "awaiting_operational_boundary" })],
    }]).get("2026-11-02");
    expect(result).toBeUndefined();
  });

  it("rebuilds corrected interval spend deterministically across retries", () => {
    const corrected = purchase("fuel-partial", 2, "2026-11-02T09:00:00.000Z", 120, true, 2_500);
    const purchases = [baseline, corrected, closing];
    const daily = [{ date: "2026-11-02", complete: true, businessKm: 40, entries: [shift()] }];
    const first = project(purchases, daily).get("2026-11-02");
    const retry = project(purchases, daily).get("2026-11-02");
    expect(first).toEqual(retry);
    expect(first).toMatchObject({
      businessKm: 40, fuelCostPaise: 4_400, complete: true,
      sourcePurchaseIds: ["fuel-close", "fuel-partial"],
      sourcePurchaseRevisions: [1, 2],
    });
  });

  it("does not allocate personal odometer gaps outside a shift segment", () => {
    const result = project([baseline, partial, closing], [{
      date: "2026-11-02", complete: true, businessKm: 30,
      entries: [shift({ startOdometerKm: 110, endOdometerKm: 140, businessKm: 30 })],
    }]).get("2026-11-02");
    expect(result).toMatchObject({ businessKm: 30, fuelCostPaise: 3_000, complete: true });
  });

  it("matures multiple consecutive full-to-full intervals onto their own operational dates", () => {
    const partial2 = purchase("fuel-partial-2", 1, "2026-11-03T09:00:00.000Z", 170, true, 2_000);
    const closing2 = purchase("fuel-close-2", 1, "2026-11-03T12:00:00.000Z", 200, false, 3_000);
    const dayOne = shift({
      shiftId: "shift-day-one", shiftStartEventId: "start-day-one", shiftEndEventId: "end-day-one",
      shiftStartedAt: "2026-11-02T08:00:00.000Z", shiftEndedAt: "2026-11-02T11:00:00.000Z",
      startOdometerKm: 100, endOdometerKm: 150, businessKm: 50,
    });
    const dayTwo = shift({
      shiftId: "shift-day-two", shiftStartEventId: "start-day-two", shiftEndEventId: "end-day-two",
      shiftStartedAt: "2026-11-03T08:00:00.000Z", shiftEndedAt: "2026-11-03T11:00:00.000Z",
      startOdometerKm: 150, endOdometerKm: 200, businessKm: 50,
    });
    const result = project([baseline, partial, closing, partial2, closing2], [
      { date: "2026-11-02", complete: true, businessKm: 50, entries: [dayOne] },
      { date: "2026-11-03", complete: true, businessKm: 50, entries: [dayTwo] },
    ]);
    expect(result.get("2026-11-02")).toMatchObject({
      businessKm: 50, fuelCostPaise: 5_000, complete: true,
      sourcePurchaseIds: ["fuel-close", "fuel-partial"],
    });
    expect(result.get("2026-11-03")).toMatchObject({
      businessKm: 50, fuelCostPaise: 5_000, complete: true,
      sourcePurchaseIds: ["fuel-close-2", "fuel-partial-2"],
    });
  });

  it("rebuilds the affected interval when a closing checkpoint odometer is corrected", () => {
    const correctedClosing = purchase("fuel-close", 2, "2026-11-02T12:00:00.000Z", 160, false, 3_000);
    const result = project([baseline, partial, correctedClosing], [{
      date: "2026-11-02", complete: true, businessKm: 40, entries: [shift()],
    }]).get("2026-11-02");
    expect(result).toMatchObject({
      businessKm: 40, complete: true,
      sourcePurchaseIds: ["fuel-close", "fuel-partial"],
      sourcePurchaseRevisions: [2, 1],
    });
    expect(result?.fuelCostPaise).toBe(3_333);
  });

  it("withholds the historical interval when its closing full-tank checkpoint is reversed", () => {
    const result = project([baseline, partial], [{
      date: "2026-11-02", complete: true, businessKm: 40, entries: [shift()],
    }]);
    expect(result.has("2026-11-02")).toBe(false);
  });

  it("rebuilds the daily projection after confirmed Work distance is corrected", () => {
    const correctedShift = shift({
      endOdometerKm: 135, businessKm: 35,
      shiftEndEventId: "end-1-revision-2",
    });
    const result = project([baseline, partial, closing], [{
      date: "2026-11-02", complete: true, businessKm: 35, entries: [correctedShift],
    }]).get("2026-11-02");
    expect(result).toMatchObject({ businessKm: 35, fuelCostPaise: 3_500, complete: true });
    expect(result?.shiftEventIds).toContain("end-1-revision-2");
  });

  it("rejects regressing checkpoint odometers even if a stale interval claims availability", () => {
    const regressed = purchase("fuel-close", 2, "2026-11-02T12:00:00.000Z", 90, false, 3_000);
    expect(() => projectFuelHistoricalDailyAllocationsV1({
      purchases: [baseline, partial, regressed],
      intervals: [{
        status: "available", startCheckpointId: "fuel-open", endCheckpointId: "fuel-close",
        distanceKm: 50, spendPaise: 5_000,
        sourcePurchaseIds: ["fuel-partial", "fuel-close"], sourceRevisions: [1, 2],
      }],
      dailyDistances: [{ date: "2026-11-02", complete: true, businessKm: 40, entries: [shift()] }],
    })).toThrow("fuel_historical_interval_checkpoint_evidence_invalid");
  });
});
