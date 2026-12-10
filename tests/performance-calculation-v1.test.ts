import { describe, expect, it } from "vitest";
import {
  allocatePreBusinessRecoveryV1,
  calculatePerformanceV1,
  type PerformanceCalculationInputV1,
} from "../packages/domain/src/performance-calculation-v1";
import { buildPerformancePassbookV1, expectedCumulativeDriverTargetV1 } from "../packages/domain/src/performance-passbook-v1";

function fixture(overrides: Partial<PerformanceCalculationInputV1> = {}): PerformanceCalculationInputV1 {
  return {
    businessStartDate: "2026-03-15",
    periodFrom: "2026-04-01",
    periodTo: "2026-04-30",
    monthlyDriverTargetPaise: 50_000,
    revenue: [
      { date: "2026-03-15", grossFarePaise: 10_000, cancellationFeePaise: 500, verified: true,
        sourceRefs: [{ sourceId: "fare-1", revision: 1 }, { sourceId: "cancel-1", revision: 1 }] },
      { date: "2026-04-05", grossFarePaise: 20_000, cancellationFeePaise: 0, verified: true,
        sourceRefs: [{ sourceId: "fare-2", revision: 2 }] },
    ],
    costs: [
      { date: "2026-03-20", kind: "emi", amountPaise: 3_000, verified: true,
        sourceRefs: [{ sourceId: "emi-1", revision: 1 }] },
      { date: "2026-04-05", kind: "compliance", amountPaise: 1_000, verified: true,
        sourceRefs: [{ sourceId: "compliance-1", revision: 1 }] },
      { date: "2026-04-05", kind: "platform-fee", amountPaise: 500, verified: true,
        sourceRefs: [{ sourceId: "platform-1", revision: 1 }] },
    ],
    preBusinessRecovery: [
      { sourceId: "pre-business-manual-1", revision: 1, amountPaise: 18_000, note: "Initial setup",
        origin: "manual", businessDate: "2026-03-01" },
    ],
    completeness: [{ source: "verified-records", status: "complete" }],
    ...overrides,
  };
}

describe("Performance Calculation Contract v1.0", () => {
  it("includes Admin-declared historical fare in revenue while retaining attribution in provenance", () => {
    const sourceId = "historical-trip-backfill:paper-trip-1";
    const result = calculatePerformanceV1(fixture({
      revenue: [{
        date: "2026-04-07", grossFarePaise: 8_750, cancellationFeePaise: 0, verified: true,
        attribution: "admin_declared",
        sourceRefs: [{ sourceId, revision: 4, attribution: "admin_declared" }],
      }],
    }));
    expect(result.period.revenuePaise).toBe(8_750);
    expect(result.provenance.sourceRefs).toContainEqual({
      sourceId, revision: 4, attribution: "admin_declared",
    });
    expect(result.passbook.daily.find(row => row.date === "2026-04-07")?.sourceRefs)
      .toContainEqual({ sourceId, revision: 4, attribution: "admin_declared" });
  });


  it("recovers each pre-business source over exactly 18 months from business start", () => {
    const result = allocatePreBusinessRecoveryV1("2026-03-15", [
      { sourceId: "pre-1", revision: 1, amountPaise: 18_000, note: "setup", origin: "manual", businessDate: "2026-03-01" },
    ]);
    expect(result.from).toBe("2026-03-15");
    expect(result.toExclusive).toBe("2027-09-15");
    expect(result.daily[0].date).toBe("2026-03-15");
    expect(result.daily[result.daily.length - 1].date).toBe("2027-09-14");
    expect(result.daily.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(18_000);
    expect(result.daily.every(row => row.date < result.toExclusive)).toBe(true);
  });

  it("includes only explicitly dated costs strictly before Business Start Date", () => {
    const result = allocatePreBusinessRecoveryV1("2026-03-15", [
      { sourceId: "eligible-before", revision: 1, amountPaise: 1_000, note: "before", origin: "manual", businessDate: "2026-03-14" },
      { sourceId: "excluded-on-start", revision: 1, amountPaise: 2_000, note: "on start", origin: "manual", businessDate: "2026-03-15" },
      { sourceId: "excluded-after", revision: 1, amountPaise: 3_000, note: "after", origin: "manual", businessDate: "2026-03-16" },
      { sourceId: "excluded-undated", revision: 1, amountPaise: 4_000, note: "undated", origin: "manual" },
    ]);
    expect(result.totalPaise).toBe(1_000);
    expect(new Set(result.daily.map(row => row.sourceId))).toEqual(new Set(["eligible-before"]));
  });

  it("keeps the 18-month recovery window correct across leap day and a month-end start", () => {
    const result = allocatePreBusinessRecoveryV1("2024-01-31", [
      { sourceId: "leap-year-recovery", revision: 1, amountPaise: 1_800, note: "historical setup", origin: "manual", businessDate: "2024-01-30" },
    ]);
    expect(result.from).toBe("2024-01-31");
    expect(result.toExclusive).toBe("2025-07-31");
    expect(result.daily.some(row => row.date === "2024-02-29")).toBe(true);
    expect(result.daily[0].date).toBe("2024-01-31");
    expect(result.daily.at(-1)?.date).toBe("2025-07-30");
    expect(result.daily.every(row => row.date < result.toExclusive)).toBe(true);
    expect(result.daily.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(1_800);
  });

  it("recovers the aggregate pool in 18 equal monthly instalments with date clamping", () => {
    const result = allocatePreBusinessRecoveryV1("2026-03-15", [
      { sourceId: "partial-month", revision: 1, amountPaise: 54_900, note: "setup", origin: "manual", businessDate: "2026-03-01" },
    ]);
    const firstCycle = result.daily.filter(row => row.date >= "2026-03-15" && row.date < "2026-04-15")
      .reduce((sum, row) => sum + row.amountPaise, 0);
    const secondCycle = result.daily.filter(row => row.date >= "2026-04-15" && row.date < "2026-05-15")
      .reduce((sum, row) => sum + row.amountPaise, 0);
    expect(firstCycle).toBe(3_050);
    expect(secondCycle).toBe(3_050);
    expect(result.toExclusive).toBe("2027-09-15");
    expect(result.daily.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(54_900);
  });


  it("assigns indivisible recovery paise to the earliest monthly instalments", () => {
    const result = allocatePreBusinessRecoveryV1("2026-01-31", [
      { sourceId: "remainder", revision: 1, amountPaise: 19, note: "remainder", origin: "manual", businessDate: "2026-01-30" },
    ]);
    const monthlyTotals = Array.from({ length: 18 }, (_, index) => {
      const from = new Date(Date.UTC(2026, 0, 31));
      const monthIndex = 2026 * 12 + from.getUTCMonth() + index;
      const year = Math.floor(monthIndex / 12);
      const month = monthIndex % 12;
      const day = Math.min(31, new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
      const start = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
      const nextIndex = monthIndex + 1;
      const nextYear = Math.floor(nextIndex / 12);
      const nextMonth = nextIndex % 12;
      const nextDay = Math.min(31, new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate());
      const end = new Date(Date.UTC(nextYear, nextMonth, nextDay)).toISOString().slice(0, 10);
      return result.daily.filter(row => row.date >= start && row.date < end)
        .reduce((sum, row) => sum + row.amountPaise, 0);
    });
    expect(monthlyTotals).toEqual([2, ...Array(17).fill(1)]);
  });

  it("allocates remainder paise across the earliest monthly instalments", () => {
    const result = allocatePreBusinessRecoveryV1("2026-03-15", [
      { sourceId: "a", revision: 1, amountPaise: 1, note: "one paise", origin: "manual", businessDate: "2026-03-01" },
      { sourceId: "b", revision: 1, amountPaise: 2, note: "two paise", origin: "manual", businessDate: "2026-03-01" },
    ]);
    expect(result.totalPaise).toBe(3);
    expect(result.daily.filter(row => row.amountPaise > 0).map(row => [row.date, row.amountPaise]))
      .toEqual([["2026-03-15", 1], ["2026-04-15", 1], ["2026-05-15", 1]]);
    expect(result.daily.filter(row => row.sourceId === "a")
      .reduce((sum, row) => sum + row.amountPaise, 0)).toBe(1);
    expect(result.daily.filter(row => row.sourceId === "b")
      .reduce((sum, row) => sum + row.amountPaise, 0)).toBe(2);
  });

  it("keeps EMI and compliance distinct from the pre-business recovery bucket", () => {
    const result = calculatePerformanceV1(fixture());
    const aprilFirst = result.daily[0];
    expect(aprilFirst.costs.emi).toBe(0);
    expect(aprilFirst.costs.compliance).toBe(0);
    expect(aprilFirst.costs["pre-business-manual-recovery"]).toBeGreaterThan(0);
    expect(result.recovery.daily.every(row => row.origin === "manual")).toBe(true);
    expect(result.daily.some(row => row.costs.emi > 0)).toBe(false);
    expect(result.daily.some(row => row.costs.compliance > 0)).toBe(true);
  });

  it("calculates lifetime position independently from selected-period profit", () => {
    const result = calculatePerformanceV1(fixture());
    expect(result.period.revenuePaise).toBe(20_000);
    expect(result.period.costPaise).toBeGreaterThan(1_500);
    expect(result.period.profitPaise).toBe(result.period.revenuePaise - result.period.costPaise);
    expect(result.lifetime.revenuePaise).toBe(30_500);
    expect(result.lifetime.profitPaise).toBe(result.lifetime.revenuePaise - result.lifetime.costPaise);
    expect(result.lifetime.targetPositionPaise).toBeUndefined();
    expect(result.lifetime.targetAchievementReadiness.status).toBe("unavailable");
    expect(result.lifetime.elapsedCalendarMonths).toBe(2);
  });

  it("prorates only the first calendar month's Driver Target from the start date", () => {
    const result = calculatePerformanceV1(fixture({
      periodFrom: "2026-04-01", periodTo: "2026-04-30",
      monthlyDriverTargetPaise: 31_000,
    }));
    // March 15-31 is 17 of 31 days; April and later months are full.
    expect(result.lifetime.elapsedCalendarMonths).toBe(2);
    expect(result.lifetime.targetPaise).toBe(17_000 + 31_000);
    expect(result.period.targetPaise).toBe(31_000);
  });

  it("keeps full later-month obligations when the selected period includes only part of a month", () => {
    const result = calculatePerformanceV1(fixture({
      periodFrom: "2026-04-05", periodTo: "2026-05-15",
      monthlyDriverTargetPaise: 30_000,
    }));
    // Both April and May carry the full monthly obligation even though the selected range is partial.
    expect(result.period.monthlyDriverTargetPaise).toBe(30_000);
    expect(result.period.targetPaise).toBe(60_000);
    // Lifetime includes startup-only March proration and full April and May obligations.
    expect(result.lifetime.targetPaise).toBe(16_452 + 30_000 + 30_000);
  });

  it("prorates the configured monthly target for a one-day selected period", () => {
    const result = calculatePerformanceV1(fixture({ periodFrom: "2026-04-05", periodTo: "2026-04-05" }));
    expect(result.period.monthlyDriverTargetPaise).toBe(50_000);
    expect(result.period.targetPaise).toBe(50_000);
    expect(result.daily).toHaveLength(1);
  });

  it("excludes unverified source facts and exposes their incompleteness", () => {
    const result = calculatePerformanceV1(fixture({
      revenue: [{ date: "2026-04-05", grossFarePaise: 99_000, cancellationFeePaise: 0, verified: false,
        sourceRefs: [{ sourceId: "unverified-fare", revision: 1 }] }],
      costs: [{ date: "2026-04-05", kind: "emi", amountPaise: 7_000, verified: false,
        sourceRefs: [{ sourceId: "unverified-emi", revision: 1 }] }],
    }));
    expect(result.period.revenuePaise).toBe(0);
    expect(result.period.costPaise).toBeGreaterThan(0); // verified recovery only
    expect(result.provenance.completeness).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "revenue:2026-04-05", status: "incomplete" }),
      expect.objectContaining({ source: "cost:2026-04-05:emi", status: "incomplete" }),
    ]));
    expect(result.period.profitPaise).toBeUndefined();
    expect(result.lifetime.profitPaise).toBeUndefined();
    expect(result.period.profitReadiness).not.toHaveProperty("value");
    expect(result.lifetime.profitReadiness).not.toHaveProperty("value");
  });

  it("marks only the affected day incomplete for date-scoped unverified facts", () => {
    const result = calculatePerformanceV1(fixture({
      revenue: [
        { date: "2026-04-05", grossFarePaise: 1_000, cancellationFeePaise: 0, verified: false,
          sourceRefs: [{ sourceId: "unverified-fare", revision: 1 }] },
        { date: "2026-04-06", grossFarePaise: 2_000, cancellationFeePaise: 0, verified: true,
          sourceRefs: [{ sourceId: "verified-fare", revision: 1 }] },
      ],
      periodFrom: "2026-04-05",
      periodTo: "2026-04-06",
    }));
    expect(result.daily.find(row => row.date === "2026-04-05")?.complete).toBe(false);
    expect(result.daily.find(row => row.date === "2026-04-06")?.complete).toBe(true);
    expect(result.daily.find(row => row.date === "2026-04-05")?.profitPaise).toBeUndefined();
    expect(result.daily.find(row => row.date === "2026-04-05")?.profitReadiness).not.toHaveProperty("value");
    expect(result.daily.find(row => row.date === "2026-04-06")?.profitPaise).toBe(1_968);
  });

  it("builds a cumulative Passbook with recoverable shortfalls and remaining target", () => {
    const result = calculatePerformanceV1(fixture({
      periodFrom: "2026-03-15",
      periodTo: "2026-04-30",
      monthlyDriverTargetPaise: 31_000,
    }));
    expect(result.passbook.from).toBe("2026-03-15");
    expect(result.passbook.to).toBe("2026-04-30");
    expect(result.passbook.daily).toHaveLength(47);
    expect(result.passbook.daily[0].date).toBe("2026-03-15");
    expect(result.passbook.daily.at(-1)?.date).toBe("2026-04-30");
    expect(result.passbook.expectedCumulativeTargetPaise).toBe(result.lifetime.targetPaise);
    expect(result.passbook.actualEligibleSurplusPaise).toBe(result.lifetime.profitPaise);
    expect(result.passbook.positionPaise).toBe(
      result.passbook.actualEligibleSurplusPaise - result.passbook.expectedCumulativeTargetPaise,
    );
    expect(result.passbook.remainingTargetPaise).toBe(
      Math.max(0, -result.passbook.positionPaise),
    );
    expect(result.passbook.daily.at(-1)?.positionPaise).toBe(result.passbook.positionPaise);
    expect(result.passbook.daily.at(-1)?.remainingTargetPaise).toBe(result.passbook.remainingTargetPaise);

    let previousActual = 0;
    for (const row of result.passbook.daily) {
      expect(row.actualCumulativeSurplusPaise).toBe(previousActual + row.actualDailySurplusPaise);
      expect(row.expectedCumulativeTargetPaise).toBe(
        expectedCumulativeDriverTargetV1(31_000, result.businessStartDate, row.date),
      );
      expect(row.positionPaise).toBe(row.actualCumulativeSurplusPaise - row.expectedCumulativeTargetPaise);
      expect(row.remainingTargetPaise).toBe(Math.max(0, -row.positionPaise));
      previousActual = row.actualCumulativeSurplusPaise;
    }
  });



  it("paces the startup-prorated first month and full later months across calendar days", () => {
    const passbook = buildPerformancePassbookV1({
      businessStartDate: "2026-03-15", periodTo: "2026-04-05",
      monthlyDriverTargetPaise: 31_000,
      daily: Array.from({ length: 22 }, (_, index) => ({
        date: new Date(Date.parse("2026-03-15T00:00:00.000Z") + index * 86_400_000).toISOString().slice(0, 10),
        profitPaise: 0, revenuePaise: 0, costPaise: 0,
      })),
    });
    expect(passbook.daily.find(row => row.date === "2026-03-15")?.expectedCumulativeTargetPaise).toBe(1_000);
    expect(passbook.daily.find(row => row.date === "2026-03-31")?.expectedCumulativeTargetPaise).toBe(17_000);
    expect(passbook.daily.find(row => row.date === "2026-04-01")?.expectedCumulativeTargetPaise).toBe(18_033);
    expect(passbook.daily.at(-1)?.expectedCumulativeTargetPaise).toBe(22_167);
    expect(buildPerformancePassbookV1({
      businessStartDate: "2026-03-15", periodTo: "2026-04-30",
      monthlyDriverTargetPaise: 31_000,
      daily: Array.from({ length: 47 }, (_, index) => ({
        date: new Date(Date.parse("2026-03-15T00:00:00.000Z") + index * 86_400_000).toISOString().slice(0, 10),
        profitPaise: 0, revenuePaise: 0, costPaise: 0,
      })),
    }).expectedCumulativeTargetPaise).toBe(48_000);
  });

  it("carries the verified source identities into each daily Passbook row", () => {
    const result = calculatePerformanceV1({
      businessStartDate: "2026-03-01", periodFrom: "2026-03-01", periodTo: "2026-03-01",
      monthlyDriverTargetPaise: 3_100,
      revenue: [{ date: "2026-03-01", grossFarePaise: 5_000, cancellationFeePaise: 0,
        verified: true, sourceRefs: [{ sourceId: "trip:passbook-source", revision: 2 }] }],
      costs: [
        { date: "2026-03-01", kind: "fuel", amountPaise: 500, verified: true,
          sourceRefs: [{ sourceId: "fuel:passbook-source", revision: 3 }] },
        { date: "2026-03-01", kind: "emi", amountPaise: 100, verified: true,
          sourceRefs: [{ sourceId: "loan:passbook-source", revision: 4, scheduleVersion: 2 }] },
      ],
      preBusinessRecovery: [], completeness: [],
    });
    expect(result.passbook.daily[0].sourceRefs).toEqual([
      { sourceId: "fuel:passbook-source", revision: 3 },
      { sourceId: "loan:passbook-source", revision: 4, scheduleVersion: 2 },
      { sourceId: "trip:passbook-source", revision: 2 },
    ]);
  });

  it("recovers an earlier Passbook shortfall with later eligible surplus", () => {
    const passbook = buildPerformancePassbookV1({
      businessStartDate: "2026-03-01",
      periodTo: "2026-03-03",
      monthlyDriverTargetPaise: 3_100,
      daily: [
        { date: "2026-03-01", profitPaise: 0 },
        { date: "2026-03-02", profitPaise: 250 },
        { date: "2026-03-03", profitPaise: -50 },
      ],
    });
    expect(passbook.daily[0]).toMatchObject({
      expectedCumulativeTargetPaise: 100, actualCumulativeSurplusPaise: 0,
      positionPaise: -100, remainingTargetPaise: 100,
    });
    expect(passbook.daily[1]).toMatchObject({
      expectedCumulativeTargetPaise: 200, actualCumulativeSurplusPaise: 250,
      positionPaise: 50, remainingTargetPaise: 0,
    });
    expect(passbook.daily[2]).toMatchObject({
      expectedCumulativeTargetPaise: 300, actualCumulativeSurplusPaise: 200,
      positionPaise: -100, remainingTargetPaise: 100,
    });
    expect(passbook.positionPaise).toBe(passbook.daily[2].positionPaise);
  });

  it("rejects duplicate recovery source identities and invalid amounts", () => {
    expect(() => allocatePreBusinessRecoveryV1("2026-03-15", [
      { sourceId: "same", revision: 1, amountPaise: 1, note: "a", origin: "manual", businessDate: "2026-03-01" },
      { sourceId: "same", revision: 2, amountPaise: 1, note: "b", origin: "manual", businessDate: "2026-03-01" },
    ])).toThrow("performance_recovery_source_invalid");
  });
});
