import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calculateFuelIntervals } from "../packages/features/business-expenses";
import { projectFuelHistoricalDailyAllocationsV1 } from "../packages/application/src/full-cost-breakeven-fuel-historical-allocation";

describe("shared browser–Room historical Fuel parity fixture", () => {
  it("derives the same historical allocation from the canonical Fuel and Work source envelopes", () => {
    const fixture = JSON.parse(readFileSync(
      "android/app/src/androidTest/assets/fuel-historical-projection-v1.json", "utf8",
    ));
    const fuelRecords = fixture.records.filter((record: any) => record.data.kind === "fuel_purchase");
    const dailyRecord = fixture.records.find((record: any) => record.data.kind === "daily_business_kilometres");
    const expected = fixture.expected;
    const actual = projectFuelHistoricalDailyAllocationsV1({
      purchases: fuelRecords.map((record: any) => ({
        id: record.id, revision: record.revision, data: record.data,
      })),
      intervals: calculateFuelIntervals(fuelRecords.map((record: any) => record.data)),
      dailyDistances: [{
        date: dailyRecord.data.operationalDate,
        complete: dailyRecord.data.unallocatedBusinessKm === 0,
        businessKm: dailyRecord.data.totalBusinessKm,
        entries: dailyRecord.data.entries,
        sourceId: dailyRecord.id,
        sourceRevision: dailyRecord.revision,
      }],
    }).get(expected.operationalDate);
    expect(actual).toMatchObject({
      businessKm: expected.businessKm,
      fuelCostPaise: expected.fuelCostPaise,
      complete: expected.complete,
      sourcePurchaseIds: expected.sourcePurchaseIds,
      sourcePurchaseRevisions: expected.sourcePurchaseRevisions,
      shiftEventIds: [...expected.shiftEventIds].sort(),
    });
  });
});
