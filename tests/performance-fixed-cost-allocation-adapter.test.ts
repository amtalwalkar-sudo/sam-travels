import { describe, expect, it } from "vitest";
import { PerformanceFixedCostAllocationAdapterV1 } from "../packages/application/src/performance-fixed-cost-allocation-adapter";
import type { BusinessStartDateCostAllocationReportV1 } from "../packages/application/src/business-start-date-cost-allocation-service";
import type { CostAllocationSourceResultV1 } from "../packages/domain/src/business-start-date-cost-allocation";

function daily(sourceId: string, sourceKind: "emi" | "compliance", sourceVersion: number, from: string, to: string) {
  const rows: { date: string; amountPaise: number; sourceId: string; sourceKind: "emi" | "compliance"; sourceVersion: number }[] = [];
  for (let day = Date.parse(from + "T00:00:00.000Z"); day <= Date.parse(to + "T00:00:00.000Z"); day += 86_400_000) {
    rows.push({ date: new Date(day).toISOString().slice(0, 10), amountPaise: 1, sourceId, sourceKind, sourceVersion });
  }
  return rows;
}
function source(input: Partial<CostAllocationSourceResultV1> & Pick<CostAllocationSourceResultV1, "sourceId" | "sourceKind" | "sourceVersion" | "sourceAmountPaise" | "disposition">): CostAllocationSourceResultV1 {
  return { ...input, daily: input.daily ?? [] };
}

describe("Performance fixed-cost allocation adapter v1", () => {
  it("consumes canonical daily rows once and flags historical sources without eligible days", async () => {
    const sources: CostAllocationSourceResultV1[] = [
      source({
        sourceId: "loan:emi:3", sourceKind: "emi", sourceVersion: 2, scheduleVersion: 1,
        sourceAmountPaise: 31, disposition: "allocated",
        sourcePeriod: { from: "2026-03-01", to: "2026-03-31", label: "EMI installment 3" },
        eligibleFrom: "2026-03-01", eligibleTo: "2026-03-31",
        daily: daily("loan:emi:3", "emi", 2, "2026-03-01", "2026-03-31").map(row => ({ ...row, scheduleVersion: 1 })),
      }),
      source({
        sourceId: "loan:emi:pre-business",
        sourceKind: "emi", sourceVersion: 2, scheduleVersion: 1,
        sourceAmountPaise: 31, disposition: "allocated",
        sourcePeriod: { from: "2026-01-01", to: "2026-02-28", label: "EMI installment 2" },
        eligibleFrom: "2026-03-01", eligibleTo: "2026-03-31",
        daily: daily("loan:emi:pre-business", "emi", 2, "2026-03-01", "2026-03-31").map(row => ({ ...row, scheduleVersion: 1 })),
      }),
      source({
        sourceId: "loan:emi:2", sourceKind: "emi", sourceVersion: 2, scheduleVersion: 1,
        sourceAmountPaise: 5_000, disposition: "pre_business_historical",
        sourcePeriod: { from: "2026-01-01", to: "2026-02-28", label: "EMI installment 2" },
      }),
      source({
        sourceId: "compliance:overlap", sourceKind: "compliance", sourceVersion: 4,
        sourceAmountPaise: 306, disposition: "allocated",
        sourcePeriod: { from: "2026-03-01", to: "2026-12-31", label: "Annual permit" },
        eligibleFrom: "2026-03-01", eligibleTo: "2026-12-31",
        daily: daily("compliance:overlap", "compliance", 4, "2026-03-01", "2026-12-31"),
      }),
      source({
        sourceId: "compliance:historical", sourceKind: "compliance", sourceVersion: 3,
        sourceAmountPaise: 10_000, disposition: "pre_business_historical",
        sourcePeriod: { from: "2026-01-01", to: "2026-02-28", label: "Old permit" },
      }),
      source({
        sourceId: "compliance:pre-business", sourceKind: "compliance", sourceVersion: 5,
        sourceAmountPaise: 31, disposition: "allocated",
        sourcePeriod: { from: "2026-01-01", to: "2026-02-28", label: "Pre-start permit" },
        eligibleFrom: "2026-03-01", eligibleTo: "2026-03-31",
        daily: daily("compliance:pre-business", "compliance", 5, "2026-03-01", "2026-03-31"),
      }),
      source({
        sourceId: "compliance:blocked", sourceKind: "compliance", sourceVersion: 1,
        sourceAmountPaise: 5_000, disposition: "overlap_review_required",
      }),
    ];
    const report = {
      businessStartDate: "2026-03-01", businessSettingsRevision: 1,
      generatedAt: "2026-11-15T00:00:00.000Z",
      sourceCorrectionRefs: [{
        sourceId: "compliance:overlap",
        refs: [{ sourceId: "historical-correction:compliance-validity-change", revision: 1 }],
      }],
      result: {
        calculationId: "business-start-date-cost-allocation.v2", calculationVersion: 2,
        businessStartDate: "2026-03-01", sources,
        daily: [], monthly: [], yearly: [],
        allocatedAmountPaise: 0, historicalAmountPaise: 10_000, withheldAmountPaise: 5_000,
      },
    } as unknown as BusinessStartDateCostAllocationReportV1;
    let reads = 0;
    const adapter = new PerformanceFixedCostAllocationAdapterV1({
      getComplianceReport: async () => { reads++; return { ...report, result: { ...report.result,
        sources: report.result.sources.filter(item => item.sourceKind === "compliance") } }; },
      getEmiReport: async () => { reads++; return { ...report, result: { ...report.result,
        sources: report.result.sources.filter(item => item.sourceKind === "emi") } }; },
    });

    await adapter.prepareSnapshot("2026-03-01", "2026-12-31");
    const emi = await adapter.listDailyEmiAllocations("2026-03-01", "2026-03-31");
    const compliance = await adapter.listDailyComplianceAllocations("2026-03-01", "2026-12-31");
    const firstDayEmi = await adapter.listDailyEmiAllocations("2026-03-01", "2026-03-01");
    const firstDayCompliance = await adapter.listDailyComplianceAllocations("2026-03-01", "2026-03-01");
    const completeness = await adapter.getCompleteness("2026-03-01", "2026-12-31");
    adapter.releaseSnapshot();

    expect(reads).toBe(2);
    expect(emi.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(62);
    expect(emi).toContainEqual(expect.objectContaining({
      date: "2026-03-01", amountPaise: 1,
      sourceRefs: expect.arrayContaining([expect.objectContaining({ sourceId: "loan:emi:pre-business", scheduleVersion: 1 })]),
    }));
    expect(emi.every(row => row.verified && row.sourceRefs[0].revision === 2)).toBe(true);
    expect(emi.find(row => row.sourceRefs[0].sourceId === "loan:emi:3")?.sourceRefs[0].scheduleVersion).toBe(1);
    expect(new Set(emi.map(row => row.sourceRefs[0].sourceId)))
      .toEqual(new Set(["loan:emi:3", "loan:emi:pre-business"]));
    expect(compliance.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(337);
    expect(compliance).toContainEqual(expect.objectContaining({
      date: "2026-03-01", amountPaise: 1,
      sourceRefs: expect.arrayContaining([expect.objectContaining({ sourceId: "compliance:pre-business" })]),
    }));
    expect(compliance.every(row => row.verified)).toBe(true);
    const correctedOverlapRows = compliance.filter(row =>
      row.sourceRefs.some(ref => ref.sourceId === "compliance:overlap"));
    expect(correctedOverlapRows.every(row =>
      row.sourceRefs.some(ref => ref.sourceId === "historical-correction:compliance-validity-change" && ref.revision === 1))).toBe(true);
    // The adapter returns the canonical daily paise rows verbatim and does not
    // reconstruct a new distribution for the requested report window.
    expect(firstDayEmi.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(2);
    expect(firstDayCompliance.reduce((sum, row) => sum + row.amountPaise, 0)).toBe(2);
    expect(completeness).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: "manual-pre-business-costs", status: "unavailable" }),
      expect.objectContaining({ source: "finance-and-compliance-allocation", status: "review-required" }),
    ]));
  });

  it("projects canonical manual recovery rows with append-only correction provenance", async () => {
    const manualId = "feature:performance:pre-business-cost:manual-1";
    const correctionId = "feature:performance:pre-business-cost-date-assignment:manual-1:1";
    const manual = source({
      sourceId: manualId, sourceKind: "manual", sourceVersion: 1, sourceAmountPaise: 100,
      disposition: "allocated", sourcePeriod: { from: "2026-01-01", to: "2026-01-01", label: "setup" },
      sourceRefs: [{ sourceId: manualId, revision: 1 }, { sourceId: correctionId, revision: 1 }],
      daily: [{ date: "2026-03-01", amountPaise: 6, sourceId: manualId, sourceKind: "manual",
        sourceVersion: 1, sourceRefs: [{ sourceId: manualId, revision: 1 }, { sourceId: correctionId, revision: 1 }] }],
    });
    const report = {
      businessStartDate: "2026-03-01", businessSettingsRevision: 1,
      generatedAt: "2026-11-15T00:00:00.000Z",
      result: { calculationId: "business-start-date-cost-allocation.v2", calculationVersion: 2,
        businessStartDate: "2026-03-01", sources: [manual], daily: [], monthly: [], yearly: [],
        allocatedAmountPaise: 6, historicalAmountPaise: 100, withheldAmountPaise: 0 },
    } as unknown as BusinessStartDateCostAllocationReportV1;
    const adapter = new PerformanceFixedCostAllocationAdapterV1({
      getCombinedReport: async () => report,
      getComplianceReport: async () => report,
      getEmiReport: async () => report,
    });
    await adapter.prepareSnapshot("2026-03-01", "2026-03-31");
    const rows = await adapter.listDailyManualRecovery("2026-03-01");
    expect(rows).toEqual([expect.objectContaining({
      date: "2026-03-01", amountPaise: 6, sourceId: manualId, revision: 1,
      origin: "manual", note: "setup",
      sourceRefs: expect.arrayContaining([
        { sourceId: manualId, revision: 1 }, { sourceId: correctionId, revision: 1 },
      ]),
    })]);
    adapter.releaseSnapshot();
  });

  it("rejects an allocation snapshot for a different business start date", async () => {
    const report = {
      businessStartDate: "2026-03-01", businessSettingsRevision: 1,
      generatedAt: "2026-11-15T00:00:00.000Z",
      result: {
        calculationId: "business-start-date-cost-allocation.v2", calculationVersion: 2,
        businessStartDate: "2026-03-01", sources: [],
        daily: [], monthly: [], yearly: [],
        allocatedAmountPaise: 0, historicalAmountPaise: 0, withheldAmountPaise: 0,
      },
    } as unknown as BusinessStartDateCostAllocationReportV1;
    const adapter = new PerformanceFixedCostAllocationAdapterV1({
      getComplianceReport: async () => ({ ...report, result: { ...report.result, sources: report.result.sources.filter(item => item.sourceKind === "compliance") } }),
      getEmiReport: async () => ({ ...report, result: { ...report.result, sources: report.result.sources.filter(item => item.sourceKind === "emi") } }),
    });
    await expect(adapter.prepareSnapshot("2026-04-01", "2026-04-30"))
      .rejects.toThrow("performance_allocation_snapshot_business_start_date_mismatch");
    adapter.releaseSnapshot();
  });

  it("does not emit unreviewed overlap costs into daily or recovery totals", async () => {
    const report = {
      businessStartDate: "2026-03-01", businessSettingsRevision: 1,
      generatedAt: "2026-11-15T00:00:00.000Z",
      result: {
        calculationId: "business-start-date-cost-allocation.v2", calculationVersion: 2,
        businessStartDate: "2026-03-01",
        sources: [
          source({
            sourceId: "compliance:blocked", sourceKind: "compliance", sourceVersion: 1,
            sourceAmountPaise: 9_000, disposition: "overlap_review_required",
          }),
          source({
            sourceId: "compliance:missing-daily", sourceKind: "compliance", sourceVersion: 2,
            sourceAmountPaise: 12_000, disposition: "allocated",
            sourcePeriod: { from: "2026-03-01", to: "2026-03-31", label: "March permit" },
            eligibleFrom: "2026-03-01", eligibleTo: "2026-03-31", daily: [],
          }),
        ],
        daily: [], monthly: [], yearly: [],
        allocatedAmountPaise: 0, historicalAmountPaise: 0, withheldAmountPaise: 9_000,
      },
    } as unknown as BusinessStartDateCostAllocationReportV1;
    const adapter = new PerformanceFixedCostAllocationAdapterV1({
      getComplianceReport: async () => ({ ...report, result: { ...report.result, sources: report.result.sources.filter(item => item.sourceKind === "compliance") } }),
      getEmiReport: async () => ({ ...report, result: { ...report.result, sources: report.result.sources.filter(item => item.sourceKind === "emi") } }),
    });
    expect(await adapter.listDailyComplianceAllocations("2026-03-01", "2026-12-31")).toEqual([]);
    await expect(adapter.getCompleteness("2026-03-01", "2026-03-31"))
      .resolves.toEqual(expect.arrayContaining([
        expect.objectContaining({
          source: "manual-pre-business-costs",
          status: "unavailable",
          detail: expect.stringContaining("combined manual pre-business source read is not configured"),
        }),
        expect.objectContaining({
          source: "finance-and-compliance-allocation",
          status: "review-required",
          detail: expect.stringContaining("compliance:missing-daily has incomplete daily allocation rows"),
        }),
      ]));
  });
  it("keeps EMI available when the independent Compliance report fails", async () => {
    const report = {
      businessStartDate: "2026-03-01", businessSettingsRevision: 2,
      generatedAt: "2026-11-15T00:00:00.000Z",
      result: {
        calculationId: "business-start-date-cost-allocation.v2", calculationVersion: 2,
        businessStartDate: "2026-03-01",
        sources: [source({
          sourceId: "loan:emi:1", sourceKind: "emi", sourceVersion: 3,
          sourceAmountPaise: 1, disposition: "allocated",
          sourcePeriod: { from: "2026-03-01", to: "2026-03-01", label: "March EMI" },
          eligibleFrom: "2026-03-01", eligibleTo: "2026-03-01",
          daily: daily("loan:emi:1", "emi", 3, "2026-03-01", "2026-03-01"),
        })],
        daily: [], monthly: [], yearly: [],
        allocatedAmountPaise: 1, historicalAmountPaise: 0, withheldAmountPaise: 0,
      },
    } as unknown as BusinessStartDateCostAllocationReportV1;
    const adapter = new PerformanceFixedCostAllocationAdapterV1({
      getComplianceReport: async () => { throw new Error("compliance_report_unavailable"); },
      getEmiReport: async () => report,
    });
    await adapter.prepareSnapshot("2026-03-01", "2026-03-31");
    const emi = await adapter.listDailyEmiAllocations("2026-03-01", "2026-03-31");
    await expect(adapter.listDailyComplianceAllocations("2026-03-01", "2026-03-31"))
      .rejects.toThrow("compliance_report_unavailable");
    const completeness = await adapter.getCompleteness("2026-03-01", "2026-03-31");
    expect(emi).toEqual([expect.objectContaining({
      date: "2026-03-01", kind: "emi", amountPaise: 1, verified: true,
    })]);
    expect(completeness).toContainEqual(expect.objectContaining({
      source: "compliance", status: "unavailable",
      detail: expect.stringContaining("compliance_report_unavailable"),
    }));
    expect(completeness).toContainEqual(expect.objectContaining({ source: "emi", status: "complete" }));
    adapter.releaseSnapshot();
  });

});
